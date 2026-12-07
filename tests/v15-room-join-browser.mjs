import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';
import { clubRequest } from './helpers/club-wire.mjs';

const output = resolve('test-results/v15');
await mkdir(output, { recursive: true });
const server = createClubServer({ staticDir: resolve('dist/pages-v15'), countdownMs: 3100 });
const { port } = await server.listen(0);
const peers = [];
const errors = [];

async function pilot(roomId, name) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const queue = [];
  peers.push(socket);
  socket.addEventListener('message', ({ data }) => queue.push(JSON.parse(data)));
  const take = async condition => {
    for (let i = 0; i < 500; i++) {
      const index = queue.findIndex(condition);
      if (index >= 0) return queue.splice(index, 1)[0];
      await delay(8);
    }
    assert.fail('Did not receive a message for ' + name);
  };
  await take(m => m.type === 'hello');
  const send = (type, fields = {}) => socket.send(JSON.stringify(clubRequest(type, fields)));
  send('join', { roomId, profile: { name } });
  const receipt = await take(m => m.type === 'joined' || m.type === 'error');
  assert.equal(receipt.type, 'joined');
  return { receipt, send, take };
}

let browser;
try {
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const latePage = await browser.newPage({ viewport: { width: 1024, height: 640 } });
  page.on('pageerror', error => errors.push(error.message));
  latePage.on('pageerror', error => errors.push(error.message));
  let lateReceipt, lateSnapshot, rollInput;
  latePage.on('websocket', socket => {
    socket.on('framesent', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'input' && message.roll && !rollInput) rollInput = message.seq;
    });
    socket.on('framereceived', ({ payload }) => {
      const message = JSON.parse(String(payload));
      if (message.type === 'joined') lateReceipt = message;
      if (message.snapshot) lateSnapshot = message.snapshot;
    });
  });
  const origin = `http://127.0.0.1:${port}/`;
  await latePage.goto(origin);
  await latePage.locator('#clubHome [data-route=multi]').click();
  const latePanel = latePage.locator('#clubPanel[data-connection=connected]');
  await latePanel.locator('#clubPilot').fill('云雀');
  await page.goto(origin);
  await page.locator('#clubHome [data-route=multi]').click();
  const panel = page.locator('#clubPanel');
  await panel.locator('#clubConnectButton').filter({ hasText: '重新连接' }).waitFor();
  await panel.locator('#clubPilot').fill('房主');
  await panel.locator('#clubCreate summary').click();
  const create = panel.locator('#clubCreateForm');
  assert.equal(await create.locator('input[name=capacity]').getAttribute('max'), '10');
  assert.equal(await create.getByLabel('允许中途加入').inputValue(), 'false');
  await create.locator('input[name=name]').fill('开放编队');
  await create.getByRole('button', { name: '创建并加入房间' }).click();
  await panel.locator('#clubRoomCode').waitFor();
  const roomId = await panel.locator('#clubRoomCode').textContent();
  await panel.locator('#clubEdit summary').click();
  const edit = panel.locator('#clubEditForm');
  await edit.locator('input[name=capacity]').press('End');
  await edit.getByLabel('允许中途加入').selectOption('true');
  await page.screenshot({ path: resolve(output, '房间-开启中途加入.png') });
  await edit.getByRole('button', { name: '保存房间设置' }).click();
  await panel.locator('#clubRoomInfo').filter({ hasText: '1/10 人' }).waitFor();
  assert.match(await panel.locator('#clubRoomInfo').textContent(), /可中途加入/);
  const wing = await pilot(roomId, '首发僚机');
  wing.send('ready', { ready: true });
  await panel.getByRole('button', { name: '准备', exact: true }).click();
  await panel.getByRole('button', { name: '开始对局' }).click();
  const early = await pilot(roomId, '远帆');
  assert.equal(early.receipt.room.phase, 'countdown');
  await panel.locator('#clubCountdownJoin').filter({ hasText: '远帆' }).waitFor();
  await page.locator('#clubHud').waitFor();
  const feed = page.locator('#clubKillFeed');
  await feed.locator('li[data-tone=system]').filter({ hasText: '远帆' }).waitFor();
  const roomCard = latePanel.locator(`#clubRoomsList article[data-room="${roomId}"]`);
  await roomCard.filter({ hasText: '飞行中' }).getByRole('button', { name: '加入开放编队' }).click();
  await latePage.locator('#clubHud').waitFor();
  assert.equal(lateReceipt.room.phase, 'playing');
  assert.equal(lateReceipt.snapshot.players.length, 4);
  assert.equal(lateReceipt.snapshot.players.filter(item => item.team === 'red').length, 2);
  await latePage.keyboard.down('KeyA');
  const acknowledged = () => rollInput > 0 &&
    lateSnapshot.players.some(pilot => pilot.id === lateReceipt.playerId && pilot.ack >= rollInput);
  for (let attempt = 0; !acknowledged() && attempt < 100; attempt++) await delay(30);
  await latePage.keyboard.up('KeyA');
  assert.ok(acknowledged(), 'the late browser entered flight and the server accepted its steering');
  const item = feed.locator('li[data-tone=system]').filter({ hasText: '云雀' });
  await item.waitFor();
  assert.match(await item.textContent(), /系统.*云雀加入战局.*蓝队/);
  await page.screenshot({ path: resolve(output, '房间-右侧入场通知.png') });
  assert.deepEqual(errors, []);
  console.log('PASS 10-seat room, scripted countdown arrival, browser late arrival and steering, system feed and balanced teams');
} finally {
  for (const socket of peers) socket.close();
  await browser?.close();
  await server.close();
}
