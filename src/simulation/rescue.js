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
import { beforeQ, groundAt, prepareRescueCollision, rescueCollider, terrainAt } from '../world/collision.js';
import { flightArms, hindLegs, pilot, relaxedArms } from '../models/mascot.js';
import { V, angle, clamp, damp, smooth } from '../core/math.js';
import {
  airborne,
  exitQ,
  freeVel,
  keys,
  velocity,
} from './flight-context.js';
import { captureAttitude, driftAbandoned, increment, lastFlightDt } from './flight.js';
import { freeJetVelocity } from './flight-context.js';
import { cockpit, fire, rig } from '../models/aircraft.js';
import { horizontalInput, resetStick, verticalInput } from '../ui/joystick.js';
import { buzz, feedback, playSound } from '../ui/feedback.js';
import { refresh } from '../ui/instruments.js';
import { burst } from '../effects/impact.js';
import { impact } from '../state/impact.js';
import { actDrift, windAt, windWork } from '../world/wind.js';
import { resetSmoke } from '../effects/trails.js';
import { mesh } from '../core/geometry.js';
import { scene } from '../core/renderer.js';
import * as T from 'three';
import { placeMap } from '../world/harbors.js';
import { CRUISE as cruise, createGroundFlight } from '../club/shared/flight.js';
import { HANGAR_START } from '../club/shared/airport.js';
import { launchCorridor } from '../club/shared/spawn.js';
import { autopilotElevation } from './autopilot-world.js';
import { clearOrdnance } from './ordnance.js';
import { challenge } from '../state/challenge.js';
import { resetTime } from './timestep.js';
import { WalkingGait, ankleFromFoot, blendFoot, copyFoot, footPose } from './walking.js';
import { clubActive } from '../club/client/mode.js';
import { ParachuteFlight, setRescueMove } from './rescue-flight.js';

let contactFloor = 0;
const walk = new WalkingGait((x, z) => rescueCollider.floorAt(x, z, contactFloor + .36));
const parachute = new ParachuteFlight();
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
  if (clubActive()) return;
  if (!flightState.playing || !airborne() || flightState.grounded) return;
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
  parachute.start(freeVel, rescue.quaternion);
  flightState.mode = 'jump';
  resetStick();
  feedback('肥嘟嘟已离机');
  playSound('jump');
  buzz(30);
  viewState.camMode = 0;
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  keys.clear();
  fire.visible = false;
  refresh();
}

function relaunch({ fromStart = false, parked = false } = {}) {
  if (clubActive()) return;
  challenge.end('重新起飞');
  if (airborne() && !fromStart) return;
  clearOrdnance();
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
  const angle = Math.random() * Math.PI * 2;
  const spread = fromStart ? 0 : 8 + Math.random() * 20;
    const x = parked ? HANGAR_START.x : fromStart ? 0 : loc.x + Math.cos(angle) * spread;
    const z = parked ? HANGAR_START.z : fromStart ? 0 : loc.z - Math.sin(angle) * spread;
    const heading = parked ? HANGAR_START.heading : fromStart ? 0 : Math.random() * Math.PI * 2;
  rig.position.set(x, 0, z);
  placeMap(rig.position, flightState.clock);
    rig.position.y = parked ? createGroundFlight(x, z, heading).y
      : launchCorridor(x, z, heading, flightState.clock, autopilotElevation).altitude;
  flightState.heading = heading;
  flightState.pitch = flightState.bank = 0;
  rig.rotation.set(0, heading, 0, 'YZX');
  rig.visible = true;
  flightState.mode = 'manual';
  flightState.rollRate = flightState.pitchRate = 0;
    flightState.grounded = flightState.gearDown = parked;
    flightState.gear = parked ? 1 : 0;
    flightState.airspeed = parked ? 0 : cruise;
  actDrift.set(0, 0, 0);
  flightState.mult = 1;
    feedback(parked ? '海风岛机库 · 沿黄线滑出' : '重新起飞');
  document.dispatchEvent(new Event('solo-relaunch'));
    velocity.set(flightState.airspeed, 0, 0).applyQuaternion(rig.quaternion);
    flightState.actualSpeed = flightState.airspeed;
    viewState.camMode = parked ? 4 : 3;
    viewState.oldView = 3;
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
  desiredMove = V(),
  startMove = V(),
  sweepVelocity = V();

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
  const pos = rescue.position;
  const swimming = rescueState.landWater;
  setRescueMove(desiredMove, horizontalInput(), verticalInput(), viewState.orbit, swimming ? 2.25 : 3);
  surfaceVelocity.lerp(desiredMove, 1 - Math.exp(-dt * (rescueState.landWater ? 3.4 : 11)));
  if (surfaceVelocity.lengthSq() < 0.0002) surfaceVelocity.set(0, 0, 0);
  prepareRescueCollision(pos, surfaceVelocity, dt, false);
  const ceiling = pos.y + (swimming ? .14 : -.57);
  const before = rescueCollider.floorAt(pos.x, pos.z, ceiling);
  if (!swimming && before <= terrainAt(pos.x, pos.z) + .005) {
    const dx = (terrainAt(pos.x + 0.18, pos.z) - terrainAt(pos.x - 0.18, pos.z)) / 0.36,
      dz = (terrainAt(pos.x, pos.z + 0.18) - terrainAt(pos.x, pos.z - 0.18)) / 0.36;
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
  startMove.copy(pos);
  rescueCollider.move(pos, rescue.quaternion, sweepVelocity.copy(surfaceVelocity), dt, false, swimming);
  surfaceVelocity.subVectors(pos, startMove).multiplyScalar(1 / dt).setY(0);
  const floor = rescueCollider.floorAt(pos.x, pos.z, ceiling);
  if (!swimming && (before - floor > .6 || pos.y - floor > 1.58)) {
    freeVel.copy(surfaceVelocity);
    parachute.start(freeVel, rescue.quaternion, true);
    rescueState.jumpTime = rescueState.deploy = 0;
    flightState.mode = 'jump';
    refresh();
    return;
  }
  contactFloor = floor;
  const water = floor <= .001;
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
  // The abandoned jet flies clear while the camera follows the character.
  if (!impact.locked) driftAbandoned(dt);
  else placeMap(rescue.position, flightState.clock);
  if (flightState.mode === 'landed') {
    updateSurface(dt);
    return;
  }
  if (flightState.mode === 'jump' && !parachute.offLedge && rescueState.jumpTime >= 1.1) {
    flightState.mode = 'chute';
    feedback('降落伞展开');
    playSound('open');
    refresh();
  }
  if (flightState.mode === 'chute') {
    rescueState.deploy = Math.min(1, rescueState.deploy + dt / .85);
    openChute(smooth(rescueState.deploy));
  }
  const pos = rescue.position;
  windAt(pos.x, pos.y, pos.z, flightState.clock, windWork);
  parachute.accelerate(freeVel, windWork, horizontalInput(), verticalInput(), viewState.orbit, rescueState.deploy, dt);
  prepareRescueCollision(pos, freeVel, dt, true);
  const floor = rescueCollider.move(pos, rescue.quaternion, freeVel, dt, true);
  parachute.faceVelocity(rescue.quaternion, freeVel, rescueState.deploy, rescueState.jumpTime, dt);
  flightState.actualSpeed = freeVel.length();
  hangingPose(rescueState.jumpTime, flightState.mode === 'chute');
  if (floor !== null) {
    contactFloor = floor;
    pos.y = floor + 0.88;
    rescueState.landWater = floor <= 0.001;
    kit.visible = false;
    raft.visible = rescueState.landWater;
    openChute(0);
    rescue.rotation.set(0, parachute.yaw, 0, 'YXZ');
    freeVel.setY(0);
    flightState.actualSpeed = 0;
    flightState.mode = 'landed';
    playSound(rescueState.landWater ? 'splash' : 'land');
    resetGait();
    beginSurface();
    strideOnSurface(0, floor, rescueState.landWater, 0);
    refresh();
  }
}

export { eject, relaunch, rescuePresentation, updateRescue };
