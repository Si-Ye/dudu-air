import assert from 'node:assert/strict';
import { createServer as createVite } from 'vite';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

// Exercise the current application with two browser sessions and a local protocol-13 service.
const host = '127.0.0.1';
const vite = await createVite({ server: { host, port: 0 }, logLevel: 'error' });
await vite.listen();
const origin = `http://${host}:${vite.httpServer.address().port}`;
const server = createClubServer({ staticDir: null, allowedOrigins: [origin] });
const { port } = await server.listen(0, host);
const endpoint = `ws://${host}:${port}/ws`;
const browser = await launchBrowser();
const errors = [];
try {
  const hostPage = await browser.newPage();
  const guestPage = await browser.newPage();
  for (const page of [hostPage, guestPage]) page.on('pageerror', error => errors.push(error.message));

  const invitation = new URL(origin);
  invitation.searchParams.set('club', endpoint);
  const hostPanel = hostPage.locator('#clubPanel');
  const guestPanel = guestPage.locator('#clubPanel');
  const opening = panel => panel.getByText('请核对邀请中的服务器地址，再点击连接。');
  const connected = panel => panel.locator('[data-action="refresh"]:enabled').waitFor();
  const guestSockets = [];
  guestPage.on('websocket', socket => { if (socket.url() === endpoint) guestSockets.push(socket); });
  await hostPage.goto(invitation.href);
  await opening(hostPanel).waitFor();
  await hostPanel.locator('#clubConnectButton').click();
  await connected(hostPanel);
  await hostPanel.locator('#clubPilot').fill('本地房主');
  await hostPanel.locator('#clubCreate summary').click();
  const form = hostPanel.locator('#clubCreateForm');
  await form.locator('[name="name"]').fill('本地动态列表验收');
  await form.locator('[name="zone"]').selectOption('observatory');
  await form.locator('[type="submit"]').click();
  await hostPanel.locator('#clubRoomCode').waitFor();
  const room = await hostPanel.locator('#clubRoomCode').textContent();

  invitation.searchParams.set('room', room);
  await guestPage.goto(invitation.href);
  await opening(guestPanel).waitFor();
  assert.equal(guestSockets.length, 0);
  assert.equal(await guestPanel.locator('[name="roomId"]').inputValue(), room);
  assert.equal(await guestPage.evaluate(() => localStorage.getItem('dudu-air-v14-connection')), null);
  await guestPanel.locator('#clubConnectButton').click();
  await connected(guestPanel);
  await guestPanel.locator('#clubPilot').fill('本地来宾');
  const join = guestPanel.getByRole('button', { name: '加入本地动态列表验收' });
  await guestPanel.locator('#clubRoomsList').getByText(/星岬天文港/).waitFor();
  await join.click();
  await guestPanel.locator('#clubRoomCode').waitFor();
  const guestId = await guestPage.locator('body').getAttribute('data-club-player');
  assert.ok(guestId);
  await guestPage.reload();
  await guestPanel.getByText('连接已恢复。').waitFor();
  assert.equal(await guestPage.locator('body').getAttribute('data-club-player'), guestId);
  await guestPanel.getByRole('button', { name: '离开房间' }).click();
  await guestPage.locator('#clubHome [data-route="multi"]').click();
  await connected(guestPanel);
  await join.focus();
  await guestPage.waitForFunction(() => document.activeElement?.dataset.room);
  const listReplies = [];
  guestSockets.at(-1).on('framereceived', ({ payload }) => {
    if (JSON.parse(payload.toString()).type === 'rooms') listReplies.push(true);
  });
  await guestPage.waitForFunction(() => document.querySelector('#clubPanelStatus').textContent.includes('ms'));
  await hostPanel.getByRole('button', { name: '离开房间' }).click();
  await guestPanel.getByText(/暂无公开房间/).waitFor();
  assert.ok(listReplies.length, 'the guest receives a fresh list without using the refresh button');
  assert.equal(await guestPage.evaluate(() => document.activeElement?.dataset.action), 'refresh');
  assert.deepEqual(errors, []);
  console.log('V14 browser: invitation confirmation, no early preference write, seat recovery after reload, live room removal and focus recovery passed.');
} finally {
  await browser.close();
  await server.close();
  await vite.close();
}
