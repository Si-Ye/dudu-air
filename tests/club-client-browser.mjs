import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer as createVite } from 'vite';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const host = process.env.DUDU_LAN_HOST || '127.0.0.1';
const publicPage = process.env.DUDU_TEST_PAGE;
const publicEndpoint = process.env.DUDU_TEST_ENDPOINT;
assert.equal(Boolean(publicPage), Boolean(publicEndpoint), 'provide DUDU_TEST_PAGE and DUDU_TEST_ENDPOINT together');
if (publicPage) {
  assert.equal(new URL(publicPage).protocol, 'https:');
  assert.equal(new URL(publicEndpoint).protocol, 'wss:');
}
const dev = !publicPage && process.argv.includes('--dev');
const output = resolve(process.env.DUDU_TEST_OUTPUT || `test-results/v13/club-browser-${publicPage ? 'public' : dev ? 'dev' : 'lan'}`);
const vite = dev ? await createVite({ server: { host, port: 0 }, logLevel: 'error' }) : null;
if (vite) await vite.listen();
const viteOrigin = vite ? `http://${host}:${vite.httpServer.address().port}` : '';
const server = publicPage ? null : createClubServer(vite ? { staticDir: null, allowedOrigins: [viteOrigin] } : {});
const address = await server?.listen(0, host);
const origin = publicPage || viteOrigin || `http://${host}:${address.port}`;
const endpoint = publicEndpoint || `ws://${host}:${address.port}/ws`;
const browser = await launchBrowser();
const errors = [];
const password = 'dudu-test-only-13';
const label = randomUUID().slice(0, 4);
const privateRoomName = `双客户端飞行验收 ${label}`;
const freeRoomName = `自由联飞验收 ${label}`;
const evidence = {};
const publicHandshakes = [];
const sessions = [];
let retries = 0;

async function connected(panel) {
  const button = panel.locator('#clubConnectButton');
  if (!publicPage) return button.filter({ hasText: '重新连接' }).waitFor();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await button.filter({ hasText: /重新连接|重试连接/ }).waitFor({ timeout: 22000 });
    } catch (error) {
      throw new Error('Unexpected public connection screen: ' + (await panel.innerText()).slice(0, 360), { cause: error });
    }
    if ((await button.textContent()) === '重新连接') return;
    if (attempt < 2) { retries++; await button.click(); }
  }
  assert.fail('Public WSS did not connect after the two on-screen retries');
}

async function makePilot(viewport, mobile = false) {
  const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  if (publicEndpoint) await context.addInitScript(({ endpoint, page }) => {
    globalThis.DUDU_AIR_PUBLIC_ENDPOINT = endpoint;
    globalThis.DUDU_AIR_PUBLIC_PAGE = page;
  }, { endpoint: publicEndpoint, page: publicPage });
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined });
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene && !window.flightScene) window.flightScene = detail;
      if (detail.isWebGLRenderer) {
        const original = detail.render.bind(detail);
        detail.render = (...args) => {
          original(...args);
          window.clubRenderMetrics = { ...detail.info.render, ...detail.info.memory };
        };
      }
    });
  });
  const page = await context.newPage();
  const events = [];
  sessions.push({ page, events });
  page.on('websocket', socket => {
    for (const kind of ['framesent', 'framereceived']) socket.on(kind, ({ payload }) => {
      const m = JSON.parse(payload.toString());
      if (['join', 'create', 'joined', 'rooms', 'leave', 'left', 'error', 'resume'].includes(m.type))
        events.push({ kind, type: m.type, code: m.code, phase: m.room?.phase, count: m.room?.members?.length });
    });
  });
  if (publicPage) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    cdp.on('Network.webSocketHandshakeResponseReceived', ({ response }) => publicHandshakes.push(response.status));
    cdp.on('Network.webSocketFrameError', ({ errorMessage }) =>
      publicHandshakes.push(errorMessage.match(/(?:code|status):? (\d{3})/i)?.[1] || 'transport'));
  }
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() !== 'error' || message.text().includes('favicon.ico')) return;
    if (publicPage && message.text().includes('WebSocket connection to') && /response code: (522|525)/.test(message.text())) return;
    errors.push(message.text());
  });
  return { context, page };
}

async function name(page) {
  await page.locator('#pilotName').fill('联机试飞员');
  await page.locator('#pilotNameConfirm').click();
  await page.locator('#pilotNameDialog').waitFor({ state: 'hidden' });
}

async function ready(page) {
  await page.locator('#clubPanel [data-action="ready"]').click();
  await page.getByRole('button', { name: '取消准备' }).waitFor();
}

async function active(page) {
  await page.locator('#clubHud').waitFor({ timeout: 20_000 });
  await page.locator('body[data-club-phase="playing"]').waitFor({ state: 'attached' });
  await page.waitForFunction(() => window.flightScene?.getObjectByName('飞行俱乐部联机实体')?.children
    .some(child => child.visible && child.userData.clubPlayerId), null, { timeout: 15_000 });
}

try {
  await mkdir(output, { recursive: true });
  const first = await makePilot({ width: 1160, height: 760 });
  const second = await makePilot({ width: 390, height: 844 }, true);
  const panel = first.page.locator('#clubPanel');
  const peerPanel = second.page.locator('#clubPanel');
  const inputs = [];
  first.page.on('websocket', socket => socket.on('framesent', frame => {
    const message = JSON.parse(frame.payload.toString());
    if (message.type === 'input') inputs.push(message);
  }));
  await first.page.goto(origin);
  await name(first.page);
  await first.page.locator('#clubEntry').click();
  await first.page.locator('#clubHome [data-route="closet"]').click();
  if (await first.page.locator('#closetCards').count()) await first.page.locator('#closetCards [data-item=island]').click();
  else await first.page.locator('#closetTheme').selectOption('island');
  await first.page.locator('#closetPlaneMode').click();
  await first.page.locator('#liverySelect').selectOption('mint');
  await first.page.locator('#saveWardrobe').click();
  await first.page.locator('#backModel').click();
  await first.page.locator('#clubEntry').click();
  await first.page.locator('#clubHome [data-route="multi"]').click();
  if (vite) {
    await panel.locator('#clubConnectButton').filter({ hasText: '重试连接' }).waitFor();
    await panel.locator('input[name="endpoint"]').fill(endpoint);
    const button = panel.locator('#clubConnectButton');
    await button.waitFor();
    await button.click({ timeout: 12_000 });
  }
  await connected(panel);
  await panel.locator('#clubCreate summary').click();
  const create = panel.locator('#clubCreateForm');
  await create.locator('input[name="name"]').fill(privateRoomName);
  await create.locator('select[name="zone"]').selectOption('open-water');
  await create.locator('select[name="privacy"]').selectOption('private');
  await create.locator('input[name="password"]').fill(password);
  await create.locator('select[name="duration"]').selectOption('5');
  await panel.getByRole('button', { name: '创建并加入房间' }).click();
  await panel.locator('#clubRoomCode').waitFor();
  const code = await panel.locator('#clubRoomCode').textContent();
  assert.match(code, /^[A-Z0-9]{6}$/);
  await panel.getByRole('button', { name: '复制邀请链接' }).click();
  await panel.locator('#clubPanelMessage[data-kind="copy"]').waitFor();
  const invite = new URL(await panel.locator('#clubPanelMessage').textContent());
  assert.equal(invite.searchParams.get('room'), code);
  assert.equal(invite.searchParams.get('club'), endpoint);
  assert.equal(invite.href.includes(password), false);
  await first.page.screenshot({ path: resolve(output, '01-private-room.png') });

  await second.page.goto(invite.href);
  await name(second.page);
  await connected(peerPanel);
  const join = peerPanel.locator('#clubJoin');
  assert.equal(await join.locator('input[name="roomId"]').inputValue(), code);
  assert.equal(await join.locator('input[name="password"]').inputValue(), '');
  assert.equal(await peerPanel.getByRole('button', { name: `加入${privateRoomName}` }).count(), 0, 'private room stays out of the public list');
  await join.locator('input[name="password"]').fill('wrong');
  await join.getByRole('button', { name: '按房间号加入' }).click();
  await peerPanel.getByText('房间密码不正确。').waitFor();
  await join.locator('input[name="password"]').fill(password);
  await join.getByRole('button', { name: '按房间号加入' }).click();
  await peerPanel.locator('#clubMemberList tbody tr').nth(1).waitFor();
  assert.ok(await peerPanel.getByText(/蜜桃 · 薄荷邮鸽 · 海草遮阳帽/).isVisible());
  await panel.locator('#clubMemberList tbody tr').nth(1).waitFor();
  const displayedNames = await panel.locator('#clubMemberList tbody tr b').allTextContents();
  assert.notEqual(displayedNames[0], displayedNames[1], 'the server resolves same-room names');
  const teams = await panel.locator('#clubMemberList tbody td:nth-child(2)').allTextContents();
  assert.ok(teams.some(team => team.includes('红队')) && teams.some(team => team.includes('蓝队')));
  const other = teams[0].includes('红') ? 'blue' : 'red';
  await panel.locator(`[data-action="${other}"]`).click();
  await panel.getByText('这样会让红蓝队人数相差超过一人。').waitFor();
  await second.page.screenshot({ path: resolve(output, '02-mobile-briefing.png') });

  await Promise.all([ready(first.page), ready(second.page)]);
  await panel.locator('#clubEdit summary').click();
  await panel.locator('#clubEditForm input[name="killTarget"]').fill('5');
  await panel.getByRole('button', { name: '保存房间设置' }).click();
  await panel.getByRole('button', { name: '准备', exact: true }).waitFor();
  await peerPanel.getByRole('button', { name: '准备', exact: true }).waitFor();
  await Promise.all([ready(first.page), ready(second.page)]);
  await panel.getByRole('button', { name: '开始对局' }).click();
  await panel.getByText(/准备起飞 ·/).waitFor();
  await Promise.all([active(first.page), active(second.page)]);
  const initialPlayer = await first.page.locator('body').getAttribute('data-club-player');
  await second.page.waitForFunction(id => {
    const remote = window.flightScene.getObjectByName('飞行俱乐部联机实体').children.find(child => child.userData.clubPlayerId === id);
    return remote?.getObjectByName('涂装徽章') && remote.getObjectByName('衣柜头饰');
  }, initialPlayer);
  evidence.synchronizedAppearance = true;
  await first.page.locator('#clubCombatControls [data-hud="flare"]').click();
  await first.page.locator('#clubFlareRead').filter({ hasText: '0/1' }).waitFor();
  await first.page.bringToFront();
  await first.page.keyboard.down('w');
  await first.page.waitForTimeout(440);
  await first.page.keyboard.up('w');
  assert.ok(inputs.some(input => input.pitch < -.8), 'the original W control presses the nose down');
  assert.ok(inputs.every(input => !('x' in input || 'hp' in input || 'score' in input)), 'input is intent only');
  await first.page.screenshot({ path: resolve(output, '03-desktop-combat.png') });
  await second.page.screenshot({ path: resolve(output, '04-mobile-combat.png') });
  await first.page.evaluate(() => ['play','bail','modeBtn','restartFlight','photoButton','model','challengeRestart']
    .forEach(id => document.getElementById(id).click()));
  assert.equal(await first.page.locator('#photoUI').isVisible(), false);
  assert.equal(await first.page.locator('#modelBar').isVisible(), false);
  assert.equal(await first.page.locator('body').getAttribute('data-club-phase'), 'playing');
  await first.page.keyboard.press('Space');
  await panel.getByRole('heading', { name: '对局菜单' }).waitFor();
  await panel.getByRole('button', { name: '查看海图' }).click();
  await first.page.locator('#navDialog[open]').waitFor();
  assert.equal(await first.page.locator('#setRoute').isVisible(), false);
  const before = await first.page.locator('#clubClock').textContent();
  await first.page.waitForFunction(value => document.getElementById('clubClock').textContent !== value, before);
  await first.page.keyboard.press('Escape');
  await first.page.locator('#navDialog').waitFor({ state: 'hidden' });

  await first.page.reload();
  await active(first.page);
  assert.equal(await first.page.locator('body').getAttribute('data-club-player'), initialPlayer);
  await first.page.locator('#clubFlareRead').filter({ hasText: '0/1' }).waitFor();
  const board = first.page.locator('#clubScoreboard');
  const holdScore = await board.count();
  if (holdScore) await first.page.keyboard.down('Tab');
  else await first.page.locator('#clubHud [data-hud="stats"]').click();
  const stats = holdScore ? board : panel;
  await stats.getByRole('heading', { name: '对局战绩' }).waitFor();
  assert.equal(await stats.locator('tbody tr').count(), 2);
  await first.page.screenshot({ path: resolve(output, '05-reconnected-stats.png') });
  if (holdScore) {
    await first.page.keyboard.up('Tab');
    await first.page.keyboard.press('Space');
  }
  await panel.getByRole('button', { name: '离开房间' }).click();
  await first.page.locator('#clubHome[open]').waitFor();
  await first.page.locator('#clubHome [data-route="solo"]').click();
  await first.page.locator('#play').waitFor();
  assert.equal(await first.page.locator('#clubHud').isVisible(), false);
  assert.equal(await first.page.evaluate(() => window.flightScene.getObjectByName('飞行俱乐部联机实体')
    .children.filter(model => model.visible).length), 0);

  await peerPanel.getByText(/一队长时间无人/).waitFor({ timeout: 23_000 });
  assert.equal(await peerPanel.locator('#clubResultBanner output').textContent(), '▲ 0 : 0 ●');
  assert.ok(await peerPanel.getByRole('heading', { name: '平局' }).isVisible());
  await second.page.screenshot({ path: resolve(output, '06-results.png') });
  await peerPanel.getByRole('button', { name: '返回房间' }).click();
  await peerPanel.getByRole('heading', { name: '飞行简报' }).waitFor();
  await peerPanel.getByRole('button', { name: '离开房间' }).click();
  await second.page.locator('#clubHome[open]').waitFor();

  async function lobby(page) {
    await page.locator('#clubEntry').click();
    await page.locator('#clubHome [data-route="multi"]').click();
    await connected(page.locator('#clubPanel'));
  }
  await lobby(first.page);
  await panel.locator('#clubCreate summary').click();
  await panel.locator('#clubCreateForm input[name="name"]').fill(freeRoomName);
  await panel.locator('#clubCreateForm select[name="mode"]').selectOption('free');
  await panel.locator('#clubCreateForm select[name="showWeapons"]').selectOption('false');
  await panel.getByRole('button', { name: '创建并加入房间' }).click();
  await panel.locator('#clubRoomCode').waitFor();
  await second.page.locator('#clubHome [data-route="multi"]').click();
  await connected(peerPanel);
  await peerPanel.getByRole('button', { name: `加入${freeRoomName}` }).click();
  await peerPanel.locator('#clubMemberList tbody tr').nth(1).waitFor();
  assert.equal(await peerPanel.locator('#clubTeams').isVisible(), false);
  await Promise.all([ready(first.page), ready(second.page)]);
  await panel.getByRole('button', { name: '开始对局' }).click();
  await Promise.all([active(first.page), active(second.page)]);
  assert.equal(await first.page.locator('#clubScore').isVisible(), false);
  assert.equal(await first.page.locator('#gunFire').isVisible(), false);
  assert.equal(await first.page.locator('#clubFreeBadge').isVisible(), true);
  await first.page.bringToFront();
  const freeInputStart = inputs.length;
  await first.page.keyboard.down('j');
  await first.page.waitForTimeout(300);
  await first.page.keyboard.up('j');
  assert.ok(inputs.length > freeInputStart);
  assert.ok(inputs.slice(freeInputStart).every(input => !input.gun && !input.missile && !input.flare));

  await first.page.evaluate(() => {
    const pad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    window.clubPadPolls = 0;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => { window.clubPadPolls++; return [pad]; } });
    window.clubTestPad = pad;
  });
  const padButton = (index, pressed) => first.page.evaluate(([index, pressed]) => {
    window.clubTestPad.buttons[index] = { pressed, value: Number(pressed) };
  }, [index, pressed]);
  await first.page.waitForFunction(() => window.clubPadPolls >= 2);
  await first.page.evaluate(() => { window.clubTestPad.axes[0] = .57; });
  await first.page.locator('#clubInputHints[data-device="gamepad"]').waitFor();
  await first.page.evaluate(() => { window.clubTestPad.axes[0] = 0; });
  await padButton(3, true);
  await first.page.locator('#stuntWheel[open]').waitFor();
  await padButton(3, false);
  await first.page.evaluate(() => { window.clubTestPad.axes[2] = .92; window.clubTestPad.axes[3] = .5; });
  await first.page.waitForFunction(() => [...document.querySelectorAll('#stuntWheel .act')][2].classList.contains('padSelected'));
  await padButton(0, true);
  await first.page.locator('#stuntWheel').waitFor({ state: 'hidden' });
  await padButton(0, false);
  await first.page.evaluate(() => { delete navigator.getGamepads; });
  await first.page.waitForTimeout(200);
  assert.ok(inputs.slice(freeInputStart).some(input => input.stunt === 2), 'gamepad wheel confirms the aimed sector on the wire');
  evidence.gamepad = 'synthetic standard-mapping right-stick radial selection and confirmation';
  evidence.renderMetrics = await second.page.evaluate(() => window.clubRenderMetrics);
  evidence.server = server?.stats() ?? null;
  await first.page.screenshot({ path: resolve(output, '07-free-flight.png') });
  await first.page.keyboard.press('Space');
  await panel.getByRole('button', { name: '结束联飞并回房' }).click();
  await panel.getByRole('heading', { name: '飞行简报' }).waitFor();
  await peerPanel.getByRole('heading', { name: '飞行简报' }).waitFor();
  assert.equal(await first.page.locator('#clubHud').isVisible(), false);
  assert.equal(await panel.getByRole('button', { name: '准备', exact: true }).isVisible(), true);
  await panel.getByRole('button', { name: '离开房间' }).click();
  await peerPanel.getByRole('button', { name: '离开房间' }).click();
  evidence.activeClients = 2;
  evidence.isolatedBrowserContexts = true;
  evidence.mobileViewport = '390×844';
  evidence.intentFrames = inputs.length;
  assert.deepEqual(errors, []);
  await writeFile(resolve(output, 'summary.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log('两独立浏览器客户端完成私密房邀请、密钥验证、重名、分队、准备、起飞、权威道具、非暂停菜单、重连、结算、单人恢复及公开自由联飞回房。');
} catch (error) {
  const states = await Promise.all(sessions.map(async ({ page, events }) => ({
    events, ...await page.evaluate(() => ({
      view: document.getElementById('clubPanel')?.dataset.view,
      notice: document.getElementById('clubPanelMessage')?.textContent, phase: document.body?.dataset.clubPhase,
    })).catch(() => ({ unavailable: true })),
  })));
  await writeFile(resolve(output, 'failure.json'), JSON.stringify(states, null, 2));
  throw error;
} finally {
  if (publicPage) await writeFile(resolve(output, 'handshakes.json'), JSON.stringify({ publicHandshakes, retries }, null, 2));
  await browser.close();
  await server?.close();
  await vite?.close();
  if (errors.length) console.error(errors);
}
