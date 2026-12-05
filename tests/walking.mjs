import assert from 'node:assert/strict';
import * as T from 'three';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';
import { ankleHeight, ball, heel, makeStandingLeg, poseLeg } from '../src/models/standing-legs.js';
import { WalkingGait, ankleFromFoot } from '../src/simulation/walking.js';

// Extend the pose far past ordinary walking to exercise both ends of the IK range.
const model = new T.Group(), pelvis = new T.Bone(), material = new T.MeshBasicMaterial();
model.add(pelvis);
const leg = makeStandingLeg(model, pelvis, 1, material, material);
const knee = new T.Vector3(), ankle = new T.Vector3(), hip = new T.Vector3();
for (const target of [[0.37, -2.5, -0.15], [0.37, 0.024, -0.025], [1.2, -0.7, 2], [0.37, 0.044, 2]]) {
  poseLeg(leg, new T.Vector3(...target), 0.15);
  leg.knee.getWorldPosition(knee);
  leg.ankle.getWorldPosition(ankle);
  leg.hip.getWorldPosition(hip);
  assert.ok(Math.abs(hip.distanceTo(knee) - 0.52) < 1e-6);
  assert.ok(Math.abs(knee.distanceTo(ankle) - 0.53) < 1e-6);
  assert.ok(hip.distanceTo(ankle) <= 1.029, 'requested ankle outside the reach clamps before locking the knee');
  const axis = ankle.clone().sub(hip).normalize(), bend = knee.clone().sub(hip);
  bend.addScaledVector(axis, -bend.dot(axis));
  assert.ok(bend.z > 0.03 && bend.length() > 0.1, 'knee points forward even when the goal is too far or too close');
}

const paw = leg.legSkin, vertex = new T.Vector3(), sole = new T.Quaternion();
model.position.y = 0.97;
for (const [pitch, toe] of [[-0.23, 0], [0, 0], [0.42, -0.17]]) {
  ankleFromFoot({ center: new T.Vector3(0.37, 0, 0), surface: new T.Quaternion(), pitch }, ankle, sole);
  poseLeg(leg, ankle.sub(model.position), sole, toe);
  model.updateMatrixWorld(true);
  let lowest = Infinity;
  for (let i = 0; i < paw.geometry.attributes.position.count; i++) {
    lowest = Math.min(lowest, paw.getVertexPosition(i, vertex).applyMatrix4(paw.matrixWorld).y);
  }
  assert.ok(Math.abs(lowest) < 0.003, 'the deformed paw itself contacts the heel, tread and toe floor without penetration');
}

for (const [pace, slope] of [[0.45, 0], [1.3, 0], [3, 0], [2.3, 0.34], [2.3, -0.34]]) {
  const height = (x, z) => 10 + (slope ? 0.16 * x + slope * z : 0);
  const gait = new WalkingGait(height), root = new T.Vector3(0, 10.93, 0);
  const support = new T.Vector3(), sole = new T.Quaternion();
  let landings = 0, lastSwing, lastSide, heelDown = false, toeDown = false, bothDown = 0;
  for (let frame = 0; frame < 300; frame++) {
    const input = frame < 239;
    const speed = input ? pace * Math.min(1, frame / 20) : pace * Math.exp(-(frame - 239) * 11 / 60);
    const y = root.y;
    root.z += speed / 60;
    gait.update(1 / 60, root, 0, height(root.x, root.z), input);
    assert.ok(Math.abs(root.y - y) < 0.06, 'pelvis height follows slopes without frame-to-frame snaps');
    const swinging = gait.feet.find(foot => foot.progress >= 0);
    assert.ok(gait.feet.some(foot => foot.progress < 0), 'walking maintains ground support');
    if (frame > 45 && frame < 215) {
      if (!swinging) bothDown++;
      if (swinging && swinging !== lastSwing) {
        assert.notEqual(swinging.side, lastSide, 'steady walking alternates legs');
        lastSide = swinging.side;
        landings++;
      }
    }
    lastSwing = swinging;
    for (const foot of gait.feet) {
      if (foot.progress >= 0) continue;
      ankleFromFoot(foot.pose, ankle, sole);
      support.set(0, -ankleHeight, foot.pose.pitch < 0 ? heel : ball).applyQuaternion(sole).add(ankle);
      assert.ok(Math.abs(support.y - height(support.x, support.z)) < 0.012, 'heel and ball pivots sit on the grade');
      heelDown ||= foot.pose.pitch < -0.065;
      toeDown ||= foot.pose.pitch > 0.09 && foot.pose.toe < -0.025;
    }
  }
  assert.ok(landings >= 2 && bothDown > 5 && heelDown && toeDown, `${pace} / ${slope}: alternating strides, double support, heel strike and forefoot push-off`);
  assert.ok(gait.feet.every(foot => foot.progress === -1 && Math.abs(foot.pose.pitch) < 0.015), 'stopping settles both feet flat');
  const held = gait.feet.map(foot => foot.pose.center.clone());
  for (let frame = 0; frame < 90; frame++) gait.update(1 / 60, root, 0, height(root.x, root.z), false);
  assert.ok(gait.feet.every((foot, i) => foot.pose.center.equals(held[i])), 'idle never shuffles in place');
}

for (const pace of [0, 2.3]) {
  const root = new T.Vector3(0, 6.95, 0), gait = new WalkingGait(() => 6);
  const lifted = new Set();
  for (let frame = 0; frame < 250; frame++) {
    const yaw = T.MathUtils.clamp((frame - 40) * 0.07, 0, Math.PI / 2);
    const speed = frame > 10 && frame < 180 ? pace : 0;
    root.x += Math.sin(yaw) * speed / 60;
    root.z += Math.cos(yaw) * speed / 60;
    gait.update(1 / 60, root, yaw, 6, speed > 0);
    if (frame > 42 && frame < 180) gait.feet.filter(f => f.progress >= 0).forEach(f => lifted.add(f.side));
    assert.ok(gait.feet.some(f => f.progress < 0), 'a planted paw stabilizes turning');
  }
  assert.equal(lifted.size, 2, 'sharp turn lifts both feet in succession');
  assert.ok(gait.feet.every(f => f.progress < 0 && Math.abs(f.yaw - Math.PI / 2) < 0.27));
}

const ledge = (x, z) => 6 + (z > 2 && z < 6 ? 0.19 : 0);
const climbing = new WalkingGait(ledge), climber = new T.Vector3(0, 6.947, 0);
let steppedUp = false, steppedDown = false;
for (let frame = 0; frame < 210; frame++) {
  climber.z += 2.3 / 60;
  climbing.update(1 / 60, climber, 0, ledge(climber.x, climber.z), true);
  steppedUp ||= climber.z > 3 && climber.z < 5 && climber.y > 7.09;
  steppedDown ||= climber.z > 7.6 && climber.y < 7.04;
  for (const f of climbing.feet.filter(f => f.progress < 0)) {
    ankleFromFoot(f.pose, ankle, sole);
    vertex.set(0, -ankleHeight, f.pose.pitch < 0 ? heel : ball).applyQuaternion(sole).add(ankle);
    assert.ok(vertex.y >= ledge(vertex.x, vertex.z) - 0.005, 'a planted tread does not intersect the step');
  }
}
assert.ok(steppedUp && steppedDown, 'hips follow both levels of the step');

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await launchBrowser();

try {
  const page = await browser.newPage();
  await page.addInitScript(() => {
    let pending = [], time = 0;
    window.scenes = [];
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isScene) scenes.push(detail);
      if (detail.isWebGLRenderer) detail.render = () => window.sample?.();
    });
    window.requestAnimationFrame = fn => pending.push(fn);
    window.step = (ms = 0) => {
      time += ms;
      const frames = pending;
      pending = [];
      frames.forEach(fn => fn(time));
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  const skin = await page.evaluate(async () => {
    const { legs } = await import('/src/models/parachutist.js');
    return legs.map(({ legSkin }) => ({
      skinned: legSkin.isSkinnedMesh === true,
      articulatedKnee: legSkin.skeleton?.bones.some(bone => bone.name.includes('膝')) ?? false,
      blendedVertices: legSkin.geometry.attributes.skinWeight?.array.some(weight => weight > 0 && weight < 1) ?? false,
    }));
  });
  assert.ok(skin.every(part => part.skinned && part.articulatedKnee && part.blendedVertices),
    'each standing leg deforms through a weighted knee in an actual Three.js skeleton');

  const display = [];
  for (const hz of [60, 120, 144, 240]) {
    await page.reload();
    display.push(await page.evaluate(async ({ hz, heel }) => {
      const [{ rig }, { pilot }, { legs, rescue }, { eject, relaunch }, { freeVel, keys },
        { groundAt }, { flightState, rescueState, viewState }, { takeControl }] = await Promise.all([
        import('/src/models/aircraft.js'), import('/src/models/mascot.js'), import('/src/models/parachutist.js'),
        import('/src/simulation/rescue.js'), import('/src/simulation/flight-context.js'), import('/src/world/collision.js'),
        import('/src/state/session.js'), import('/src/simulation/flight.js'),
      ]);
      document.querySelector('#clubHome[open] [data-route="solo"]')?.click();
      takeControl();
      rig.position.set(0, 126, 0);
      rig.rotation.set(0, 0, 0);
      step();
      eject();
      const pier = scenes[0].getObjectByName('木栈码头');
      const start = pier.localToWorld(rescue.position.clone().set(-3.3, 0, 13.1));
      const floor = groundAt(start.x, start.z);
      rescue.position.set(start.x, floor + 0.91, start.z);
      freeVel.set(0, -1, 0);
      viewState.orbit = -0.54;
      const point = start.clone();
      const frames = [];
      window.sample = () => {
        if (flightState.mode !== 'landed' || rescueState.landWater) return;
        frames.push(legs.flatMap(({ foot, toe }) => [
          foot.localToWorld(point.set(0, 0, heel)).toArray(),
          toe.getWorldPosition(point).toArray(),
        ]));
      };
      for (let frame = 0; frame < 3.5 * hz; frame++) {
        if (frame === 0.5 * hz) keys.add('KeyD');
        if (frame === 2.5 * hz) keys.clear();
        step(1000 / hz);
      }

      const maxFootLift = Math.max(...frames.slice(Math.round(0.9 * hz), Math.round(2.4 * hz)).flat().map(p => p[1] - floor));
      let worstDrift = 0, persistent = 0, footUnder = 0;
      for (let i = Math.ceil(1.34 * hz); i < Math.min(frames.length, Math.floor(2.35 * hz)); i++) {
        for (let j = 0; j < 4; j++) {
          const a = frames[i - 1][j], b = frames[i][j];
          if (b[1] < floor - 0.008) footUnder++;
          // Exclude the instant a swing lands. A planted heel or ball can move
          // at the heel-to-toe handoff, so compare the same contact over three frames.
          const c = frames[i - 2][j];
          if ([a, b, c].every(p => Math.abs(p[1] - floor) < 0.005)) {
            worstDrift = Math.max(worstDrift, Math.hypot(a[0] - b[0], a[2] - b[2]));
            persistent++;
          }
        }
      }

      const stoppedPosition = rescue.position.toArray();
      const liveSoles = legs.map(({ foot }) => foot.getWorldPosition(point).toArray());
      document.getElementById('model').click();
      const studio = scenes[1];
      const staticModel = studio.getObjectByName('完整站姿');
      const groundedPreview = Math.abs(staticModel.position.y +
        staticModel.getObjectByName('肥嘟嘟站姿网格').geometry.boundingBox.min.y) < 0.001;
      const stageLeg = studio.getObjectByName('伞降装备展示').getObjectByName('连续后腿');
      const independentGallery = stageLeg.skeleton.bones.every(b => !legs.some(l => l.legSkin.skeleton.bones.includes(b)));
      document.getElementById('backModel').click();
      const sameSoles = legs.every(({ foot }, i) => foot.getWorldPosition(point).toArray().every((v, n) => Math.abs(v - liveSoles[i][n]) < 1e-10));

      rescue.position.set(14, 0.2, 80);
      window.sample = null;
      step(0);
      for (let i = 0; i < hz / 2; i++) step(1000 / hz);
      const water = rescueState.landWater;
      relaunch();
      const seated = pilot.getObjectByName('坐姿后肢').visible && !pilot.getObjectByName('直立四肢').visible && !rescue.visible;
      rig.position.x = 300;
      relaunch();
      const defaultAirborneNoop = rig.position.x === 300;
      relaunch({ fromStart: true });
      const startRelaunch = flightState.mode === 'manual' && rig.position.equals(rig.position.clone().set(0, 33, 0)) && viewState.camMode === 3;
      return { hz, frames: frames.length, maxFootLift, worstDrift, persistent, footUnder,
        stoppedPosition, groundedPreview, independentGallery, sameSoles, seated, water, defaultAirborneNoop, startRelaunch };
    }, { hz, heel }));
  }
  for (const result of display) {
    const info = JSON.stringify(result);
    assert.ok(result.frames > 3.3 * result.hz && result.maxFootLift > 0.16, 'walking actually swings a paw above the pier ' + info);
    assert.ok(result.persistent > result.hz && result.worstDrift < 0.009 && result.footUnder === 0,
      'world contact remains locked across interpolated display frames ' + info);
    assert.deepEqual(result.stoppedPosition, display[0].stoppedPosition);
    for (const field of ['groundedPreview', 'independentGallery', 'sameSoles', 'seated', 'water', 'defaultAirborneNoop', 'startRelaunch'])
      assert.ok(result[field], field + ' failed ' + info);
  }
  console.log('PASS skinned legs, fixed link lengths, heel and toe contacts, slopes, ledge, start and stop, turns, gallery and relaunch');
  console.log('PASS 60/120/144/240 Hz on the real pier', display.map(({ hz, worstDrift, persistent }) => ({ hz, worstDrift, persistent })));
} finally {
  await browser.close();
  await server.close();
}
