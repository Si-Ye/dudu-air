import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { CatmullRomCurve3, Vector3 } from 'three';
import { launchBrowser } from './browser.mjs';
import { courses, lighthouseCourses } from '../src/state/challenge.js';

// Advance the production 60 Hz simulation with a controllable display clock.
// Most frames skip GPU work. The pilot reads the pose and drives the normal
// WASD or touch controls without changing the pose or simulation state.
function installClock() {
  let pending = [], now = 0, paint = false;
  window.requestAnimationFrame = (frame) => pending.push(frame);
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isWebGLRenderer) {
      const render = detail.render.bind(detail);
      detail.render = (...args) => { if (paint) render(...args); };
    }
  });
  window.advance = (ms = 0, show = false) => {
    now += ms;
    paint = show;
    const frames = pending;
    pending = [];
    frames.forEach((frame) => frame(now));
  };
}

function coursePath({ start, gates }) {
  const positions = [start, ...gates].map(({ center }) => new Vector3(...center));
  const { normal } = gates.at(-1);
  positions.push(positions.at(-1).clone().addScaledVector(new Vector3(...normal), 24));
  const curve = new CatmullRomCurve3(positions);
  return curve.getSpacedPoints(Math.ceil(curve.getLength())).map((point) => point.toArray());
}

async function prepareReplay({ region, level, pathData }) {
  const { rig } = await import('/src/models/aircraft.js');
  const { challenge, courses, lighthouseCourses } = await import('/src/state/challenge.js');
  const { flightState } = await import('/src/state/session.js');
  const { groundAt } = await import('/src/world/collision.js');
  const { scene } = await import('/src/core/renderer.js');
  const { angle, clamp, V } = await import('/src/core/math.js');
  const hud = document.getElementById('challengeRead');
  const course = level ? lighthouseCourses.find(item => item.level === level) : courses[region];
  if (course.gates !== challenge.gates) throw new Error('The menu did not launch the selected authored course.');

  const gates = scene.getObjectByName('穿环航线').children;
  let visualAlignment = 1, minRingClearance = Infinity;
  gates.forEach((ring, i) => {
    const gate = course.gates[i];
    visualAlignment = Math.min(visualAlignment,
      V(0, 0, 1).applyQuaternion(ring.quaternion).dot(V(...gate.normal)));
    for (const radius of [0, gate.radius * 0.5, gate.radius]) {
      for (let sector = 0; sector < 16; sector++) {
        const bearing = sector * Math.PI / 8;
        const { x, y, z } = V(radius * Math.cos(bearing), radius * Math.sin(bearing), 0)
          .applyQuaternion(ring.quaternion).add(ring.position);
        minRingClearance = Math.min(minRingClearance, y - groundAt(x, z));
      }
    }
  });
  const path = pathData.map((point) => V(...point));
  const aim = V(), front = V(), up = V(), right = V();
  let nearest = 0;
  let minClearance = Infinity, maxBank = 0, maxPitch = 0, summedBank = 0, samples = 0;

  window.advance();
  function input() {
    if (challenge.status !== 'active') return null;
    // Look a little way along the curve, like preparing the next turn before the gate.
    while (
      nearest < path.length - 1 &&
      path[nearest + 1].distanceToSquared(rig.position) < path[nearest].distanceToSquared(rig.position)
    ) nearest++;
    aim.subVectors(path[Math.min(nearest + 15, path.length - 1)], rig.position);
    front.set(1, 0, 0).applyQuaternion(rig.quaternion);
    up.set(0, 1, 0).applyQuaternion(rig.quaternion);
    right.set(0, 0, 1).applyQuaternion(rig.quaternion);
    const headingError = angle(Math.atan2(aim.z, aim.x) - Math.atan2(front.z, front.x));
    const pitch = Math.asin(front.y), bank = Math.atan2(-right.y, up.y);
    const targetBank = clamp(headingError * 3.4, -0.98, 0.98);
    const targetPitch = Math.atan2(aim.y, Math.hypot(aim.x, aim.z));
    const rollError = targetBank - bank - 0.16 * flightState.rollRate;
    const pitchError = targetPitch - pitch - 0.16 * flightState.pitchRate;
    maxBank = Math.max(maxBank, Math.abs(bank));
    maxPitch = Math.max(maxPitch, Math.abs(pitch));
    summedBank += Math.abs(bank);
    samples++;
    return { rollError, pitchError };
  }
  function tick() {
    window.advance(100);
    const { x, y, z } = rig.position;
    minClearance = Math.min(minClearance, y - groundAt(x, z));
  }
  const result = () => ({
    name: course.name, level: course.level, status: hud.dataset.state, passed: Number(hud.dataset.passed),
    flightMode: flightState.mode, time: Number(challenge.elapsed.toFixed(2)),
    visualAlignment, minClearance: Number(minClearance.toFixed(2)),
    minRingClearance: Number(minRingClearance.toFixed(2)),
    maxBank: Math.round(maxBank * 180 / Math.PI), maxPitch: Math.round(maxPitch * 180 / Math.PI),
    meanBank: Math.round((summedBank / samples) * 180 / Math.PI),
    position: rig.position.toArray().map((v) => Math.round(v)),
  });
  window.courseReplay = { input, tick, result };
}

function flyWithKeys() {
  const { input, tick, result } = window.courseReplay;
  let held = [];
  function updateInputs(wanted) {
    for (const code of held)
      if (!wanted.includes(code)) window.dispatchEvent(new KeyboardEvent('keyup', { code }));
    for (const code of wanted)
      if (!held.includes(code)) window.dispatchEvent(new KeyboardEvent('keydown', { code }));
    held = wanted;
  }
  for (let step = 0; step < 420; step++) {
    const response = input();
    if (!response) break;
    const { rollError, pitchError } = response;
    const controls = [];
    if (Math.abs(rollError) > 0.05) controls.push(rollError > 0 ? 'KeyD' : 'KeyA');
    if (Math.abs(pitchError) > 0.018) controls.push(pitchError > 0 ? 'KeyS' : 'KeyW');
    updateInputs(controls);
    tick();
  }
  updateInputs([]);
  return result();
}

async function flyWithTouch(page) {
  const stick = page.locator('#joystick');
  const { x, y, width, height } = await stick.boundingBox();
  const center = { x: x + width / 2, y: y + height / 2, id: 1 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [center] });
  try {
    assert.ok(await stick.evaluate((element) => element.classList.contains('engaged')), 'touch captures the normal joystick');
    for (let step = 0; step < 300; step++) {
      const response = await page.evaluate(() => window.courseReplay.input());
      if (!response) break;
      const { rollError, pitchError } = response;
      const roll = rollError * 7, pitch = pitchError * 10;
      const length = Math.hypot(roll, pitch);
      const travel = (width * 0.34 * (0.1 + 0.9 * Math.min(length, 1))) / Math.max(length, 0.001);
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ ...center, x: center.x + roll * travel, y: center.y + pitch * travel }],
      });
      await page.evaluate(() => window.courseReplay.tick());
    }
  } finally {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  }
  return page.evaluate(() => window.courseReplay.result());
}

function checkResult(result, input) {
  console.log({ input, ...result });
  assert.equal(result.status, 'complete', `${input} flight on ${result.name}`);
  assert.equal(result.passed, 6, 'all six gates count in order');
  assert.equal(result.flightMode, 'manual', 'no stunts, crashes or repositioning during a run');
  assert.ok(result.visualAlignment > 0.999, 'the rendered gate points in the scoring direction');
  assert.ok(result.minClearance >= 12, 'the tested flight clears terrain by at least twelve scene units');
  assert.ok(result.minRingClearance >= 8, 'the scoring opening clears terrain by at least eight scene units');
}

async function openCourse(page, region) {
  await page.locator('#regionShortcut').click();
  await page.locator('#navChallenge').click();
  await page.locator(`#challengeChoices button[data-region="${region}"]`).click();
  assert.equal(await page.locator('#phase').textContent(), '穿环挑战', 'the flight controls reflect the active course');
  await page.evaluate(prepareReplay, { region, pathData: coursePath(courses[region]) });
}

async function openLevel(page, course) {
  await page.locator('#regionShortcut').click();
  await page.locator('#navChallenge').click();
  await page.locator(`#lighthouseOptions button[data-level="${course.level}"]`).click();
  await page.evaluate(prepareReplay, { level: course.level, pathData: coursePath(course) });
}

async function storedRace(page, level, kind = 'timed') {
  const { rulesVersion } = lighthouseCourses.find(course => course.level === level);
  return page.evaluate(({ level, kind, rulesVersion }) =>
    JSON.parse(localStorage.getItem(`dudu-air-race:lighthouse:${rulesVersion}:${level}:${kind}`)), { level, kind, rulesVersion });
}

async function flyMeadowApproach() {
  // Set the initial approach pose only. Each subsequent movement uses the normal flight runtime.
  const { OBSERVATORY_MEADOW: meadow } = await import('/src/club/shared/observatory.js');
  const { AIRPORT } = await import('/src/club/shared/airport.js');
  const { windComponents } = await import('/src/club/shared/world.js');
  const { rig } = await import('/src/models/aircraft.js');
  const { flightState } = await import('/src/state/session.js');
  const { padInput } = await import('/src/state/gamepad.js');
  const { resetTime } = await import('/src/simulation/timestep.js');
  const { placeMap } = await import('/src/world/harbors.js');
  const { clamp } = await import('/src/core/math.js');
  const glide = -.03, heading = -meadow.angle, dx = Math.cos(meadow.angle), dz = Math.sin(meadow.angle);
  const deck = meadow.height + AIRPORT.clearance;
  rig.position.set(meadow.x - 125 * dx, deck - 82 * glide, meadow.z - 125 * dz);
  rig.rotation.set(0, heading, glide, 'YZX');
  Object.assign(flightState, { mode: 'manual', playing: true, clock: 0, heading, pitch: glide, bank: 0,
    rollRate: 0, pitchRate: 0, airspeed: 287 / 28.8, mult: 1, grounded: false, gear: 0, gearDown: false });
  placeMap(rig.position, 0);
  resetTime();
  window.advance();
  let extendedBeforeTouchdown = false, landedAt;
  for (let frame = 0; frame < 1650 && flightState.mode === 'manual'; frame++) {
    const { x, y, z } = rig.position;
    const height = y - deck, crossTrack = -(x - meadow.x) * dz + (z - meadow.z) * dx;
    const wind = windComponents(x, y, z, flightState.clock);
    const lateral = wind.z * dx - wind.x * dz;
    const correction = clamp((crossTrack * .34 + lateral * clamp(height / .95, 0, 1)) / flightState.airspeed, -.11, .11);
    const desiredBank = clamp((flightState.heading - heading - correction) * 3, -.22, .22);
    padInput.x = flightState.grounded ? 0 : clamp((desiredBank - flightState.bank) * 5 - flightState.rollRate * .5, -1, 1);
    const pitch = ((height < .25 ? -.013 : glide) - flightState.pitch) * 15 - flightState.pitchRate * .6;
    padInput.y = clamp(-pitch, -1, 1);
    window.advance(1000 / 60);
    if (!flightState.grounded && flightState.gear >= .96) extendedBeforeTouchdown = true;
    if (flightState.grounded) {
      landedAt ??= [rig.position.x, rig.position.z];
      if (flightState.actualSpeed === 0) break;
    }
  }
  padInput.x = padInput.y = 0;
  window.advance(1000 / 60, true);
  return { extendedBeforeTouchdown, landedAt, speed: flightState.actualSpeed, mode: flightState.mode };
}

const server = await createServer({ server: { host: '127.0.0.1', port: Number(process.env.DUDU_TEST_PORT) || 0, hmr: false } });
await server.listen();
try {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(installClock);
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('#clubHome [data-route=solo]').click();
    assert.equal(await page.locator('#challengeRead').isVisible(), false, 'free flight opens by default');
    for (let region = 0; region < courses.length; region++) {
      await openCourse(page, region);
      checkResult(await page.evaluate(flyWithKeys), 'WASD');
      assert.equal(await page.locator('#phase').textContent(), '自由飞行', 'finish updates the flight controls immediately');
      if (region === 0) await page.locator('#challengeRestart').click();
      await page.locator('#challengeExit').click();
      assert.equal(await page.locator('#challengeRead').isVisible(), false, 'exit returns to free flight');
      assert.equal(await page.locator('#phase').textContent(), '自由飞行', 'exit updates the flight controls immediately');
    }
    console.log('PASS all five courses through the normal WASD controls, scoring and terrain collision');
    const timed = [];
    for (const course of lighthouseCourses) {
      await openLevel(page, course);
      const result = await page.evaluate(flyWithKeys);
      timed.push(result);
      checkResult(result, 'WASD timed');
      const record = await storedRace(page, course.level);
      assert.equal(record.splits.length, 6);
      assert.equal(record.trace.at(-1)[0], record.time);
      assert.equal(await page.locator('#raceSplitList li').count(), 6);
      await page.locator('#challengeExit').click();
    }
    assert.ok(timed[1].maxBank > timed[0].maxBank + 8, 'club calls for more bank than novice');
    assert.ok(timed[2].maxBank > timed[0].maxBank + 8 && timed[2].maxPitch > timed[0].maxPitch + 8,
      'ace adds control demand in both axes compared to novice');
    assert.ok(timed[2].meanBank > timed[1].meanBank + 4 && timed[2].maxPitch > timed[1].maxPitch + 3,
      'ace combines longer banked sections with larger pitch changes than club');
    const previousRecord = await storedRace(page, 'novice');
    await page.evaluate(record => localStorage.setItem('dudu-air-race:lighthouse:1:novice:timed', JSON.stringify(record)), previousRecord);
    await page.reload();
    await page.locator('#clubHome [data-route=solo]').click();
    const novice = lighthouseCourses[0];
    await page.locator('#regionShortcut').click();
    await page.locator('#navChallenge').click();
    assert.match(await page.locator('#lighthouseOptions [data-level="novice"]').textContent(), /旧规则最佳/);
    await page.locator('#navDialog form button').click();
    await openLevel(page, novice);
    assert.match(await page.locator('#raceProgress').textContent(), /最佳/);
    assert.ok(await page.evaluate(async () => {
      const { scene } = await import('/src/core/renderer.js');
      return scene.getObjectByName('个人最佳残影').visible;
    }), 'stored ghost is drawn after a fresh page load');
    await page.keyboard.down('KeyD');
    for (let i = 0; i < 10; i++) await page.evaluate(() => window.advance(100));
    await page.keyboard.up('KeyD');
    await page.evaluate(() => window.advance(100, true));
    await mkdir(resolve('test-results/v15'), { recursive: true });
    await page.screenshot({ path: resolve('test-results/v15/竞速-刷新后残影.png') });
    await page.keyboard.press('KeyR');
    await page.evaluate(() => window.advance(0));
    const initial = await storedRace(page, novice.level);
    await page.keyboard.down('KeyS');
    for (let i = 0; i < 8; i++) await page.evaluate(() => window.advance(100));
    await page.keyboard.up('KeyS');
    for (let i = 0; i < 34; i++) await page.evaluate(() => window.advance(100));
    assert.equal(await page.locator('#challengeRead').getAttribute('data-passed'), '0');
    assert.match(await page.locator('#challengeGuide').textContent(), /漏环/);
    assert.deepEqual(await storedRace(page, novice.level), initial, 'missing a gate does not write a timed result');
    await page.keyboard.press('KeyR');
    await page.evaluate(prepareReplay, { level: novice.level, pathData: coursePath(novice) });
    await page.evaluate(() => {
      for (let i = 0; i < 50 && +document.getElementById('challengeRead').dataset.passed < 1; i++)
        window.courseReplay.tick();
    });
    await page.locator('#challengeCheckpoint').click();
    assert.match(await page.locator('#raceProgress').textContent(), /检查点练习/);
    await page.evaluate(prepareReplay, { level: novice.level, pathData: coursePath(novice) });
    checkResult(await page.evaluate(flyWithKeys), 'WASD checkpoint');
    assert.ok(await storedRace(page, novice.level, 'practice'));
    assert.deepEqual(await storedRace(page, novice.level), initial, 'checkpoint practice never changes the official best');
    assert.deepEqual(errors, []);
    console.log('PASS three timed difficulties, separate checkpoint record, missed gate, splits, retry and ghost after reload');
    await page.locator('#challengeExit').click();
    await page.keyboard.down('b');
    const meadow = await page.evaluate(flyMeadowApproach);
    await page.keyboard.up('b');
    assert.ok(meadow.extendedBeforeTouchdown && meadow.landedAt, JSON.stringify(meadow));
    assert.equal(meadow.speed, 0);
    assert.equal(meadow.mode, 'manual');
    await page.screenshot({ path: resolve('test-results/v15/星岬草地-刹停.png') });
    console.log('PASS free flight deploys the gear, touches down on the meadow and brakes on the shared terrain', meadow);
    if (process.argv.includes('--touch')) {
      const mobile = await browser.newPage({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
      await mobile.addInitScript(installClock);
      await mobile.goto(server.resolvedUrls.local[0]);
      await mobile.locator('#clubHome [data-route=solo]').tap();
      await openCourse(mobile, 3);
      checkResult(await flyWithTouch(mobile), 'touch joystick');
      console.log('PASS rock arch course through the normal phone joystick');
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
