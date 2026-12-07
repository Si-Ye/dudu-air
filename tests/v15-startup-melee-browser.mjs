import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v15/home-startup');
await mkdir(output, { recursive: true });
const server = createClubServer({ staticDir: resolve('dist/pages-v15') });
const { port } = await server.listen(0);
const browser = await launchBrowser();
let allowHome, allowFlight;
const homeHeld = new Promise(resolve => { allowHome = resolve; });
const flightHeld = new Promise(resolve => { allowFlight = resolve; });

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [], requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(new URL(request.url()).pathname));
  await page.route('**/home-scene-*.js', async route => {
    await homeHeld;
    await route.continue();
  });
  await page.route('**/flight-runtime-*.js', async route => {
    await flightHeld;
    await route.continue();
  });
  function observeFlight() {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene && !window.rootScene) window.rootScene = detail;
      if (!detail.isWebGLRenderer) return;
      const render = detail.render.bind(detail);
      detail.render = (...args) => {
        const out = render(...args);
        if (args[0] === window.rootScene && args[1].isPerspectiveCamera && document.body.dataset.melee) {
          const view = args[1];
          window.meleeCamera = { position: view.position.toArray(), direction: view.matrixWorld.elements.slice(8, 11).map(v => -v) };
          window.meleeFrames ??= [];
          if (window.meleeFrames.length < 250) window.meleeFrames.push({ time: performance.now(),
            calls: detail.info.render.calls, triangles: detail.info.render.triangles });
          if (window.combatMotion && document.body.dataset.melee === 'fly') {
            const rig = args[0].getObjectByName('航展飞机');
            if (rig?.visible) window.combatMotion.push(rig.position.toArray());
          }
        }
        return out;
      };
    });
  }
  await page.addInitScript(observeFlight);

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' });
  const home = page.locator('#clubHome:modal');
  const tutorial = page.locator('#tutorialDialog:modal');
  const trigger = page.locator('#tutorialTrainingTrigger');
  const entry = page.locator('#meleeEntry');
  await home.getByRole('button', { name: '教程&训练', exact: true }).click();
  await tutorial.waitFor();
  assert.equal(await page.locator('html').getAttribute('data-home-boot'), '');
  assert.equal(requests.some(path => path.includes('flight-runtime-')), false);
  for (let i = 0; i < 9; i++) await trigger.click();
  assert.equal(await entry.isVisible(), false, 'nine title taps do not reveal the secret');
  await trigger.click();
  await entry.waitFor();
  assert.match(await entry.locator('h2').textContent(), /百机大战/);
  assert.equal(requests.some(path => path.includes('flight-runtime-')), false);
  await page.screenshot({ path: resolve(output, '百机大战-入口.png') });

  await entry.getByRole('button', { name: '关闭百机大战入口' }).click();
  await tutorial.getByRole('button', { name: '关闭教程' }).click();
  allowHome();
  await page.waitForFunction(() => performance.getEntriesByName('dudu-home-first-frame').length);
  assert.equal(requests.some(path => path.includes('flight-runtime-')), false, 'a live 3D home does not request the flight runtime');
  await page.screenshot({ path: resolve(output, '首页-动态.png') });

  await home.getByRole('button', { name: '教程&训练', exact: true }).click();
  for (let i = 0; i < 10; i++) await trigger.click();
  await entry.getByRole('button', { name: '进入观战' }).click();
  await entry.getByRole('status').waitFor();
  allowFlight();
  const hud = page.locator('#meleeHud');
  await hud.waitFor();
  assert.equal(await page.locator('body').getAttribute('data-melee'), 'watch');
  assert.match(await hud.locator('#meleeCount').textContent(), /AI 100/);
  assert.match(await hud.locator('#meleeMode').textContent(), /自由视角/);
  await page.waitForFunction(() => window.meleeCamera?.direction[1] < -.65);
  await page.waitForFunction(() => window.rootScene.getObjectByName('百机大战').children.some(node => node.userData.clubPlayerId));
  const models = (page, prefix) => page.evaluate(name => {
    const signatures = new Set();
    window.rootScene.traverse(rig => {
      if (!rig.name.startsWith(name) || !rig.visible) return;
      const meshes = [];
      rig.traverse(node => {
        if (!node.isMesh) return;
        const mats = (Array.isArray(node.material) ? node.material : [node.material]).map(mat => mat.color?.getHex());
        meshes.push([node.name, node.geometry.id, mats]);
      });
      signatures.add(JSON.stringify(meshes));
    });
    return [...signatures];
  }, prefix);
  const arenaModels = new Set(await models(page, '联机飞机 melee-'));
  const missile = (page, root) => page.evaluate(groupName => {
    const group = window.rootScene.getObjectByName(groupName);
    const model = group?.children.find(node => node.visible && node.name === '飞行导弹');
    if (!model) return null;
    const hull = model.getObjectByName('红白涂装弹体');
    const components = [];
    hull?.traverse(node => { if (node.isMesh) components.push(node.geometry.id); });
    return { components, tails: model.children.map(node => node.name), model: model.name };
  }, root);
  await page.screenshot({ path: resolve(output, '百机大战-观战.png') });
  const mouseCaptured = () => page.evaluate(() => document.pointerLockElement?.id === 'view');
  if (await mouseCaptured()) await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.pointerLockElement);
  await page.mouse.click(660, 430);
  await page.waitForFunction(() => document.pointerLockElement?.id === 'view');
  const beforeTurn = await page.evaluate(() => window.meleeCamera.direction);
  await page.mouse.move(750, 468, { steps: 6 });
  await page.waitForFunction(([x, y, z]) => {
    const next = window.meleeCamera.direction;
    return next[0] * -z + next[2] * x > .035 && next[1] < y - .012;
  }, beforeTurn);
  await page.keyboard.press('r');
  const cameraPosition = page => page.evaluate(() => window.meleeCamera.position);
  const flightOrigin = await cameraPosition(page);
  await page.keyboard.down('Space');
  await page.waitForFunction(y => window.meleeCamera.position[1] >= Math.max(182, y + 18), flightOrigin[1]);
  await page.keyboard.up('Space');
  const [, high] = await cameraPosition(page);
  await page.keyboard.down('Shift');
  await page.waitForFunction(y => window.meleeCamera.position[1] < y - 10, high);
  await page.keyboard.up('Shift');
  const flightLevel = await cameraPosition(page);
  await page.keyboard.press('w');
  await page.keyboard.down('w');
  const travel = await page.waitForFunction(([x, , z]) => {
    const current = window.meleeCamera.position;
    const distance = Math.hypot(current[0] - x, current[2] - z);
    return distance > 610 && distance;
  }, flightLevel).then(handle => handle.jsonValue());
  await page.waitForFunction(() => window.meleeCamera.position[2] < -665);
  await page.keyboard.up('w');
  const hover = await cameraPosition(page);
  assert.ok(Math.abs(hover[1] - flightLevel[1]) < 1);
  await page.waitForTimeout(160);
  assert.deepEqual(await cameraPosition(page), hover);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.pointerLockElement);
  assert.match(await hud.locator('#meleeMode').textContent(), /自由视角/);
  await page.screenshot({ path: resolve(output, '百机大战-全图自由观战.png') });
  for (let pass = 0; pass < 3 && arenaModels.size < 2; pass++) {
    await hud.getByRole('button', { name: '下一架' }).click();
    const name = (await hud.locator('#meleeMode').textContent()).match(/AI \d+/)[0];
    await page.waitForFunction(id => window.rootScene.getObjectByName('联机飞机 melee-' + id), name.split(' ')[1]);
    for (const shape of await models(page, '联机飞机 melee-')) arenaModels.add(shape);
  }
  assert.equal(arenaModels.size, 2, 'both aircraft liveries can be followed in the full-map battle');
  if (!(await hud.locator('#meleeMode').textContent()).includes('跟随')) await hud.getByRole('button', { name: '下一架' }).click();
  assert.match(await hud.locator('#meleeMode').textContent(), /跟随 AI/);
  await page.mouse.move(710, 380);
  await page.mouse.wheel(0, -480);
  await page.screenshot({ path: resolve(output, '百机大战-跟随机模.png') });
  await page.keyboard.down('a');
  await hud.locator('#meleeMode').filter({ hasText: /自由视角/ }).waitFor();
  await page.keyboard.up('a');

  await page.evaluate(() => {
    window.meleePad = { index: 0, id: 'observer pad', mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.meleePad] });
  });
  const gamepadOrigin = await cameraPosition(page);
  await page.waitForTimeout(120);
  await page.evaluate(() => {
    window.meleePad.axes[0] = .88;
    window.meleePad.axes[2] = .43;
    window.meleePad.buttons[7] = { pressed: true, value: 1 };
  });
  await page.waitForFunction(([x, y, z]) => {
    const pose = window.meleeCamera.position;
    return Math.hypot(pose[0] - x, pose[2] - z) > 14 && pose[1] > y + 14;
  }, gamepadOrigin);
  await page.evaluate(() => {
    window.meleePad.axes.fill(0);
    window.meleePad.buttons[7] = { pressed: false, value: 0 };
  });
  await hud.getByRole('button', { name: '加入战斗' }).click();
  assert.equal(await page.locator('body').getAttribute('data-melee'), 'fly');
  await page.locator('#clubHud[data-mode="team"]').waitFor();
  assert.equal(await hud.isVisible(), false);
  assert.equal(await page.locator('#flightHeader').isVisible(), true);
  assert.match(await page.locator('#clubScore').textContent(), /AI 100/);
  await page.evaluate(() => {
    window.arenaCombatHud = document.querySelector('#clubHud');
    window.combatMotion = [];
  });
  await page.waitForFunction(() => window.combatMotion.length >= 80);
  const flightSteps = await page.evaluate(() => {
    const frames = window.combatMotion;
    window.combatMotion = null;
    return frames.slice(1).map((point, i) => Math.hypot(...point.map((value, axis) => value - frames[i][axis])));
  });
  assert.ok(flightSteps.filter(step => step < 1e-5).length / flightSteps.length < .06, 'the aircraft keeps moving between 30 Hz ticks');
  await page.keyboard.down('Tab');
  await page.waitForFunction(() => document.querySelectorAll('#scoreRoster tbody tr').length === 101);
  assert.equal(await page.locator('#clubScoreboard').isVisible(), true);
  await page.keyboard.up('Tab');
  assert.equal(await page.locator('#clubScoreboard').isVisible(), false);
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await page.keyboard.press('n');
  await page.locator('#clubMissileCount').filter({ hasText: '0/2' }).waitFor();
  await page.locator('#clubFlareCount').filter({ hasText: '2/3' }).waitFor();
  await page.waitForFunction(() => window.rootScene.getObjectByName('飞行俱乐部联机实体')?.children.some(node => node.visible && node.name === '飞行导弹'));
  const arenaMissile = await missile(page, '飞行俱乐部联机实体');
  assert.ok(arenaMissile.components.length > 0);
  assert.deepEqual(arenaMissile.tails, ['红白涂装弹体', '尾焰', '渐隐尾迹']);
  await page.screenshot({ path: resolve(output, '百机大战-导弹连发.png') });
  await page.locator('#clubMissileCount').filter({ hasText: '1/2' }).waitFor();
  await page.screenshot({ path: resolve(output, '百机大战-参战.png') });
  await page.keyboard.press('Space');
  const matchPanel = page.locator('#clubPanel:modal[data-view="match"]');
  await matchPanel.waitFor();
  assert.equal(await matchPanel.getByRole('button', { name: '设置', exact: true }).isVisible(), true);
  await matchPanel.getByRole('button', { name: '查看海图' }).click();
  await page.locator('#navDialog:modal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#navDialog:modal').waitFor({ state: 'hidden' });
  await page.keyboard.press('Space');
  await matchPanel.getByRole('button', { name: '返回观战' }).click();
  assert.equal(await page.locator('body').getAttribute('data-melee'), 'watch');
  assert.equal(await page.locator('#clubHud').isVisible(), false);
  if (await mouseCaptured()) await page.keyboard.press('Escape');
  const result = await page.evaluate(() => {
    const frames = window.meleeFrames;
    const deltas = frames.slice(1).map((frame, index) => frame.time - frames[index].time).sort((a,b) => a-b);
    return { frames: frames.length, p95: deltas[Math.floor(deltas.length * .95)],
      maxCalls: Math.max(...frames.map(frame => frame.calls)), maxTriangles: Math.max(...frames.map(frame => frame.triangles)) };
  });
  assert.ok(result.frames > 20);
  await hud.getByRole('button', { name: '返回教程及训练' }).click();
  await tutorial.waitFor();
  await tutorial.locator('[data-exercise="team-five"]').click();
  await tutorial.locator('[data-duel-level="standard"]').click();
  await page.waitForFunction(() => window.rootScene.getObjectByName('联机飞机 practice-red-1') &&
    window.rootScene.getObjectByName('联机飞机 practice-blue-0'));
  const matchModels = await models(page, '联机飞机 practice-');
  assert.deepEqual([...arenaModels].sort(), matchModels.sort(), 'both modes share the actual mesh geometry and the same painted materials');
  assert.equal(await page.evaluate(() => window.arenaCombatHud === document.querySelector('#clubHud')), true);
  await page.keyboard.press('k');
  await page.waitForFunction(() => window.rootScene.getObjectByName('飞行俱乐部联机实体')?.children.some(node => node.visible && node.name === '飞行导弹'));
  assert.deepEqual(await missile(page, '飞行俱乐部联机实体'), arenaMissile, 'the fired missile shares the exact hull and plume with practice');
  assert.deepEqual(errors, []);

  const touch = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  await touch.addInitScript(observeFlight);
  await touch.goto(`http://127.0.0.1:${port}/?play=tutorial`, { waitUntil: 'domcontentloaded' });
  for (let i = 0; i < 10; i++) await touch.locator('#tutorialTrainingTrigger').tap();
  await touch.locator('#meleeEnter').tap();
  await touch.waitForFunction(() => Boolean(window.meleeCamera));
  const touchStart = await cameraPosition(touch);
  const cdp = await touch.context().newCDPSession(touch);
  const hold = async (locator, until, argument, offset = 0) => {
    const box = await locator.boundingBox();
    assert.ok(box?.height >= 44);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart',
      touchPoints: [{ x: box.x + box.width / 2 + offset, y: box.y + box.height / 2 }] });
    try { await touch.waitForFunction(until, argument); }
    finally { await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); }
  };
  await hold(touch.locator('#joystick'), ([x, , z]) => Math.hypot(window.meleeCamera.position[0] - x,
    window.meleeCamera.position[2] - z) > 14, touchStart, 20);
  const [, touchY] = await cameraPosition(touch);
  await hold(touch.getByRole('button', { name: '按住上升镜头' }), y => window.meleeCamera.position[1] > y + 10, touchY);
  await hold(touch.getByRole('button', { name: '按住下降镜头' }), y => window.meleeCamera.position[1] < y + 3, touchY);
  await cdp.detach();
  await touch.screenshot({ path: resolve(output, '百机大战-触屏观战.png') });
  await touch.locator('#meleeJoin').tap();
  await touch.locator('#clubHud[data-mode="team"]').waitFor();
  const controls = touch.locator('#clubCombatControls');
  const lock = controls.locator('[data-hud="lock"]');
  await lock.tap();
  assert.equal(await lock.getAttribute('aria-pressed'), 'true');
  await controls.locator('[data-hud="nextTarget"]').tap();
  await controls.locator('[data-hud="flare"]').tap();
  await controls.locator('#missileFire').tap();
  await touch.locator('#clubMissileCount').filter({ hasText: '1/2' }).waitFor();
  await touch.locator('#clubFlareCount').filter({ hasText: '2/3' }).waitFor();
  await touch.screenshot({ path: resolve(output, '百机大战-触屏.png') });
  await touch.locator('#toolsMenu summary').tap();
  await touch.locator('#clubLobby').tap();
  await touch.locator('#clubPanel:modal').getByRole('button', { name: '返回观战' }).tap();
  assert.equal(await lock.isVisible(), false);
  await touch.setViewportSize({ width: 390, height: 844 });
  const areas = await Promise.all([touch.locator('#meleeHud').boundingBox(), touch.locator('#joystick').boundingBox(),
    touch.locator('#meleeAltitudeControls').boundingBox()]);
  assert.ok(areas.every(box => box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844));
  assert.ok(areas.slice(1).every(box => box.y >= areas[0].y + areas[0].height));
  await touch.screenshot({ path: resolve(output, '百机大战-竖屏观战.png') });
  await touch.locator('#meleeBack').tap();
  await touch.locator('#tutorialDialog:modal').waitFor();
  console.log('PASS shared combat HUD, 101-pilot roster, map and match menu, interpolated flight, 5v5 assets, creative camera, and touch', { travel, ...result });
} finally {
  allowHome();
  allowFlight();
  await browser.close();
  await server.close();
}
