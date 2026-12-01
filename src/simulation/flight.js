import {
  airborne,
  durations,
  forward,
  forwardVec,
  keys,
  names,
  origin,
  velocity,
  worldUp,
} from './flight-context.js';
import { fire, rig } from '../models/aircraft.js';
import { flightState, rescueState } from '../state/session.js';
import { TAU, V, clamp, damp, smooth, unit } from '../core/math.js';
import { actDrift, airWind, windAt, windWork } from '../world/wind.js';
import { buzz, feedback, tone } from '../ui/feedback.js';
import { refresh } from '../ui/instruments.js';
import * as T from 'three';
import { horizontalInput, verticalInput } from '../ui/joystick.js';
import { placeMap } from '../world/harbors.js';
import { beforeP, beforeQ, contact } from '../world/collision.js';
import { rescue } from '../models/parachutist.js';
import { beginImpact } from '../effects/impact.js';
import { cruise } from './tuning.js';

function captureAttitude() {
  forwardVec.copy(forward).applyQuaternion(rig.quaternion);
  if (Math.hypot(forwardVec.x, forwardVec.z) > 0.03)
    flightState.heading = Math.atan2(-forwardVec.z, forwardVec.x);
  flightState.pitch = Math.asin(clamp(forwardVec.y, -1, 1));
  const right = V(0, 0, 1).applyQuaternion(rig.quaternion),
    up = V(0, 1, 0).applyQuaternion(rig.quaternion);
  flightState.bank = Math.atan2(-right.y, up.y);
}

function beginAct(i, automatic = false) {
  if (!airborne()) return;
  captureAttitude();
  origin.copy(rig.position);
  actDrift.set(0, 0, 0);
  flightState.startPitch = flightState.pitch;
  flightState.startBank = flightState.bank;
  flightState.startHeading = flightState.heading;
  if (!automatic) {
    feedback(names[i]);
    tone(330, 510, 0.1, 'triangle');
    buzz(15);
  }
  flightState.act = i;
  flightState.tAct = 0;
  flightState.mode = automatic ? 'auto' : 'stunt';
  refresh();
}

function takeControl() {
  if (!airborne() || flightState.mode === 'manual') return;
  captureAttitude();
  flightState.rollRate = flightState.pitchRate = 0;
  flightState.mode = 'manual';
  refresh();
}

function poseAct() {
  const u = clamp(flightState.tAct / durations[flightState.act], 0, 1),
    L = cruise * durations[flightState.act],
    env = Math.sin(u * Math.PI) ** 2;
  const residual = 1 - smooth(u / 0.16);
  let x = L * u,
    y = 0,
    z = 0,
    roll = flightState.startBank * residual,
    tilt = flightState.startPitch * residual,
    yaw = 0;
  if (flightState.act === 0) {
    const a = TAU * smooth(unit(u, 0.1, 0.89));
    z = 2.65 * Math.sin(a);
    y = 2.65 * (1 - Math.cos(a));
    roll -= a;
    tilt += 0.13 * Math.sin(a);
    yaw -= 0.12 * Math.cos(a) * env;
  }
  if (flightState.act === 1) {
    const a = TAU * unit(u, 0.12, 0.86),
      r = (L * 0.74) / TAU;
    x = L * Math.min(0.12, u) + r * Math.sin(a) + L * Math.max(0, u - 0.86);
    y = r * (1 - Math.cos(a));
    tilt += a;
  }
  if (flightState.act === 2) {
    const hold = smooth(unit(u, 0.09, 0.31)) * (1 - smooth(unit(u, 0.69, 0.91)));
    roll += 1.54 * hold;
    z = 3.8 * env;
    y = 1.7 * env;
    yaw -= 0.13 * Math.sin(TAU * u);
    tilt += 0.045 * hold;
  }
  if (flightState.act === 3) {
    const a = Math.PI * unit(u, 0.12, 0.64),
      r = (L * 0.52) / Math.PI;
    x = L * Math.min(0.12, u) + r * Math.sin(a) - L * Math.max(0, u - 0.64);
    y = r * (1 - Math.cos(a));
    tilt += a;
    roll += Math.PI * smooth(unit(u, 0.64, 0.91));
  }
  if (flightState.act === 4) {
    const q = 4 * unit(u, 0.1, 0.9),
      step = Math.floor(q);
    roll -= ((step + smooth(unit(q - step, 0, 0.49))) * Math.PI) / 2;
    y = 1.6 * env;
    if (flightState.mode === 'auto') y -= Math.max(0, origin.y - 33) * smooth(u);
  }
  if (flightState.act === 5) {
    const q = 2 * unit(u, 0.09, 0.91),
      side = q < 1 ? 1 : -1,
      a = TAU * (q < 1 ? q : q - 1),
      r = (L * 0.82) / (2 * TAU);
    x = L * Math.min(0.09, u) + r * Math.sin(a) + L * Math.max(0, u - 0.91);
    z = side * r * (1 - Math.cos(a));
    yaw = -side * a;
    roll += side * 0.9 * Math.pow(Math.sin(a / 2), 2);
    y = 1.6 * env;
  }
  rig.position.set(
    origin.x + x * Math.cos(flightState.startHeading) + z * Math.sin(flightState.startHeading),
    origin.y + y,
    origin.z - x * Math.sin(flightState.startHeading) + z * Math.cos(flightState.startHeading),
  );
  rig.rotation.set(roll, flightState.startHeading + yaw, tilt, 'YZX');
}

// The jet's local axes are +X forward, +Y up and +Z starboard.
// Stick deflection controls angular rate. Recentring damps the rates,
// while an established bank continues to redirect the flight path.
const planeUp = V(),
  pathAxis = V(),
  pathRotation = new T.Quaternion();

function flyWithStick(dt) {
  const rollCommand = horizontalInput(),
    pull = -verticalInput();
  // A softer response near centre makes small corrections easier on glass.
  const response = (x) => x * (0.58 + 0.42 * x * x);
  flightState.rollRate = damp(flightState.rollRate, response(rollCommand) * 1.76, 6.8, dt);
  flightState.pitchRate = damp(flightState.pitchRate, response(pull) * 0.83, 5.9, dt);
  rig.rotateOnAxis(forward, flightState.rollRate * dt);
  rig.rotateOnAxis(localRight, flightState.pitchRate * dt);
  const attitude = rig.quaternion;
  forwardVec.copy(forward).applyQuaternion(attitude);
  planeUp.copy(worldUp).applyQuaternion(attitude);
  // One-g trim at cruise. Project the difference between lift and gravity
  // perpendicular to the flight path. Rolling alone cannot command yaw.
  pathAxis.crossVectors(forwardVec, planeUp.sub(worldUp));
  const magnitude = pathAxis.length();
  if (magnitude > 1e-6) {
    pathRotation.setFromAxisAngle(
      pathAxis.multiplyScalar(1 / magnitude),
      (magnitude * 0.18 * dt) / flightState.mult,
    );
    attitude.premultiply(pathRotation).normalize();
  }
  forwardVec.copy(forward).applyQuaternion(attitude);
  rig.position.addScaledVector(forwardVec, flightState.airspeed * dt).addScaledVector(airWind, dt);
  if (Math.hypot(forwardVec.x, forwardVec.z) > 0.06)
    flightState.heading = Math.atan2(-forwardVec.z, forwardVec.x);
}

function updateFlight(dt) {
  const old = flightOld.copy(rig.position),
    boost = keys.has('ShiftLeft') || keys.has('ShiftRight');
  flightState.mult = damp(flightState.mult, boost ? 1.85 : 1, 2.5, dt);
  windAt(old.x, old.y, old.z, flightState.clock, airWind);
  updateEnergy(dt);
  if (flightState.mode === 'manual') {
    flyWithStick(dt);
  } else {
    flightState.tAct = Math.min(
      flightState.tAct + (dt * flightState.airspeed) / cruise,
      durations[flightState.act],
    );
    actDrift.addScaledVector(airWind, dt);
    poseAct();
    rig.position.add(actDrift);
    if (flightState.tAct >= durations[flightState.act]) {
      if (flightState.mode === 'auto') beginAct((flightState.act + 1) % names.length, true);
      else takeControl();
    }
  }
  if (dt > 0) {
    velocity.subVectors(rig.position, old).multiplyScalar(1 / dt);
    flightState.actualSpeed = flightState.airspeed;
    lastFlightDt = dt;
  }
  fire.visible = flightState.mult > 1.08;
  fire.scale.x = 0.42 + (flightState.mult - 1) * (1.28 + 0.1 * Math.sin(flightState.clock * 29));
}

let lastFlightDt = 1 / 60;

const flightOld = V(),
  airflow = V(),
  glideUp = V(),
  glideTangent = V(),
  glideDirection = V(),
  glideTarget = new T.Quaternion(),
  increment = new T.Quaternion();

function updateEnergy(dt) {
  const front = airflow.copy(forward).applyQuaternion(rig.quaternion);
  const engineTarget = cruise * flightState.mult;
  const thrustAndDrag =
    (0.23 * (engineTarget * engineTarget - flightState.airspeed * flightState.airspeed)) / cruise;
  flightState.airspeed = clamp(
    flightState.airspeed + (thrustAndDrag - 3.45 * front.y) * dt,
    cruise * 0.36,
    cruise * 2.38,
  );
}

function driftAbandoned(dt) {
  rescueState.freeJetAge += dt;
  windAt(rig.position.x, rig.position.y, rig.position.z, flightState.clock, windWork);
  const relative = airflow.copy(freeJetVelocity).sub(windWork),
    speed = relative.length();
  const front = glideDirection.copy(forward).applyQuaternion(rig.quaternion),
    up = glideUp.copy(worldUp).applyQuaternion(rig.quaternion);
  freeJetVelocity.addScaledVector(relative, -Math.min(0.08, 0.0045 * speed) * dt);
  const residualLift =
    4.1 * Math.exp(-rescueState.freeJetAge * 0.31) * clamp(speed / cruise, 0.12, 1.45);
  freeJetVelocity.addScaledVector(up, residualLift * dt);
  freeJetVelocity.y -= 4.65 * dt;
  const path = glideTangent.copy(freeJetVelocity).sub(windWork).normalize();
  increment.setFromUnitVectors(front, path);
  glideTarget.copy(increment).multiply(rig.quaternion);
  rig.quaternion.slerp(
    glideTarget,
    1 - Math.exp(-dt * (0.75 + Math.min(rescueState.freeJetAge, 4) * 0.26)),
  );
  rig.rotateOnAxis(forward, flightState.lastRoll * Math.exp(-rescueState.freeJetAge * 1.28) * dt);
  rig.position.addScaledVector(freeJetVelocity, dt);
  rescueState.departureSpeed = speed;
  // The terrain uses repeated map tiles. Resolve collision in the jet's tile
  // even when the parachutist is following another copy of the archipelago.
  placeMap(rig.position, flightState.clock);
  const hit = contact(beforeP, beforeQ);
  placeMap(rescue.position, flightState.clock);
  if (hit) beginImpact(hit, false);
}

export {
  beginAct,
  captureAttitude,
  driftAbandoned,
  glideDirection,
  increment,
  lastFlightDt,
  takeControl,
  updateFlight,
};

import { freeJetVelocity, localRight } from './flight-context.js';
