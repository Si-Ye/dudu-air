import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v15');
await mkdir(output, { recursive: true });
const server = createClubServer({ staticDir: resolve('dist/pages-v15') });
const { port } = await server.listen(0);
const origin = `http://127.0.0.1:${port}/`;
const errors = [];

function installClock() {
  let callbacks = [], now = 0, paint = false;
  window.requestAnimationFrame = callback => callbacks.push(callback);
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isScene && !window.flightScene) window.flightScene = detail;
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (...args) => { if (paint) render(...args); };
  });
  window.advanceV15 = (count, render) => {
    for (let i = 0; i < count; i++) {
      paint = render && i === count - 1;
      now += 100;
      const frame = callbacks;
      callbacks = [];
      frame.forEach(callback => callback(now));
    }
  };
  Object.defineProperty(navigator, 'getGamepads', { value: () => window.testPad ? [window.testPad] : [] });
}

let browser;
try {
  browser = await launchBrowser();
  async function pageFor(options) {
    const page = await browser.newPage(options);
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installClock);
    return page;
  }
  const advance = (page, count, paint = false) => page.evaluate(([n, frame]) => window.advanceV15(n, frame), [count, paint]);
  const state = page => page.locator('#lockDrillRead').evaluate(panel => ({
    phase: panel.dataset.phase,
    target: panel.dataset.target,
    status: panel.querySelector('#lockDrillStatus').textContent,
  }));
  const tutorialEntry = page => page.locator('#clubHome [data-route="tutorial"]');
  const tutorial = page => page.locator('#tutorialDialog:modal');
  const lesson = (page, exercise = 'cross') => tutorial(page).locator(`button[data-exercise="${exercise}"]`);
  const desktop = await pageFor({ viewport: { width: 1280, height: 800 } });
  await desktop.goto(origin);
  await desktop.locator('#clubHome:modal').waitFor();
  assert.deepEqual(await desktop.locator('#clubHome [data-route]').allTextContents().then(labels => labels.map(label => label.trim())),
    ['自由起飞', '多人联机', '机库与涂装', '群岛竞速', '教程&训练', '设置']);
  assert.equal(await tutorialEntry(desktop).locator('svg[aria-hidden="true"]').count(), 1);
  await tutorialEntry(desktop).click();
  await tutorial(desktop).waitFor();
  assert.equal(await desktop.locator('#clubHome:modal').isVisible(), true);
  assert.equal(await tutorial(desktop).locator('button[data-exercise] svg[aria-hidden="true"]').count(), 6);
  assert.equal(await lesson(desktop).evaluate(button => document.activeElement === button), true);
  await advance(desktop, 2, true);
  await desktop.screenshot({ path: resolve(output, '教程-桌面.png') });
  await desktop.keyboard.press('Escape');
  await tutorial(desktop).waitFor({ state: 'hidden' });
  assert.ok(await tutorialEntry(desktop).evaluate(button => document.activeElement === button));
  await tutorialEntry(desktop).click();
  await desktop.keyboard.press('Enter');
  await desktop.locator('#lockDrillRead').waitFor();
  assert.equal(await desktop.locator('dialog[open]').count(), 0);
  await advance(desktop, 2);
  assert.equal((await state(desktop)).phase, 'candidate');
  assert.equal(await desktop.locator('#aimMarker').isVisible(), false, 'the scenery picker does not run in the aircraft drill');
  await desktop.keyboard.down('KeyL');
  await advance(desktop, 6);
  assert.deepEqual(await state(desktop), { phase: 'acquiring', target: '01', status: '01 捕获' });
  await advance(desktop, 18, true);
  assert.deepEqual(await state(desktop), { phase: 'locked', target: '01', status: '01 锁定完成' });
  assert.equal(await desktop.locator('#airLockMarker').getAttribute('data-phase'), 'locked');
  const trainingHud = await desktop.locator('#lockDrillRead').boundingBox();
  assert.ok(trainingHud.x < 60 && trainingHud.y + trainingHud.height > 680, 'the training dock leaves the forward sightline clear');
  await desktop.screenshot({ path: resolve(output, '训练-桌面.png') });
  await desktop.keyboard.press('KeyT');
  await advance(desktop, 1);
  assert.deepEqual(await state(desktop), { phase: 'acquiring', target: '02', status: '02 捕获' });
  await advance(desktop, 10);
  assert.equal((await state(desktop)).phase, 'locked');
  await desktop.locator('#lockDrillRespawn').click();
  await advance(desktop, 1);
  assert.match((await state(desktop)).status, /02 复飞/);
  assert.notEqual((await state(desktop)).target, '02');
  assert.notEqual((await state(desktop)).phase, 'locked');
  await desktop.keyboard.up('KeyL');

  await desktop.locator('#clubEntry').click();
  await tutorialEntry(desktop).click();
  await lesson(desktop, 'cover').click();
  assert.equal(await desktop.locator('#lockDrillTitle').textContent(), '灯塔遮挡训练');
  assert.equal(await desktop.locator('#lockDrillCover').getAttribute('aria-pressed'), 'true');
  await advance(desktop, 2);
  await desktop.keyboard.down('KeyL');
  await advance(desktop, 11);
  assert.equal((await state(desktop)).target, '01');
  assert.equal((await state(desktop)).phase, 'locked');
  await advance(desktop, 14, true);
  assert.match((await state(desktop)).status, /01 遮挡/);
  assert.notEqual(await desktop.locator('#airLockMarker').getAttribute('data-target'), '01');
  assert.equal(await desktop.locator('#lockDrillNames span').first().isVisible(), false);
  await desktop.keyboard.up('KeyL');

  await desktop.goto(origin + '?play=training');
  await tutorial(desktop).waitFor();
  await desktop.evaluate(() => {
    window.testPad = { index: 0, id: 'V15 test pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
  });
  await advance(desktop, 2);
  const pad = (i, pressed) => desktop.evaluate(([index, on]) => {
    window.testPad.buttons[index] = { pressed: on, value: Number(on) };
  }, [i, pressed]);
  await pad(0, true);
  await advance(desktop, 1);
  await desktop.locator('#lockDrillRead').waitFor();
  await pad(0, false);
  await pad(11, true);
  await advance(desktop, 11);
  assert.equal((await state(desktop)).phase, 'locked');
  await pad(11, false);
  await pad(10, true);
  await advance(desktop, 1);
  assert.equal((await state(desktop)).target, '02');
  assert.equal((await state(desktop)).phase, 'acquiring');
  assert.match(await desktop.locator('#lockDrillGuide').textContent(), /左杆按下/);
  console.log('PASS V15 home, keyboard acquisition, crossing hold, explicit switch, target respawn, lighthouse cover and simulated gamepad');

  await desktop.goto(origin);
  await desktop.locator('#clubHome [data-route="settings"]').click();
  const settings = desktop.locator('#clubSettings');
  await settings.getByRole('tab', { name: '操控', exact: true }).click();
  await settings.locator('[data-binding="KeyT"]').click();
  await desktop.keyboard.press('KeyU');
  await settings.getByRole('button', { name: '保存', exact: true }).click();
  await settings.locator('.settingsBack').click();
  await tutorialEntry(desktop).click();
  await lesson(desktop).click();
  await advance(desktop, 2);
  await desktop.keyboard.down('KeyL');
  await advance(desktop, 11);
  await desktop.keyboard.press('KeyT');
  await advance(desktop, 1);
  assert.equal((await state(desktop)).target, '01');
  await desktop.keyboard.press('KeyU');
  await advance(desktop, 1);
  assert.equal((await state(desktop)).target, '02');
  assert.match(await desktop.locator('#lockDrillGuide').textContent(), /U 下一目标/);
  await desktop.keyboard.up('KeyL');

  const phone = await pageFor({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  await phone.goto(origin + '?play=tutorial');
  await tutorial(phone).waitFor();
  await phone.setViewportSize({ width: 320, height: 568 });
  const bounds = await tutorial(phone).boundingBox();
  assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 320 && bounds.y + bounds.height <= 568);
  await advance(phone, 2, true);
  await phone.screenshot({ path: resolve(output, '教程-小屏.png') });
  await phone.setViewportSize({ width: 844, height: 390 });
  await lesson(phone).tap();
  await advance(phone, 2);
  const lockButton = phone.locator('#clubCombatControls [data-hud="lock"]');
  const nextButton = phone.locator('#clubCombatControls [data-hud="nextTarget"]');
  for (const viewport of [{ width: 844, height: 390 }, { width: 568, height: 320 }, { width: 390, height: 844 }, { width: 320, height: 568 }]) {
    await phone.setViewportSize(viewport);
    const dockActions = await phone.locator('#lockDrillRead button').all();
    for (const button of [lockButton, nextButton, ...dockActions]) {
      assert.ok(await button.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return rect.width >= 44 && rect.height >= 44 &&
          document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === node;
      }), `${viewport.width}×${viewport.height} action remains tappable`);
    }
  }
  await advance(phone, 2, true);
  await phone.screenshot({ path: resolve(output, '训练-小屏.png') });
  await phone.setViewportSize({ width: 844, height: 390 });
  await lockButton.tap();
  await advance(phone, 11, true);
  assert.equal((await state(phone)).phase, 'locked');
  assert.equal(await phone.locator('#airLockMarker').isVisible(), true, 'the confirmed lock is in the mobile play area');
  await phone.screenshot({ path: resolve(output, '训练-触屏.png') });
  await nextButton.tap();
  await advance(phone, 1);
  assert.equal((await state(phone)).target, '02');
  assert.equal((await state(phone)).phase, 'acquiring');
  const originalX = (await nextButton.boundingBox()).x;
  await phone.locator('#clubEntry').tap();
  await phone.locator('#clubHome [data-route="settings"]').tap();
  const phoneSettings = phone.locator('#clubSettings');
  await phoneSettings.getByRole('tab', { name: '触控布局', exact: true }).tap();
  await phone.locator('#openTouchEditor').tap();
  const layout = phone.locator('#touchEditor');
  await layout.locator('.layoutInspector select').selectOption('nextTarget');
  await layout.getByRole('button', { name: '向右微调' }).tap();
  await layout.locator('[data-edit="save"]').tap();
  await phoneSettings.locator('.settingsBack').tap();
  await tutorialEntry(phone).tap();
  await lesson(phone).tap();
  await advance(phone, 2);
  assert.ok((await nextButton.boundingBox()).x > originalX + 1, 'the editable touch action moves in flight');
  console.log('PASS remapped next-target key, editable touch placement, reduced motion and simulated touch in four viewports');

  await desktop.bringToFront();
  await desktop.goto(origin);
  await desktop.locator('#clubHome [data-route="course"]').click();
  await desktop.locator('#navDialog:modal').waitFor();
  assert.equal(await desktop.locator('#challengeChoices').getByText('双目标锁定训练').count(), 0);
  await desktop.goto(origin + '?play=race');
  await desktop.locator('#navDialog:modal').waitFor();
  await advance(desktop, 2, true);
  await desktop.screenshot({ path: resolve(output, '竞速-难度菜单.png') });
  await desktop.locator('#lighthouseOptions button[data-level="ace"]').click();
  await advance(desktop, 4, true);
  assert.match(await desktop.locator('#challengeTitle').textContent(), /灯塔左转 王牌/);
  const raceHud = await desktop.locator('#challengeRead').boundingBox();
  assert.ok(raceHud.x > 960 && raceHud.width < 285, 'the compact race readout sits on the right of the approach');
  await desktop.screenshot({ path: resolve(output, '竞速-王牌起飞.png') });
  await desktop.goto(origin + '?play=race');
  await desktop.locator('#lighthouseOptions button[data-level="novice"]').click();
  await advance(desktop, 34, true);
  assert.ok(Number(await desktop.locator('#challengeRead').getAttribute('data-passed')) >= 1);
  const timerPanel = await desktop.locator('#challengeRead').boundingBox();
  await desktop.locator('#raceSplits summary').click();
  const desktopSplits = await desktop.locator('.raceSplitPanel').boundingBox();
  assert.deepEqual(await desktop.locator('#challengeRead').boundingBox(), timerPanel, 'opening splits does not move the active readout');
  assert.ok(desktopSplits.width > timerPanel.width - 4 && desktopSplits.y > timerPanel.y + timerPanel.height);
  assert.match(await desktop.locator('#raceSplitList li').first().textContent(), /第 1 环\d+\.\d{2} 秒/);
  await desktop.screenshot({ path: resolve(output, '竞速-分段.png') });

  await phone.bringToFront();
  await phone.setViewportSize({ width: 568, height: 320 });
  await phone.goto(origin + '?play=race');
  await phone.locator('#lighthouseOptions button[data-level="novice"]').tap();
  await advance(phone, 34, true);
  await phone.locator('#raceSplits summary').tap();
  for (const viewport of [{ width: 568, height: 320 }, { width: 320, height: 568 }]) {
    await phone.setViewportSize(viewport);
    const splits = phone.locator('.raceSplitPanel');
    const splitsBounds = await splits.boundingBox();
    assert.ok(splitsBounds.x >= 0 && splitsBounds.x + splitsBounds.width <= viewport.width &&
      splitsBounds.y + splitsBounds.height <= viewport.height && splitsBounds.width >= 160, 'the split panel fits small screens');
    assert.ok(await splits.evaluate(panel => panel.scrollWidth <= panel.clientWidth), 'the split readout fits without sideways scrolling');
      const touchActions = '#challengeRead :is(summary, button), #boost, #runwayBrake, #joystick';
    for (const action of await phone.locator(`:is(${touchActions}):visible`).all()) {
      assert.ok(await action.evaluate(node => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return width >= 44 && height >= 44 && node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
      }), `${viewport.width}×${viewport.height} race action remains tappable`);
    }
    await advance(phone, 1, true);
    await phone.screenshot({ path: resolve(output, viewport.width === 568 ? '竞速-小屏分段.png' : '竞速-竖屏分段.png') });
  }
  console.log('PASS compact desktop race HUD and readable split panels with 44 px touch actions on short landscape and portrait');

  await desktop.bringToFront();
  await desktop.goto(origin);
  await desktop.locator('#clubHome [data-route="solo"]').click();
  await advance(desktop, 2);
  const flareTrails = () => desktop.evaluate(() => window.flightScene.getObjectByName('干扰弹光迹').geometry.drawRange.count);
  assert.equal(await flareTrails(), 0);
  await desktop.keyboard.press('KeyN');
  await advance(desktop, 1);
  const firstFlare = await flareTrails();
  assert.ok(firstFlare > 0);
  for (let i = 0; i < 3; i++) await desktop.keyboard.press('KeyN');
  await advance(desktop, 1, true);
  assert.ok(await flareTrails() > firstFlare * 2, 'repeated presses release fresh visual bursts in the same flight');
  assert.match(await desktop.locator('#soloFlare').getAttribute('aria-label'), /无限干扰弹/);
  assert.match(await desktop.locator('#notice').textContent(), /干扰弹已释放 · ∞/);
  await desktop.screenshot({ path: resolve(output, '自由起飞-无限干扰弹.png') });
  console.log('PASS repeated solo flare releases in the same flight');
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  await server.close();
}
