import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer as createVite } from 'vite';
import { createClubServer } from '../server/index.mjs';
import { clubRequest } from './helpers/club-wire.mjs';
import { launchBrowser } from './browser.mjs';

const vite = await createVite({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
await vite.listen();
const origin = `http://127.0.0.1:${vite.httpServer.address().port}`;
const server = createClubServer({ allowedOrigins: [origin], countdownMs: 140 });
const { port } = await server.listen(0);
const endpoint = `ws://127.0.0.1:${port}/ws`;
let browser, peer;
const output = resolve('test-results/v13/weapon-repair');

async function readyPeer(roomId) {
  peer = new WebSocket(endpoint);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Scripted wingman did not join.')), 6000);
    const send = (type, fields) => peer.send(JSON.stringify(clubRequest(type, fields)));
    peer.addEventListener('message', ({ data }) => {
      const msg = JSON.parse(data);
      if (msg.type === 'hello') send('join', { roomId, profile: { name: '跟飞员' } });
      else if (msg.type === 'joined') send('ready', { ready: true, requestId: 'ready' });
      else if (msg.requestId === 'ready' || msg.type === 'error') {
        clearTimeout(timer);
        if (msg.type === 'error') reject(new Error(msg.code));
        else resolve();
      }
    });
  });
}

try {
  await mkdir(output, { recursive: true });
  browser = await launchBrowser();
  const context = await browser.newContext({ viewport: { width: 1160, height: 760 } });
  await context.addInitScript(url => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene && !window.flightScene) window.flightScene = detail;
    });
    window.racks = () => ['左翼挂弹', '右翼挂弹'].map(name =>
      window.flightScene.getObjectByName('航展飞机').getObjectByName(name).visible);
    const subscribe = WebSocket.prototype.addEventListener;
    WebSocket.prototype.addEventListener = function (type, receive, options) {
      if (type !== 'message' || this.url !== url) return subscribe.call(this, type, receive, options);
      return subscribe.call(this, type, event => {
        receive.call(this, event);
        if (JSON.parse(event.data).event?.kind === 'missile') {
          for (const ms of [50, 100, 200]) setTimeout(() => receive.call(this, event), ms);
        }
      }, options);
    };
  }, endpoint);
  const page = await context.newPage();
  const launches = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => {
    if (socket.url() !== endpoint) return;
    socket.on('framereceived', frame => {
      const message = JSON.parse(String(frame.payload));
      if (message.type === 'event' && message.event.kind === 'missile') launches.push(message.event);
    });
  });
  await page.goto(origin);
  await page.locator('#pilotName').fill('挂架试飞员');
  await page.locator('#pilotNameConfirm').click();
  const spent = await page.evaluate(async () => {
    const { fireWeapon, clearOrdnance } = await import('/src/simulation/ordnance.js');
    const { ClubVisuals } = await import('/src/club/client/visuals.js');
    const { flightState, viewState } = await import('/src/state/session.js');
    window.queuedMissiles = [];
    const queue = ClubVisuals.prototype.queue;
    ClubVisuals.prototype.queue = function (event) {
      if (event.kind === 'missile') window.queuedMissiles.push(event.projectileId);
      return queue.call(this, event);
    };
    viewState.camMode = 3;
    clearOrdnance();
    fireWeapon(true);
    flightState.playing = false;
    return racks();
  });
  assert.deepEqual(spent, [false, true]);
  await page.screenshot({ path: resolve(output, '01-solo-left-spent.png') });
  await page.evaluate(async () => {
    const { flightState } = await import('/src/state/session.js');
    flightState.playing = true;
    document.getElementById('clubLobby').click();
  });
  const panel = page.locator('#clubPanel');
  await panel.locator('select[name="connection"]').selectOption('lan');
  await panel.locator('input[name="endpoint"]').fill(endpoint);
  await panel.locator('#clubConnectButton').click();
  await panel.locator('#clubConnectButton').filter({ hasText: '重新连接' }).waitFor();
  await panel.locator('#clubCreate summary').click();
  await panel.locator('#clubCreateForm input[name="name"]').fill('挂架回归');
  await panel.locator('#clubCreateForm select[name="zone"]').selectOption('open-water');
  await panel.getByRole('button', { name: '创建并加入房间' }).click();
  await panel.locator('#clubRoomCode').waitFor();
  await readyPeer(await panel.locator('#clubRoomCode').textContent());
  await panel.getByRole('button', { name: '准备', exact: true }).click();
  await panel.getByRole('button', { name: '开始对局' }).click();
  await page.locator('#clubHud').waitFor();
  const expectRacks = values => page.waitForFunction(values => racks().every((loaded, i) => loaded === values[i]), values,
    { timeout: 4500 });
  await expectRacks([true, true]);
  await page.keyboard.press('k');
  await expectRacks([false, true]);
  await page.screenshot({ path: resolve(output, '02-team-left-spent.png') });
  await page.keyboard.press('k');
  await page.waitForTimeout(250);
  assert.equal(launches.length, 1);
  assert.equal(launches[0].station, 'left');
  assert.equal(launches[0].targetId, null);
  await page.waitForTimeout(4200);
  await page.keyboard.press('k');
  await expectRacks([false, false]);
  await page.screenshot({ path: resolve(output, '03-team-both-spent.png') });
  assert.deepEqual(launches.map(launch => launch.station), ['left', 'right']);
  assert.equal(new Set(launches.map(launch => launch.projectileId)).size, 2);
  await page.waitForTimeout(240);
  assert.deepEqual(await page.evaluate(() => window.queuedMissiles), launches.map(launch => launch.projectileId));
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: '离开房间' }).click();
  await page.locator('#clubHome[open]').waitFor();
  const restored = await page.evaluate(() => racks());
  assert.deepEqual(restored, spent);
  await page.locator('#clubHome [data-route="solo"]').click();
  await page.screenshot({ path: resolve(output, '04-solo-state-restored.png') });
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'observations.json'), JSON.stringify({ soloBeforeJoining: spent, soloRestored: restored,
    duplicateDeliveryDelaysMs: [50, 100, 200], launches: launches.map(({ station, targetId, projectileId, x, y, z }) =>
      ({ station, targetId, projectileId, x, y, z })), queuedEffects: await page.evaluate(() => window.queuedMissiles) }, null, 2) + '\n');
  console.log('通过：单机发射左翼后保留挂架，联机左右轮射与权威冷却，50/100/200 ms 重复事件仅渲染一次，退出恢复原单机挂架。');
} finally {
  peer?.close();
  await browser?.close();
  await server.close();
  await vite.close();
}
