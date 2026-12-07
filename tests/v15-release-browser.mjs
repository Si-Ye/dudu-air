import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const publicPage = 'https://si-ye.github.io/dudu-air/v15/';
const published = resolve('dist/pages-v15-public');
const server = createClubServer();
const { port } = await server.listen(0);
const hostPage = `http://127.0.0.1:${port}/`;
const viewport = { width: 1024, height: 640 };
const errors = [];
const home = (page, entry) => page.locator(`#clubHome [data-route=${entry}]`);

let browser;
try {
  browser = await launchBrowser();
  const offline = await browser.newPage({ viewport, offline: true });
  offline.on('pageerror', error => errors.push(error.message));
  const network = [];
  offline.on('request', request => {
    if (/^https?:/.test(request.url())) network.push(request.url());
  });
  await offline.goto(pathToFileURL(resolve('dist/dudu-flight-v15.html')).href);
  assert.equal(await home(offline, 'tutorial').textContent(), '教程&训练');
  await home(offline, 'tutorial').click();
  await offline.locator('#tutorialDialog:modal [data-exercise=runway]').waitFor();
  await offline.getByRole('button', { name: '关闭教程' }).click();
  await home(offline, 'solo').click();
  await offline.waitForFunction(() => !document.getElementById('clubHome').open &&
    document.getElementById('flightGearStatus').textContent === '起落架放下');
  assert.equal(await offline.locator('#spd').textContent(), '0');
  assert.deepEqual(network, [], 'the single file starts a flight without network requests');
  await offline.close();
  console.log('PASS offline V15 HTML opens the tutorial and spawns a parked aircraft');

  const page = await browser.newPage({ viewport });
  page.on('pageerror', error => errors.push(error.message));
  await page.route(`${publicPage}**`, async route => {
    const relative = new URL(route.request().url()).pathname.slice(new URL(publicPage).pathname.length);
    if (relative && !/^assets\/[\w.-]+$/.test(relative)) return route.abort();
    await route.fulfill({ path: resolve(published, relative || 'index.html') });
  });
  const sockets = [];
  page.on('websocket', socket => sockets.push(socket.url()));
  await page.goto(publicPage);
  assert.equal(await page.locator('meta[name=dudu-local-build]').getAttribute('content'), 'public-15');
  await home(page, 'tutorial').click();
  assert.equal(await page.locator('#tutorialDialog:modal #tutorialLessons button').count(), 6);
  await page.getByRole('button', { name: '关闭教程' }).click();
  await home(page, 'course').click();
  await page.locator('#navDialog:modal #lighthouseOptions [data-level=ace]').waitFor();
  await page.goto(publicPage);
  await home(page, 'multi').click();
  const lobby = page.locator('#clubPanel[data-entry=lan-entry]');
  await lobby.getByText('主机游戏地址').waitFor();
  assert.equal(await lobby.getByLabel('连接方式').isVisible(), false);
  assert.deepEqual(sockets, [], 'the public static site never attempts a WebSocket itself');
  await lobby.getByLabel('房间号（可选）').fill('ABC123');
  await lobby.getByLabel('主机游戏地址').fill(hostPage);
  await lobby.locator('#clubConnectButton').click();
  await page.waitForURL(`${hostPage}?room=ABC123`);
  const connected = page.locator('#clubPanel[data-entry=rooms][data-connection=connected]');
  await connected.waitFor();
  assert.equal(await connected.locator('input[name=roomId]').inputValue(), 'ABC123');
  assert.deepEqual(sockets, [hostPage.replace('http:', 'ws:') + 'ws']);
  assert.deepEqual(errors, []);
  console.log('PASS public V15 tutorial and race, host-page handoff and real V15 WebSocket');
} finally {
  await browser?.close();
  await server.close();
}
