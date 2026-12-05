import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const output = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14');
const release = pathToFileURL(resolve('dist/dudu-flight-v14.html')).href;
const desktop = { viewport: { width: 1280, height: 800 } };
const portrait = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true };
const landscape = { ...portrait, viewport: { width: 844, height: 390 } };
await mkdir(output, { recursive: true });

async function watch(page) {
  const evidence = { errors: [], remote: [], sockets: [], sent: [], failedResources: [] };
  page.on('pageerror', error => evidence.errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') evidence.errors.push(message.text()); });
  page.on('response', response => { if (response.status() >= 400) evidence.failedResources.push([response.status(), response.url()]); });
  page.on('request', request => {
    if (/^https?:/.test(request.url()) && new URL(request.url()).hostname !== '127.0.0.1') evidence.remote.push(request.url());
  });
  page.on('websocket', socket => {
    evidence.sockets.push(socket.url());
    socket.on('framesent', frame => {
      const packet = JSON.parse(frame.payload.toString());
      if (packet.type === 'input') evidence.sent.push({
        roll: packet.roll, pitch: packet.pitch, boost: packet.boost, gun: packet.gun,
      });
    });
  });
  return evidence;
}

const shot = (page, name) => page.screenshot({ path: resolve(output, name + '.png') });
const visible = locator => locator.waitFor({ state: 'visible' });
const status = text => page => page.locator('#status').filter({ hasText: text });
const state = (page, text) => status(text)(page).waitFor({ state: 'attached' });
const route = (page, name) => page.locator('#clubHome [data-route="' + name + '"]');
async function openRoute(page, name) {
  if (!await page.locator('#clubHome').isVisible()) await page.locator('#clubEntry').click();
  await route(page, name).click();
}

function clean(evidence) {
  assert.deepEqual(evidence.errors, []);
  assert.deepEqual(evidence.remote, []);
  assert.deepEqual(evidence.failedResources, []);
}

test('new pilot plays the disconnected V14 file, from launch through rings, bail, photo and relaunch', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ ...desktop, offline: true, acceptDownloads: true });
  page.setDefaultTimeout(12_000);
  const evidence = await watch(page);
  await page.addInitScript(() => {
    window.decodedSources = [];
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.buffer) window.decodedSources.push(this.buffer.duration);
      return start.apply(this, args);
    };
  });
  await page.goto(release);
  await visible(route(page, 'solo'));
  assert.equal(await page.locator(':focus').getAttribute('data-route'), 'solo');
  await shot(page, 'v14-desktop-first');
  await page.keyboard.press('Enter');
  await visible(status('手动驾驶')(page));
  await page.locator('#modeBtn').click();
  await visible(status('自动驾驶')(page));
  await page.locator('#modeBtn').click();
  await visible(status('自动航展')(page));
  await openRoute(page, 'solo');
  await visible(status('手动驾驶')(page));
  await page.waitForFunction(() => window.decodedSources.length > 0);
  await page.locator('#play').click();
  await visible(status('已暂停')(page));
  const altitude = await page.locator('#alt').innerText();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('#alt').innerText(), altitude);
  await page.locator('#play').click();
  await visible(status('手动驾驶')(page));

  await openRoute(page, 'course');
  await visible(page.locator('#challengeRoutes'));
  await page.locator('#challengeChoices button').first().click();
  await visible(page.locator('#challengeRead[data-passed="1"]'));
  await shot(page, 'v14-first-ring');
  await page.keyboard.press('e');
  await visible(status('降落伞滑翔')(page));
  await visible(page.locator('#challengeRead[data-state="ended"]'));
  await shot(page, 'v14-parachute');
  await page.locator('#photoButton').click();
  await visible(page.locator('#photoUI'));
  const download = page.waitForEvent('download');
  await page.locator('#photoShutter').click();
  const photo = await download;
  assert.match(photo.suggestedFilename(), /\.png$/);
  await photo.saveAs(resolve(output, 'v14-photo-export.png'));
  await page.keyboard.press('Escape');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'photoButton');
  await openRoute(page, 'solo');
  await visible(status('手动驾驶')(page));
  assert.equal(await page.locator('#challengeRead').isVisible(), false);
  await openRoute(page, 'multi');
  await visible(page.getByRole('button', { name: '打开主机游戏页' }));
  assert.deepEqual(evidence.sockets, []);
  await shot(page, 'v14-offline-room-entry');
  clean(evidence);
  await writeFile(resolve(output, 'offline.json'), JSON.stringify({
    browser: browser.version(), decodedSources: await page.evaluate(() => window.decodedSources.length),
    rings: 1, pausedAltitude: altitude, downloaded: photo.suggestedFilename(), ...evidence,
  }, null, 2));
});

test('returning profile, settings migration, keyboard focus, repaint and storage fallback', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ ...desktop, offline: true });
  const evidence = await watch(page);
  await page.addInitScript(() => {
    if (localStorage.getItem('v14-fixture')) return;
    localStorage.setItem('v14-fixture', '1');
    localStorage.setItem('dudu-air-pilot', JSON.stringify({
      schemaVersion: 1, name: '回流试飞员', onboarded: true, liveryId: 'mint',
      controls: { lookSensitivity: 1.2, invertY: true, rumble: null },
      audio: { master: .71, combat: 2 },
    }));
    localStorage.setItem('dudu-quality', '0');
    localStorage.setItem('dudu-sound', 'off');
  });
  await page.goto(release);
  await visible(page.locator('#clubHome[open]'));
  await page.keyboard.press('Escape');
  await visible(status('自动航展')(page));
  const summary = page.locator('#toolsMenu summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  await visible(page.locator('#toolsMenu[open] #clubOptions'));
  await page.locator('#clubOptions').focus();
  await page.keyboard.press('Enter');
  await visible(page.locator('#clubSettings[open]'));
  assert.equal(await page.locator('#qualitySelect').inputValue(), '0');
  assert.equal(await page.locator('#pref-lookSensitivity').inputValue(), '1.2');
  assert.equal(await page.locator('#pref-master').inputValue(), '0.71');
  assert.equal(await page.locator('#pref-combat').inputValue(), '1');
  assert.equal(await page.locator('#settingsSound').isChecked(), false);
  await page.waitForTimeout(250);
  await shot(page, 'v14-desktop-settings');
  const theme = page.locator('#themeChoices input:checked');
  assert.equal(await theme.inputValue(), 'air');
  for (const [id, surface] of [['air', 'rgb(247, 250, 252)'], ['night', 'rgb(24, 38, 53)'], ['berry', 'rgb(255, 249, 244)']]) {
    await page.locator('#themeChoices input[value=' + id + ']').check();
    assert.equal(await page.locator('#clubSettings').evaluate(el => getComputedStyle(el).backgroundColor), surface);
    assert.equal(await page.locator('#flightHeader').evaluate(el => getComputedStyle(el).backgroundColor), surface);
    assert.equal(await page.locator('html').getAttribute('data-theme'), id);
  }
  const canvasWidth = () => page.locator('#view').evaluate(canvas => canvas.width);
  const low = await canvasWidth();
  await page.getByRole('tab',{name:'画面'}).click();
  await page.locator('#qualitySelect').selectOption('2');
  assert.ok(await canvasWidth() > low);
  await page.locator('#pref-flightHints').uncheck();
  assert.equal(await page.locator('body.quiet-hud').count(), 1);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#toolsMenu summary'));
  assert.equal(await summary.evaluate(el => el === document.activeElement), true);
  assert.equal(await page.locator('#controlHints').isVisible(), false);
  await page.reload();
  await openRoute(page, 'settings');
  assert.equal(await page.locator('#qualitySelect').inputValue(), '2');
  assert.equal(await theme.inputValue(), 'berry');
  assert.equal(await page.locator('#pref-flightHints').isChecked(), false);
  await page.locator('#settingsReset').click();
  assert.equal(await theme.inputValue(), 'air');
  assert.equal(await page.locator('#qualitySelect').inputValue(), 'auto');
  assert.equal(await page.locator('#settingsSound').isChecked(), true);
  assert.equal(await page.locator('#pref-flightHints').isChecked(), true);
  assert.equal(await page.locator('#pref-master').inputValue(), '0.65');
  await page.keyboard.press('Escape');
  await openRoute(page, 'closet');
  await visible(page.locator('#modelBar'));
  assert.equal(await page.locator('#closetName').textContent(), '回流试飞员');
  await page.locator('#closetPlaneMode').click();
  assert.equal(await page.locator('#liverySelect').inputValue(), 'mint');
  await page.locator('#liverySelect').selectOption('night');
  await page.locator('#saveWardrobe').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#clubEntry').evaluate(el => el === document.activeElement), true);
  await page.reload();
  await openRoute(page, 'closet');
  await page.locator('#closetPlaneMode').click();
  assert.equal(await page.locator('#liverySelect').inputValue(), 'night');
  clean(evidence);

  for (const storage of ['corrupt', 'unavailable']) {
    const fallback = await browser.newPage({ ...portrait, offline: true });
    const fallbackEvidence = await watch(fallback);
    await fallback.addInitScript(mode => {
      if (mode === 'corrupt') {
        localStorage.setItem('dudu-air-pilot', '{ broken');
        localStorage.setItem('dudu-quality', 'wrong');
      } else {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Disabled', 'SecurityError'); } });
      }
    }, storage);
    await fallback.goto(release);
    await visible(route(fallback, 'settings'));
    await route(fallback, 'settings').tap();
    await visible(fallback.locator('#clubSettings[open]'));
    await fallback.getByRole('group', { name: '界面主题' }).getByRole('radio', { name: '午夜机库', exact: true }).check();
    assert.equal(await fallback.locator('html').getAttribute('data-theme'), 'night');
    assert.equal(await fallback.locator('#qualitySelect').inputValue(), 'auto');
    await fallback.getByRole('tab',{name:'画面'}).click();
    await fallback.locator('#qualitySelect').selectOption('0');
    assert.match(await fallback.locator('#settingsStatus').innerText(), storage === 'corrupt' ? /已生效/ : /无法保存/);
    await fallback.locator('#settingsReset').tap();
    await fallback.locator('#clubSettings button[aria-label="关闭设置"]').tap();
    await openRoute(fallback, 'solo');
    await state(fallback, '手动驾驶');
    clean(fallbackEvidence);
    await fallback.close();
  }
});

async function points(page, stick, extra) {
  const cdp = await page.context().newCDPSession(page);
  const boxPoint = async (selector, id, xFraction) => {
    const box = await page.locator(selector).boundingBox();
    assert.ok(box, selector);
    return { id, x: box.x + box.width * xFraction, y: box.y + box.height * .5 };
  };
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const a = await boxPoint(stick, 1, .78);
  const b = await boxPoint(extra, 2, .5);
  await touch('touchStart', [a]);
  await touch('touchStart', [a, b]);
  return () => touch('touchCancel', []);
}

test('touch layout, two concurrent pointers, resize and real browser focus loss', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({ ...portrait, offline: true });
  const page = await context.newPage();
  const evidence = await watch(page);
  await page.goto(release);
  await visible(route(page, 'solo'));
  await shot(page, 'v14-touch-first');
  await route(page, 'solo').tap();
  await state(page, '手动驾驶');
  await shot(page, 'v14-touch-flight');
  const cancel = await points(page, '#joystick', '#boost');
  await visible(page.locator('#joystick.engaged'));
  await visible(page.locator('#boost.down'));
  await page.setViewportSize(landscape.viewport);
  await page.locator('#joystick.engaged').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#boost.down').count(), 0);
  await cancel();
  const cancelSecond = await points(page, '#joystick', '#boost');
  await visible(page.locator('#boost.down'));
  // Playwright gives every page synthetic focus. Disable that so the tab switch fires a browser blur.
  const focus = await context.newCDPSession(page);
  await focus.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const other = await context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  await page.waitForFunction(() => !document.hasFocus(), undefined, { timeout: 5000 });
  assert.equal(await page.locator('#joystick.engaged, #boost.down').count(), 0);
  await page.bringToFront();
  await page.waitForFunction(() => document.hasFocus());
  await cancelSecond();
  await shot(page, 'v14-touch-landscape');
  const dimensions = await page.locator('#view').evaluate(canvas => ({
    css: [canvas.clientWidth, canvas.clientHeight], buffer: [canvas.width, canvas.height],
  }));
  assert.deepEqual(dimensions.css, [844, 390]);
  assert.ok(dimensions.buffer.every(n => n > 0));
  await page.locator('#wide').tap();
  await visible(page.locator('body.simPortrait #view'));
  await page.waitForFunction(() => document.querySelector('#view').clientWidth === 390);
  await shot(page, 'v14-touch-manual-rotate');
  clean(evidence);
  await writeFile(resolve(output, 'touch.json'), JSON.stringify({ dimensions, focusReleased: true, simultaneousTouch: true, manualRotate: true }, null, 2));
});


test('a newer profile is preserved byte for byte while name, appearance and preferences work in this page', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ ...desktop, offline: true });
  const raw = '{  "schemaVersion": 42, "extra": {"untouched":["测试存档",42]}, "name":"来自新版" }\n';
  await page.addInitScript(saved => {
    if (localStorage.getItem('dudu-air-pilot') === null) {
      localStorage.setItem('dudu-air-pilot', saved);
      localStorage.setItem('dudu-quality', '0');
      localStorage.setItem('dudu-sound', 'on');
    }
  }, raw);
  await page.goto(release);
  const baseline = await page.evaluate(() => Object.fromEntries(
    ['dudu-air-pilot', 'dudu-quality', 'dudu-sound'].map(key => [key, localStorage.getItem(key)])));
  assert.equal(baseline['dudu-air-pilot'], raw);
  await visible(page.locator('#departureStorage').filter({ hasText: '原档案已保留' }));
  await page.keyboard.press('Escape');
  await openRoute(page, 'settings');
  await page.getByRole('tab',{name:'画面'}).click();
  await page.locator('#qualitySelect').selectOption('2');
  await page.getByRole('tab',{name:'音量'}).click();
  await page.locator('#pref-master').fill('.23');
  await page.getByRole('tab',{name:'外观'}).click();
  await page.locator('#themeChoices input[value=berry]').check();
  await page.getByRole('tab',{name:'音量'}).click();
  await page.locator('#settingsSound').uncheck();
  assert.match(await page.locator('#settingsStatus').innerText(), /仅在本次会话有效/);
  assert.equal(await page.locator('#pref-master').inputValue(), '0.23');
  await page.keyboard.press('Escape');
  await openRoute(page, 'closet');
  await page.locator('#renamePilot').click();
  await page.locator('#pilotName').fill('此次飞行');
  await page.locator('#pilotNameConfirm').click();
  await visible(page.locator('#closetName').filter({ hasText: '此次飞行' }));
  await page.locator('#closetPlaneMode').click();
  await page.locator('#liverySelect').selectOption('mint');
  await page.locator('#saveWardrobe').click();
  assert.match(await page.locator('#closetStatus').innerText(), /原档案已保留/);
  const snapshot = () => page.evaluate(() => Object.fromEntries(
    ['dudu-air-pilot', 'dudu-quality', 'dudu-sound'].map(key => [key, localStorage.getItem(key)])));
  assert.deepEqual(await snapshot(), baseline);
  await page.reload();
  await openRoute(page, 'settings');
  assert.equal(await page.locator('#qualitySelect').inputValue(), '0');
  assert.equal(await page.locator('#pref-master').inputValue(), '0.65');
  assert.deepEqual(await snapshot(), baseline);
  assert.equal(await page.locator('#themeChoices input:checked').inputValue(), 'air');
  await writeFile(resolve(output, 'future-profile.json'), JSON.stringify({
    fixtureSchema: 42, profileUnchanged: true, editNameApplied: true, sessionAudioApplied: true,
    qualityAndMuteUnchanged: true, reloadedSessionDefaults: true,
  }, null, 2));
});

test('desktop settings fit and all three viewport layouts keep return and reset reachable', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const records = [];
  for (const [name, options] of [
    ['desktop-720', { viewport: { width: 1280, height: 720 } }],
    ['landscape', landscape],
    ['portrait', portrait],
  ]) {
    const page = await browser.newPage({ ...options, offline: true });
    await page.goto(release);
    await page.keyboard.press('Escape');
    await page.locator('#toolsMenu summary').click();
    await page.locator('#clubOptions').click();
    await page.getByRole('tab',{name:'音量'}).click();
    const layout = await page.locator('#clubSettings').evaluate(dialog => {
      const groups = dialog.querySelector('.settingsGroups');
      const control = selector => {
        const node = dialog.querySelector(selector);
        const rect = node.getBoundingClientRect();
        return rect.top >= 0 && rect.bottom <= innerHeight &&
          node.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2));
      };
      const panel = dialog.getBoundingClientRect();
      const rail = dialog.querySelector('.settingsTabs').getBoundingClientRect();
      const pane = groups.getBoundingClientRect();
      return { scroll: groups.scrollHeight - groups.clientHeight, close: control('[autofocus]'),
        reset: control('#settingsReset'), fullScreen: Math.abs(panel.width - innerWidth) < 2 && Math.abs(panel.height - innerHeight) < 2,
        sidebar: rail.right <= pane.left + 1 && rail.top <= pane.top + 1 };
    });
    assert.ok(layout.close && layout.reset && layout.fullScreen && layout.sidebar, name);
    if (name === 'desktop-720') {
      await page.getByRole('tab',{name:'音量'}).press('Home');
      await page.getByRole('tab',{name:'外观'}).press('ArrowDown');
      assert.equal(await page.getByRole('tab',{name:'画面'}).getAttribute('aria-selected'),'true');
      await page.getByRole('tab',{name:'音量'}).click();
      assert.deepEqual(await page.locator('.settingsTabs').getByRole('tab').allTextContents(),
        ['外观','画面','操控','音量']);
      assert.equal(await page.getByRole('tabpanel').count(), 1);
    }
    await shot(page, 'settings-' + name);
    if (name !== 'desktop-720') await page.locator('.settingsGroups').evaluate(groups => { groups.scrollTop = groups.scrollHeight; });
    await page.locator('#settingsReset').click();
    assert.match(await page.locator('#settingsStatus').textContent(), /已恢复默认设置/);
    await page.locator('#clubSettings button[aria-label="关闭设置"]').click();
    await page.locator('#clubSettings').waitFor({ state: 'hidden' });
    await openRoute(page, 'closet');
    await page.locator('#closetPlaneMode').click();
    await shot(page, 'hangar-' + name);
    await page.locator('[data-turn="0.35"]').click();
    await page.locator('[data-zoom="-0.55"]').click();
    await shot(page, 'hangar-rotate-and-zoom-' + name);
    assert.equal(await page.locator('#backModel').isVisible(), true);
    records.push({ name, ...layout });
    await page.close();
  }
  await writeFile(resolve(output, 'layouts.json'), JSON.stringify(records, null, 2));
});

test('two independent loopback browsers create, join, fly, reconnect and settle the same round', async t => {
  const server = createClubServer({ countdownMs: 500, staticDir: resolve('dist/pages-v14') });
  t.after(() => server.close());
  const { port } = await server.listen(0, '127.0.0.1');
  const url = 'http://127.0.0.1:' + port + '/';
  const hostBrowser = await launchBrowser();
  const peerBrowser = await launchBrowser();
  t.after(() => Promise.all([hostBrowser.close(), peerBrowser.close()]));
  const host = await hostBrowser.newPage(desktop);
  const peer = await peerBrowser.newPage(landscape);
  const h = await watch(host);
  const g = await watch(peer);
  await peer.addInitScript(() => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene && !window.flightScene) window.flightScene = detail;
    });
  });
  for (const [page, name] of [[host, '合成房主'], [peer, '合成僚机']]) {
    const response = await page.goto(url);
    assert.equal(response.status(), 200);
    assert.match(await page.title(), /V14/);
    await openRoute(page, 'multi');
    await visible(page.locator('#clubConnectButton').filter({ hasText: '重新连接' }));
    await page.locator('#clubPilot').fill(name);
  }
  const hp = host.locator('#clubPanel'), gp = peer.locator('#clubPanel');
  await hp.locator('#clubCreate summary').click();
  await hp.locator('#clubCreateForm input[name="name"]').fill('本机试飞房');
  await hp.locator('#clubCreateForm select[name="zone"]').selectOption('open-water');
  await hp.locator('#clubCreateForm select[name="duration"]').selectOption('1');
  await host.waitForTimeout(250);
  const nameBox = await hp.locator('#clubCreateForm input[name=name]').boundingBox();
  assert.ok(nameBox.width > 480, 'the host form uses the dialog width');
  await shot(host, 'lobby-create');
  await hp.getByRole('button', { name: '创建并加入房间' }).click();
  await visible(hp.locator('#clubRoomCode'));
  const room = await hp.locator('#clubRoomCode').innerText();
  await gp.getByRole('button',{name:'刷新'}).click();
  const listing = gp.getByRole('button',{name:'加入本机试飞房'});
  await visible(listing);
  await peer.setViewportSize(desktop.viewport);
  await listing.focus();
  await gp.getByRole('button',{name:'刷新'}).evaluate(el=>el.click());
  assert.equal(await listing.evaluate(el=>el===document.activeElement),true);
  await peer.waitForTimeout(260);
  const roomBox = await gp.locator('.club-room-entry').first().boundingBox();
  const joinBox = await gp.locator('#clubJoin').boundingBox();
  assert.ok(roomBox.width > 360 && roomBox.x + roomBox.width <= joinBox.x, 'room browser and join form have separate desktop columns');
  await shot(peer,'lobby-select');
  await peer.setViewportSize(landscape.viewport);
  const joinCode = gp.locator('#clubJoin input[name="roomId"]');
  const join = gp.getByRole('button', { name: '按房间号加入' });
  await joinCode.fill(room === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ');
  await join.click();
  await visible(gp.getByText('房间不存在或已经关闭。'));
  await joinCode.fill(room);
  await join.click();
  await visible(gp.locator('#clubMemberList tbody tr').nth(1));
  const seat = await peer.locator('body').getAttribute('data-club-player');
  assert.ok(seat);
  await shot(host, 'v14-local-room');
  for (const panel of [hp, gp]) await panel.getByRole('button', { name: '准备', exact: true }).click();
  await hp.getByRole('button', { name: '开始对局' }).click();
  await Promise.all([host, peer].map(page => visible(page.locator('#clubHud[data-alive="true"]'))));
  const cancel = await points(peer, '#joystick', '#gunFire');
  await peer.waitForFunction(() => document.querySelector('#joystick').classList.contains('engaged'));
  await t.waitFor(() => g.sent.some(input => input.gun && Math.abs(input.roll) > .3), { timeout: 5000 });
  await cancel();
  await peer.waitForFunction(() => {
    const compass = document.querySelector('#compass').getBoundingClientRect();
    const markers = [...document.querySelectorAll('.club-aircraft-marker')];
    return markers.length > 0 && markers.every(marker => marker.getBoundingClientRect().top >= compass.bottom);
  });
  await shot(peer, 'v14-local-touch-match');
  const modelParity = await peer.evaluate(() => {
    const local = window.flightScene.getObjectByName('航展飞机');
    const remote = window.flightScene.getObjectByName('飞行俱乐部机体');
    return ['座舱侧缘饰条', '座舱挡风玻璃', '挡风玻璃后框'].every(name => {
      const a = local?.getObjectByName(name), b = remote?.getObjectByName(name);
      return a?.isMesh && b?.isMesh && a.geometry === b.geometry && a.material === b.material;
    });
  });
  assert.equal(modelParity, true, 'the solo rig and remote plane share the revised cockpit meshes');
  await peer.locator('#toolsMenu summary').tap();
  await peer.locator('#clubLobby').tap();
  await gp.getByRole('button', { name: '设置', exact: true }).tap();
  await visible(peer.locator('#clubSettings[open]'));
  await peer.locator('#clubSettings button[aria-label="关闭设置"]').tap();
  await peer.waitForFunction(() => document.activeElement === document.querySelector('#toolsMenu summary'));
  await peer.reload();
  await visible(peer.locator('body[data-club-phase="playing"] #clubHud'));
  assert.equal(await peer.locator('body').getAttribute('data-club-player'), seat);
  assert.equal(g.sockets.length, 2);
  await shot(peer, 'v14-local-recovered');
  await Promise.all([hp, gp].map(panel => panel.locator('#clubResultBanner').waitFor({ timeout: 75_000 })));
  const score = await hp.locator('#clubResultBanner output').innerText();
  assert.equal(await gp.locator('#clubResultBanner output').innerText(), score);
  await shot(host, 'v14-local-results');
  await hp.getByRole('button', { name: '返回房间' }).click();
  assert.equal(await gp.locator('#clubResultBanner').isVisible(), true);
  await gp.getByRole('button', { name: '返回房间' }).click();
  await visible(gp.getByRole('heading', { name: '飞行简报' }));
  await hp.getByRole('button', { name: '离开房间' }).click();
  await visible(host.locator('#clubHome[open]'));
  assert.deepEqual(h.sockets, [url.replace(/^http/, 'ws') + 'ws']);
  assert.ok(g.sockets.every(socket => socket === h.sockets[0]));
  clean(h);
  clean(g);
  await writeFile(resolve(output, 'local-match.json'), JSON.stringify({
    browsers: [hostBrowser.version(), peerBrowser.version()], webSocketConnections: [h.sockets.length, g.sockets.length],
    invalidRoomReported: true, sameSeat: true, touchInputObserved: true, modelParity, score, individualConfirmation: true,
    pageErrors: [h.errors, g.errors],
  }, null, 2));
});

test('wardrobe cards preview before saving and keep the model, cards and controls usable on small screens', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1192, height: 670 }, offline: true });
  const evidence = await watch(page);
  const card = id => page.locator('#closetCards [data-item="' + id + '"]');
  const save = page.locator('#saveWardrobe');
  await page.goto(release);
  await openRoute(page, 'closet');
  assert.equal(await page.locator('#closetCards button').count(), 6);
  await card('aviation').focus();
  await page.keyboard.press('Enter');
  assert.equal(await card('aviation').getAttribute('aria-pressed'), 'true');
  assert.equal(await card('aviation').locator('small').textContent(), '试穿中');
  await shot(page, 'wardrobe-desktop');
  await page.locator('#backModel').click();
  await openRoute(page, 'closet');
  assert.equal(await card('aviation').getAttribute('aria-pressed'), 'false');
  await card('island').click();
  await save.click();
  assert.equal(await card('island').locator('small').textContent(), '已穿戴');
  await page.reload();
  await openRoute(page, 'closet');
  assert.equal(await card('island').getAttribute('aria-pressed'), 'true');
  for (const [name, width, height] of [['portrait',390,844], ['narrow',320,568], ['landscape',844,390]]) {
    await page.setViewportSize({ width, height });
    await page.locator('[data-category=shoes]').click();
    await card('boots').click();
    const stage = await page.locator('#closetStage').boundingBox();
    const grid = await page.locator('#closetCards').boundingBox();
    assert.ok(stage.width > 100 && stage.height > 100 && grid.height > 94, name + ' has visible model and card row');
    assert.ok(width < height ? stage.y + stage.height <= grid.y : stage.x + stage.width <= grid.x);
    for (const target of [save, page.locator('[data-turn="0.35"]'), page.locator('#backModel')]) {
      assert.ok(await target.evaluate(el => {
        const box = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
      }), name + ' button is unobstructed');
    }
    await page.locator('[data-category=theme]').click();
    await card('aviation').click();
    await shot(page, 'wardrobe-' + name);
  }
  clean(evidence);
});
