import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { CatmullRomCurve3, Vector3 } from 'three';
import { launchBrowser } from './browser.mjs';
import { courses } from '../src/state/challenge.js';

// Advance the production 60 Hz simulation with a controllable display clock.
// Only rendering is bypassed. The pilot reads the pose and drives the normal
// WASD or touch controls without changing the pose or simulation state.
function installClock() {
  let pending = [], now = 0;
  window.requestAnimationFrame = (frame) => pending.push(frame);
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isWebGLRenderer) detail.render = () => {};
  });
  window.advance = (ms = 0) => {
    now += ms;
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

async function prepareReplay({ region, pathData }) {
  const { rig } = await import('/src/models/aircraft.js');
  const { challenge, courses } = await import('/src/state/challenge.js');
  const { flightState } = await import('/src/state/session.js');
  const { groundAt } = await import('/src/world/collision.js');
  const { scene } = await import('/src/core/renderer.js');
  const { angle, clamp, V } = await import('/src/core/math.js');
  const hud = document.getElementById('challengeRead');
  const course = courses[region];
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
  let minClearance = Infinity, maxBank = 0, maxPitch = 0;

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
    return { rollError, pitchError };
  }
  function tick() {
    window.advance(100);
    const { x, y, z } = rig.position;
    minClearance = Math.min(minClearance, y - groundAt(x, z));
  }
  const result = () => ({
    name: course.name, status: hud.dataset.state, passed: Number(hud.dataset.passed),
    flightMode: flightState.mode, time: Number(challenge.elapsed.toFixed(2)),
    visualAlignment, minClearance: Number(minClearance.toFixed(2)),
    minRingClearance: Number(minRingClearance.toFixed(2)),
    maxBank: Math.round(maxBank * 180 / Math.PI), maxPitch: Math.round(maxPitch * 180 / Math.PI),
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
  for (let step = 0; step < 300; step++) {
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
  await page.locator('#challengeChoices button').nth(region).click();
  assert.equal(await page.locator('#phase').textContent(), '穿环挑战', 'the flight controls reflect the active course');
  await page.evaluate(prepareReplay, { region, pathData: coursePath(courses[region]) });
}

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
try {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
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
