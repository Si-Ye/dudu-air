import {
  footPair,
  hangingPose,
  kit,
  launchOffset,
  legs,
  localFoot,
  openChute,
  pelvis,
  poseArms,
  poseLeg,
  poseSwimArms,
  raft,
  rescue,
  restRotation,
  standMode,
  standingMotion,
  swimPawPositions,
} from '../models/parachutist.js';
import { flightState, rescueState, viewState } from '../state/session.js';
import { beforeQ, groundAt } from '../world/collision.js';
import { flightArms, hindLegs, pilot, relaxedArms } from '../models/mascot.js';
import { V, angle, clamp, damp, smooth } from '../core/math.js';
import {
  airborne,
  exitQ,
  freeVel,
  keys,
  targetEuler,
  targetQ,
  velocity,
} from './flight-context.js';
import { captureAttitude, driftAbandoned, increment, lastFlightDt } from './flight.js';
import { freeJetVelocity } from './flight-context.js';
import { cockpit, fire, rig } from '../models/aircraft.js';
import { horizontalInput, resetStick, verticalInput } from '../ui/joystick.js';
import { buzz, feedback, tone } from '../ui/feedback.js';
import { refresh } from '../ui/instruments.js';
import { burst } from '../effects/impact.js';
import { impact } from '../state/impact.js';
import { actDrift, windAt, windWork } from '../world/wind.js';
import { resetSmoke } from '../effects/trails.js';
import { mesh } from '../core/geometry.js';
import { scene } from '../core/renderer.js';
import * as T from 'three';
import { placeMap } from '../world/harbors.js';
import { cruise } from './tuning.js';
import { challenge } from '../state/challenge.js';
import { resetTime } from './timestep.js';
import { WalkingGait, ankleFromFoot, blendFoot, copyFoot, footPose } from './walking.js';

const walk = new WalkingGait(groundAt);
const ankle = V(), pelvisPosition = V(), pelvisScale = V(), worldToPelvis = new T.Matrix4();
const shoe = new T.Quaternion(), pelvisRotation = new T.Quaternion(), blendRotation = new T.Quaternion();
const poseBlendSeconds = 0.20;
const createTransform = () => ({ position: V(), quaternion: new T.Quaternion(), scale: V() });
const motion = standingMotion.map(node => ({ node,
  previous: createTransform(), current: createTransform(), transition: createTransform(),
}));
const previousFeet = legs.map(footPose), displayFeet = legs.map(footPose);
const groundFeet = walk.feet.map(({ pose }) => pose);
let transitionAge = poseBlendSeconds, previousPlanted = false, presenting = false;

function capture(out, node) {
  out.position.copy(node.position);
  out.quaternion.copy(node.quaternion);
  out.scale.copy(node.scale);
}

function poseGroundLegs(feet) {
  pelvis.updateWorldMatrix(true, false);
  worldToPelvis.copy(pelvis.matrixWorld).invert().decompose(pelvisPosition, pelvisRotation, pelvisScale);
  for (const [i, foot] of feet.entries()) {
    ankleFromFoot(foot, ankle, shoe);
    poseLeg(legs[i], ankle.applyMatrix4(worldToPelvis), shoe.premultiply(pelvisRotation), foot.toe);
  }
}

function hasGroundPose() {
  return flightState.mode === 'landed' && !rescueState.landWater && walk.ready && transitionAge >= poseBlendSeconds;
}

const rescuePresentation = {
  beforeStep() {
    if (airborne() || flightState.mode === 'crashed') return;
    for (const part of motion) capture(part.previous, part.node);
    previousPlanted = hasGroundPose();
    if (previousPlanted) groundFeet.forEach((pose, i) => copyFoot(previousFeet[i], pose));
  },
  begin(alpha, discontinuity, mode) {
    if (mode !== 'jump' && mode !== 'chute' && mode !== 'landed') return;
    if (discontinuity) {
      // The roots use the current physics pose across mode changes and resets.
      // Clear the limb history, including frames with no subsequent fixed step.
      this.beforeStep();
      return;
    }
    presenting = true;
    for (const { node, previous, current } of motion) {
      capture(current, node);
      node.position.lerpVectors(previous.position, current.position, alpha);
      node.quaternion.slerpQuaternions(previous.quaternion, current.quaternion, alpha);
      node.scale.lerpVectors(previous.scale, current.scale, alpha);
    }
    if (previousPlanted && hasGroundPose()) {
      groundFeet.forEach((pose, i) => blendFoot(displayFeet[i], previousFeet[i], pose, alpha));
      poseGroundLegs(displayFeet);
    }
  },
  end() {
    if (!presenting) return;
    for (const { node, current } of motion) capture(node, current);
    presenting = false;
  },
};

function beginSurface() {
  walk.ready = false;
  transitionAge = 0;
  for (const { node, transition } of motion) capture(transition, node);
}

function strideOnSurface(dt, floor, water, moving) {
  const pos = rescue.position;
  pilot.position.y = 0;
  if (water) {
    const wave = Math.sin(flightState.clock * 2), lean = 0.23;
    const effort = smooth((moving - 0.09) / 1.51) * smooth(transitionAge / poseBlendSeconds);
    pos.y = damp(pos.y, 0.36 + 0.03 * wave, 12, dt);
    raft.position.y = 0.052 + 0.018 * wave - pos.y;
    pilot.position.y = -0.69;
    pilot.rotation.set(lean, 0, 0);
    pelvis.rotation.set(0, 0, 0);
    for (const l of legs) {
      const k = Math.sin(swimPhase) * l.side * effort;
      poseLeg(l, localFoot.set(l.side * 0.36, -0.62 - 0.12 * k, 0.1 + 0.22 * k), 0.16);
    }
    poseSwimArms(swimPhase, effort, raft.position.y - pilot.position.y, lean);
  } else {
    walk.update(dt, pos, rescue.rotation.y, floor, desiredMove.lengthSq() > 0.01);
    pilot.rotation.set(walk.lean, 0, walk.roll);
    pelvis.rotation.y = walk.twist;
    poseGroundLegs(groundFeet);
    poseArms('walk', walk.arm, walk.effort);
  }
  if (transitionAge < poseBlendSeconds) {
    transitionAge = Math.min(poseBlendSeconds, transitionAge + dt);
    const blend = smooth(transitionAge / poseBlendSeconds);
    for (const { node, transition } of motion) {
      node.position.lerpVectors(transition.position, node.position, blend);
      node.quaternion.slerpQuaternions(transition.quaternion, blendRotation.copy(node.quaternion), blend);
      node.scale.lerpVectors(transition.scale, node.scale, blend);
    }
  }
}

function eject() {
  if (!flightState.playing || !airborne()) return;
  challenge.end('跳伞');
  pilot.getWorldPosition(rescue.position);
  pilot.getWorldQuaternion(exitQ);
  rescue.quaternion.copy(exitQ);
  rescue.visible = true;
  standMode(true);
  flightArms.visible = relaxedArms.visible = false;
  pilot.scale.setScalar(1);
  hindLegs.scale.setScalar(1);
  rescue.add(pilot);
  pilot.position.set(0, 0, 0);
  pilot.rotation.set(0, 0, 0);
  kit.visible = footPair.visible = true;
  raft.visible = false;
  openChute(0);
  hangingPose(0, false);
  captureAttitude();
  rescueState.departureSpeed = flightState.airspeed;
  rescueState.freeJetAge = 0;
  freeJetVelocity.copy(velocity);
  increment.copy(beforeQ).invert().multiply(rig.quaternion);
  const sign = increment.w < 0 ? -1 : 1;
  flightState.lastRoll = clamp((2 * increment.x * sign) / Math.max(0.001, lastFlightDt), -2.3, 2.3);
  freeVel
    .copy(velocity)
    .multiplyScalar(0.58)
    .addScaledVector(V(0, 1, 0).applyQuaternion(rig.quaternion), 8.2);
  rescueState.jumpTime = rescueState.deploy = 0;
  flightState.mode = 'jump';
  resetStick();
  feedback('肥嘟嘟已离机');
  tone(700, 260, 0.2, 'triangle');
  buzz(30);
  viewState.camMode = 0;
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  keys.clear();
  fire.visible = false;
  refresh();
}

function relaunch({ fromStart = false } = {}) {
  challenge.end('重新起飞');
  if (airborne() && !fromStart) return;
  resetTime();
  resetStick();
  resetGait();
  standMode(false);
  const loc = (flightState.mode === 'crashed' ? impact.pos : rescue.position).clone();
  impact.active = impact.locked = false;
  burst.visible = false;
  flightArms.visible = true;
  relaxedArms.visible = false;
  cockpit.add(pilot);
  pilot.scale.set(0.79, 0.96, 0.91);
  hindLegs.scale.set(0.72, 0.88, 0.92);
  pilot.position.copy(launchOffset);
  pilot.rotation.copy(restRotation);
  kit.visible = footPair.visible = false;
  rescue.visible = false;
  raft.visible = false;
  if (fromStart) rig.position.set(0, 33, 0);
  else rig.position.set(loc.x, Math.max(33, groundAt(loc.x, loc.z) + 18), loc.z);
  flightState.heading = flightState.pitch = flightState.bank = 0;
  rig.rotation.set(0, 0, 0, 'YZX');
  rig.visible = true;
  flightState.mode = 'manual';
  flightState.rollRate = flightState.pitchRate = 0;
  flightState.airspeed = cruise;
  actDrift.set(0, 0, 0);
  flightState.mult = 1;
  feedback('重新起飞');
  velocity.set(cruise, 0, 0);
  flightState.actualSpeed = cruise;
  viewState.camMode = 3;
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  viewState.first = true;
  flightState.playing = true;
  keys.clear();
  resetSmoke();
  refresh();
}

let swimPhase = 0,
  surfaceSpeed = 0,
  waveTimer = 0,
  rippleCursor = 0;

const surfaceVelocity = V(),
  desiredMove = V();

const wetPaws = [false, false], rippleGeometry = new T.RingGeometry(0.93, 1.03, 32);
const waterSteps = Array.from(
  {
    length: 12,
  },
  () => {
    const ring = mesh(
      scene,
      rippleGeometry,
      new T.MeshBasicMaterial({
        color: 0xe8f5e7,
        side: T.DoubleSide,
        transparent: true,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.visible = false;
    return {
      ring,
      age: 2,
      paddle: false,
    };
  },
);

function rippleAt(x, z, paddle = false) {
  const item = waterSteps[rippleCursor++ % waterSteps.length];
  item.age = 0;
  item.paddle = paddle;
  item.ring.visible = true;
  item.ring.position.set(x, paddle ? 0.028 : 0.055, z);
}

function resetGait() {
  swimPhase = surfaceSpeed = 0;
  wetPaws.fill(false);
  surfaceVelocity.set(0, 0, 0);
  desiredMove.set(0, 0, 0);
  walk.ready = false;
  transitionAge = poseBlendSeconds;
  pilot.position.y = 0;
  pilot.rotation.x = pilot.rotation.z = 0;
  for (const leg of hindLegs.children) leg.rotation.x = 0;
  for (const arm of relaxedArms.children) arm.rotation.x = arm.rotation.z = 0;
  for (const w of waterSteps) {
    w.ring.visible = false;
    w.age = 2;
  }
}

function updateSurface(dt) {
  const pos = rescue.position,
    ax = horizontalInput(),
    ay = verticalInput(),
    az = 0.54 + viewState.orbit,
    length = Math.max(1, Math.hypot(ax, ay));
  const speed = (rescueState.landWater ? 2.25 : 3) / length;
  desiredMove.set(
    (ax * Math.cos(az) - ay * Math.sin(az)) * speed,
    0,
    (-ax * Math.sin(az) - ay * Math.cos(az)) * speed,
  );
  surfaceVelocity.lerp(desiredMove, 1 - Math.exp(-dt * (rescueState.landWater ? 3.4 : 11)));
  if (surfaceVelocity.lengthSq() < 0.0002) surfaceVelocity.set(0, 0, 0);
  if (!rescueState.landWater) {
    const dx = (groundAt(pos.x + 0.18, pos.z) - groundAt(pos.x - 0.18, pos.z)) / 0.36,
      dz = (groundAt(pos.x, pos.z + 0.18) - groundAt(pos.x, pos.z - 0.18)) / 0.36;
    const slope = Math.hypot(dx, dz),
      across = surfaceVelocity.x * dx + surfaceVelocity.z * dz;
    if (slope > 1.65) {
      const slip = Math.min(2.6, (slope - 1.65) * 1.7);
      surfaceVelocity.x -= (dx / slope) * slip * dt * 5;
      surfaceVelocity.z -= (dz / slope) * slip * dt * 5;
    }
    if (slope > 1.2 && across > 0) {
      const trim = (Math.min(1, (slope - 1.2) * 2) * across) / (slope * slope);
      surfaceVelocity.x -= dx * trim;
      surfaceVelocity.z -= dz * trim;
    }
  }
  pos.addScaledVector(surfaceVelocity, dt);
  const floor = groundAt(pos.x, pos.z),
    water = floor <= 0.001;
  if (water !== rescueState.landWater) {
    beginSurface();
    rescueState.landWater = water;
    raft.visible = water;
    wetPaws.fill(false);
    refresh();
  }
  const moving = surfaceVelocity.length();
  flightState.actualSpeed = moving;
  surfaceSpeed = damp(surfaceSpeed, moving, 10, dt);
  if (moving > 0.04) {
    const bearing = Math.atan2(surfaceVelocity.x, surfaceVelocity.z);
    rescue.rotation.y += angle(bearing - rescue.rotation.y) * (1 - Math.exp(-dt * 9));
  }
  if (water) swimPhase += dt * 3.25 * Math.min(surfaceSpeed, 2.4);
  strideOnSurface(dt, floor, water, moving);
  if (water) {
    for (const [i, paw] of swimPawPositions().entries()) {
      const wet = paw.y < (wetPaws[i] ? 0.035 : 0.013);
      if (wet && !wetPaws[i] && moving > 0.35) rippleAt(paw.x, paw.z, true);
      wetPaws[i] = wet;
    }
  }
  waveTimer -= dt;
  if (water && moving > 0.23 && waveTimer <= 0) {
    waveTimer = 0.31;
    rippleAt(pos.x - surfaceVelocity.x * 0.19, pos.z - surfaceVelocity.z * 0.19);
  }
  for (const w of waterSteps) {
    if (!w.ring.visible) continue;
    w.age += dt;
    const duration = w.paddle ? 0.58 : 1.9;
    w.ring.visible = w.age < duration;
    w.ring.scale.setScalar(w.paddle ? 0.14 + w.age * 0.53 : 0.43 + w.age * 0.9);
    w.ring.material.opacity = (w.paddle ? 0.7 : 0.52) * Math.max(0, 1 - w.age / duration);
  }
}

function updateRescue(dt) {
  rescueState.jumpTime += dt;
  if (viewState.camMode === 3) placeMap(rescue.position, flightState.clock);
  // The abandoned jet flies clear while the camera follows the character.
  if (!impact.locked) driftAbandoned(dt);
  if (flightState.mode === 'landed') {
    updateSurface(dt);
    return;
  }
  const dx = horizontalInput(),
    dz = verticalInput();
  if (flightState.mode === 'jump' && rescueState.jumpTime >= 1.1) {
    flightState.mode = 'chute';
    feedback('降落伞展开');
    refresh();
  }
  if (flightState.mode === 'jump') {
    freeVel.y -= 10.2 * dt;
  } else {
    rescueState.deploy = Math.min(1, rescueState.deploy + dt / 1.05);
    openChute(smooth(rescueState.deploy));
    freeVel.y = damp(freeVel.y, -2.7, 3.6, dt);
    // Drift is aligned to the horizontal camera view.
    windAt(rescue.position.x, rescue.position.y, rescue.position.z, flightState.clock, windWork);
    const az = 0.54 + viewState.orbit;
    freeVel.x = damp(
      freeVel.x,
      windWork.x + dx * 4 * Math.cos(az) - dz * 4 * Math.sin(az),
      1.55,
      dt,
    );
    freeVel.z = damp(
      freeVel.z,
      windWork.z - dx * 4 * Math.sin(az) - dz * 4 * Math.cos(az),
      1.55,
      dt,
    );
  }
  rescue.position.addScaledVector(freeVel, dt);
  targetQ.setFromEuler(
    targetEuler.set(
      0.055 * Math.sin(rescueState.jumpTime * 1.5),
      0.99,
      0.055 * Math.sin(rescueState.jumpTime * 1.8),
      'YZX',
    ),
  );
  rescue.quaternion.slerp(targetQ, 1 - Math.exp(-dt * 3));
  flightState.actualSpeed = freeVel.length();
  hangingPose(rescueState.jumpTime, flightState.mode === 'chute');
  const floor = groundAt(rescue.position.x, rescue.position.z);
  if (rescue.position.y <= floor + 0.93) {
    rescue.position.y = floor + 0.88;
    rescueState.landWater = floor <= 0.001;
    kit.visible = false;
    raft.visible = rescueState.landWater;
    openChute(0);
    rescue.rotation.set(0, 0.99, 0);
    flightState.actualSpeed = 0;
    flightState.mode = 'landed';
    resetGait();
    beginSurface();
    strideOnSurface(0, floor, rescueState.landWater, 0);
    refresh();
  }
}

export { eject, relaunch, rescuePresentation, updateRescue };
