import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CatmullRomCurve3, Vector3 } from 'three';
import { AIRPORT, HANGAR_START } from '../src/club/shared/airport.js';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v15');
await mkdir(output, { recursive: true });

function installClock() {
  let pending = [], now = 0, paint = false, rig;
  window.requestAnimationFrame = frame => pending.push(frame);
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (scene, camera) => {
      rig ??= scene.getObjectByName('航展飞机');
      if (rig) window.runwayPose = [...rig.position.toArray(), rig.rotation.y, rig.rotation.x, rig.rotation.z];
      if (paint) {
        const view = window.inspectAirport;
        if (view) {
          const survey = camera.clone();
          survey.position.set(...view.eye);
          survey.lookAt(...view.center);
          render(scene, survey);
        } else render(scene, camera);
      }
    };
  });
  window.advanceRunway = (frames = 1, render = false) => {
    for (let i = 0; i < frames; i++) {
      paint = render && i === frames - 1;
      now += 100;
      const batch = pending;
      pending = [];
      batch.forEach(frame => frame(now));
    }
  };
}

function flyCircuit(path) {
  const panel = document.getElementById('runwayHud');
  const normalize = a => Math.atan2(Math.sin(a), Math.cos(a));
  let held = [], nearest = 0;
  const controls = desired => {
    for (const code of held) if (!desired.includes(code)) dispatchEvent(new KeyboardEvent('keyup', { code }));
    for (const code of desired) if (!held.includes(code)) dispatchEvent(new KeyboardEvent('keydown', { code }));
    held = desired;
  };
  const passages = [];
  for (let frame = 0; frame < 1100; frame++) {
    const phase = panel.dataset.phase;
    if (phase === 'complete' || phase === 'failed') break;
    const [x, y, z, heading, bank, pitch] = window.runwayPose;
    const desired = [];
    if (phase === 'taxi') desired.push('ShiftLeft', 'KeyS');
    else if (phase === 'climb' || phase === 'circuit') {
      const distance = point => (point[0] - x) ** 2 + (point[2] - z) ** 2;
      while (nearest + 1 < path.length && distance(path[nearest + 1]) <= distance(path[nearest])) nearest++;
      const [nx, ny, nz] = path[Math.min(nearest + 13, path.length - 1)];
      const error = normalize(Math.atan2(z - nz, nx - x) - heading);
      const roll = -error * 1.5 - bank * .87;
      if (Math.abs(roll) > .075) desired.push(roll > 0 ? 'KeyD' : 'KeyA');
      const pitchError = Math.atan2(ny - y, Math.hypot(nx - x, nz - z)) - pitch - (phase === 'climb' && y < 25.4 ? .11 : 0);
      if (Math.abs(pitchError) > .066) desired.push(pitchError > 0 ? 'KeyS' : 'KeyW');
    } else if (phase === 'rollout') desired.push('KeyB');
    controls(desired);
    window.advanceRunway();
    const text = document.getElementById('runwayPhase').textContent;
    if (text !== passages.at(-1)) passages.push(text);
  }
  controls([]);
  return { passages, phase: panel.dataset.phase, pose: window.runwayPose,
    note: document.getElementById('runwayGuide').textContent };
}

const points = [
  [-101, 5, 0], [-12, 20, 0], [79, 22, 0], [132, 22, 0], [157, 24, 13],
  [175, 26, 44], [176, 28, 82], [160, 30, 119], [132, 30, 135], [78, 30, 138],
  [-48, 29, 137], [-141, 27, 137], [-173, 26, 121], [-193, 25, 93],
  [-195, 24, 66], [-193, 20, 27], [-181, 15, 7], [-167, 14, 0], [-127, 11, 0],
].map(([x, y, z]) => new Vector3(AIRPORT.x + x, y, AIRPORT.z + z));
const curve = new CatmullRomCurve3(points);
const path = curve.getSpacedPoints(Math.ceil(curve.getLength())).map(point => point.toArray());
const server = createClubServer({ staticDir: resolve('dist/pages-v15') });
const { port } = await server.listen(0);
const url = `http://127.0.0.1:${port}/?play=tutorial`;
const errors = [];
let browser;
try {
  browser = await launchBrowser();
  const load = async (viewport, mobile = false) => {
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, reducedMotion: 'reduce' });
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installClock);
    await page.goto(url);
    return page;
  };
  const page = await load({ width: 1280, height: 800 });
  const select = async (page, kind, mobile = false) => {
    const click = (locator, options) => mobile ? locator.tap(options) : locator.click(options);
    await click(page.locator('#tutorialDialog [data-exercise=runway]'));
    const button = page.locator(`#tutorialDialog [data-runway-lesson=${kind}]`);
    await click(button);
    await page.locator(`body[data-runway="${kind}"]`).waitFor({ state: 'attached' });
    await page.evaluate(() => window.advanceRunway(3, true));
  };
  const advance = (page, frames, render = false) => page.evaluate(([frames, render]) => window.advanceRunway(frames, render), [frames, render]);
  const hud = page.locator('#runwayHud');
  const phase = () => hud.getAttribute('data-phase');
  const advancePhase = (page, from, limit) => page.evaluate(([phase, max]) => {
    const hud = document.getElementById('runwayHud');
    let frames = 0;
    while (frames < max && hud.dataset.phase === phase) {
      window.advanceRunway();
      frames++;
    }
    return { phase: hud.dataset.phase, frames };
  }, [from, limit]);
  await select(page, 'takeoff');
  assert.equal(await phase(), 'taxi');
  assert.equal(await page.locator('#runwaySpeed').textContent(), '0 km/h');
  assert.equal(await page.locator('#runwayGear').textContent(), '放下');
  await page.screenshot({ path: resolve(output, '机场-起飞滑跑.png') });
  await page.keyboard.press('f');
  await advance(page, 6, true);
  await page.screenshot({ path: resolve(output, '机场-跑道座舱.png') });
  await page.keyboard.press('f');
  await page.keyboard.down('Shift');
  await page.keyboard.down('s');
  const launch = await advancePhase(page, 'taxi', 90);
  await page.keyboard.up('s');
  assert.ok(launch.frames >= 80 && launch.frames <= 90, JSON.stringify(launch));
  assert.equal(await phase(), 'climb');
  await advance(page, 165, true);
  await page.keyboard.up('Shift');
  assert.equal(await phase(), 'complete');
  await page.keyboard.press('r');
  await advance(page, 3);
  assert.equal(await phase(), 'taxi');

  await page.locator('#runwayBack').click();
  await select(page, 'landing');
  await advance(page, 32, true);
  assert.equal(await phase(), 'approach');
  await page.screenshot({ path: resolve(output, '机场-最后进近.png') });
  // Inspect the whole site from a survey angle using the same airport meshes
  // and renderer. The real input flight resumes from its current flight pose.
  await page.evaluate(({ x, z }) => {
    window.inspectAirport = { eye: [x - 75, 205, z + 104], center: [x, 3.9, z + 8] };
    window.advanceRunway(1, true);
  }, AIRPORT);
  await page.screenshot({ path: resolve(output, '机场-俯视.png') });
  await page.evaluate(() => { window.inspectAirport = null; });
  await advancePhase(page, 'approach', 200);
  assert.equal(await phase(), 'rollout');
  await page.keyboard.down('b');
  await advancePhase(page, 'rollout', 170);
  await advance(page, 1, true);
  await page.keyboard.up('b');
  assert.equal(await phase(), 'complete');
  assert.equal(await page.locator('#runwaySpeed').textContent(), '0 km/h');
  await page.screenshot({ path: resolve(output, '机场-降落完成.png') });

  await page.locator('#runwayBack').click();
  await select(page, 'circuit');
  const circuit = await page.evaluate(flyCircuit, path);
  assert.equal(circuit.phase, 'complete', JSON.stringify(circuit));
  assert.ok(circuit.passages.some(text => /5\/5/.test(text)), JSON.stringify(circuit));
  await page.screenshot({ path: resolve(output, '机场-完整航线.png') });
  await page.locator('#runwayApproach').click();
  await advance(page, 2);
  assert.equal(await phase(), 'approach');
  assert.match(await page.locator('#runwayPhase').textContent(), /进近练习/);
  await page.locator('#runwayBack').click();
  assert.ok(await page.locator('#tutorialDialog [data-exercise=runway]').evaluate(el => el === document.activeElement));
  await select(page, 'free');
  assert.equal(await phase(), 'taxi');
  await page.evaluate(() => {
    window.runwayPad = { index: 0, id: 'V15 runway controller', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.runwayPad] });
  });
  await advance(page, 2);
  await page.evaluate(() => {
    window.runwayPad.buttons[6] = { pressed: true, value: 1 };
    window.runwayPad.axes[1] = .96;
  });
  const padLaunch = await advancePhase(page, 'taxi', 90);
  assert.ok(padLaunch.frames >= 80 && padLaunch.frames <= 90, JSON.stringify(padLaunch));
  assert.equal(await phase(), 'climb', 'left trigger and stick can rotate the aircraft in a sandbox flight');
  await page.evaluate(() => {
    window.runwayPad.buttons[6] = { pressed: false, value: 0 };
    window.runwayPad.axes[1] = 0;
  });
  await advancePhase(page, 'climb', 230);
  await advance(page, 1, true);
  assert.equal(await phase(), 'enroute');
  assert.equal(await page.locator('#runwayGear').textContent(), '收起');

  await page.goto(new URL('/', url).href);
  await page.locator('#clubHome [data-route=solo]').click();
  await page.locator('body.onWheels').waitFor({ state: 'attached' });
  await advance(page, 3, true);
  const parked = () => page.evaluate(() => window.runwayPose);
  const initial = await parked();
  assert.ok(Math.hypot(initial[0] - HANGAR_START.x, initial[2] - HANGAR_START.z) < .01);
  assert.equal(await page.locator('#spd').textContent(), '0');
  assert.equal(await page.locator('#flightGearStatus').textContent(), '起落架放下');
  await page.screenshot({ path: resolve(output, '机库-自由起飞座舱.png') });
  await page.keyboard.down('Shift');
  await advance(page, 140, true);
  assert.ok((await parked())[2] < AIRPORT.z + 43, 'the active aircraft can taxi through the open hangar door');
  const center = await parked();
  await page.keyboard.down('a');
  await advance(page, 7, true);
  await page.keyboard.up('a');
  assert.ok((await parked())[3] > center[3] + .12, 'A steers left on the apron');
  await page.keyboard.down('d');
  await advance(page, 14, true);
  await page.keyboard.up('d');
  assert.ok((await parked())[3] < center[3] - .12, 'D steers right on the apron');
  await page.keyboard.up('Shift');
  await page.keyboard.down('b');
  await advance(page, 24, true);
  await page.keyboard.up('b');
  assert.equal(await page.locator('#spd').textContent(), '0');
  await page.keyboard.press('r');
  await advance(page, 2, true);
  assert.deepEqual((await parked()).slice(0, 3), initial.slice(0, 3));
  await page.keyboard.down('Shift');
  await page.keyboard.down('d');
  const wallApproach = await page.evaluate(() => {
    for (let count = 0; count < 70 && window.runwayPose[3] > .19; count++) window.advanceRunway();
    return window.runwayPose[3];
  });
  assert.ok(wallApproach < .25);
  await page.keyboard.up('d');
  await advance(page, 140, true);
  await page.keyboard.up('Shift');
  assert.ok(await page.locator('body.crashed').count(), 'the hangar walls still collide');
  await page.keyboard.press('r');
  await advance(page, 3, true);
  assert.equal(await page.locator('body.crashed').count(), 0);
  assert.deepEqual((await parked()).slice(0, 3), initial.slice(0, 3), 'crash respawn returns to the same hangar spot');
  await page.close();

  const phone = await load({ width: 390, height: 844 }, true);
  await select(phone, 'landing', true);
  await advancePhase(phone, 'approach', 240);
  await advance(phone, 1, true);
  const phoneHud = phone.locator('#runwayHud');
  assert.equal(await phoneHud.getAttribute('data-phase'), 'rollout');
  const box = await phone.locator('#runwayBrake').boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44);
  assert.ok(await phone.locator('#runwayBrake').evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize) >= 11));
  const session = await phone.context().newCDPSession(phone);
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  await advancePhase(phone, 'rollout', 170);
  await advance(phone, 1, true);
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  assert.equal(await phoneHud.getAttribute('data-phase'), 'complete');
  await phone.screenshot({ path: resolve(output, '机场-竖屏刹停.png') });
  await phone.locator('#runwayBack').tap();
  await phone.setViewportSize({ width: 844, height: 390 });
  await select(phone, 'takeoff', true);
  assert.ok(await phone.locator('#runwayBack').evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }));
  await phone.screenshot({ path: resolve(output, '机场-横屏滑跑.png') });
  assert.deepEqual(errors, []);
  console.log(JSON.stringify({ launch, padLaunch, circuit, controls: ['keyboard', 'emulated touch', 'simulated standard gamepad'], errors }));
} finally {
  await browser?.close();
  await server.close();
}
