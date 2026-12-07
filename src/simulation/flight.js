import {
  airborne,
  durations,
  forward,
  forwardVec,
  names,
  origin,
  velocity,
  worldUp,
} from './flight-context.js';
import { fire, rig } from '../models/aircraft.js';
import { flightState, navigationState, rescueState } from '../state/session.js';
import { V, angle, clamp, damp, smooth } from '../core/math.js';
import { actDrift, airWind, windAt, windWork } from '../world/wind.js';
import { buzz, feedback, playSound } from '../ui/feedback.js';
import { refresh } from '../ui/instruments.js';
import * as T from 'three';
import { pilotFlightInput } from '../ui/joystick.js';
import { placeMap } from '../world/harbors.js';
import { beforeP, beforeQ, contact, terrainAt } from '../world/collision.js';
import { rescue } from '../models/parachutist.js';
import { beginImpact } from '../effects/impact.js';
import { Autopilot } from './autopilot.js';
import { autopilotElevation } from './autopilot-world.js';
import { sampleAct } from '../club/shared/stunts.js';
import { challenge } from '../state/challenge.js';
import { CRUISE as cruise, nextAirspeed, stepFlight, updateThrottle } from '../club/shared/flight.js';
import { clubActive } from '../club/client/mode.js';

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
  if (clubActive() || !airborne() || flightState.grounded || (!automatic && flightState.mode === 'autopilot')) return;
  const continuingShow = automatic && flightState.mode === 'auto';
  captureAttitude();
  origin.copy(rig.position);
  actDrift.set(0, 0, 0);
  flightState.startPitch = continuingShow ? 0 : flightState.pitch;
  flightState.startBank = continuingShow ? 0 : flightState.bank;
  flightState.startHeading = flightState.heading;
  if (automatic) {
    showAltitude = origin.y;
    previewDelay = 0;
    if (!continuingShow) showClimb = 0;
  }
  if (!automatic) {
    feedback(names[i]);
    playSound('stunt');
    buzz(15);
  }
  flightState.act = i;
  flightState.tAct = 0;
  flightState.mode = automatic ? 'auto' : 'stunt';
  refresh();
}

function takeControl() {
  if (clubActive() || !airborne() || flightState.mode === 'manual') return;
  captureAttitude();
  flightState.rollRate = flightState.pitchRate = 0;
  flightState.mode = 'manual';
  refresh();
}

const autopilot = new Autopilot();
const previousManualPose = new T.Euler(0, 0, 0, 'YZX');
let manualSampleTime = -Infinity;

function engageAutopilot() {
  if (clubActive() || !flightState.playing || !airborne() || flightState.grounded) return;
  captureAttitude();
  let angularVelocity;
  if (flightState.mode === 'manual' && manualSampleTime === flightState.clock) {
    // Carry the actual airframe motion across the mode change. At a nearly
    // vertical attitude the yaw/roll Euler channels cannot be measured reliably.
    const { heading, pitch, bank } = flightState;
    const vertical = Math.abs(Math.cos(pitch)) < .12;
    angularVelocity = {
      yaw: vertical ? 0 : clamp(angle(heading - previousManualPose.y) / lastFlightDt, -2.4, 2.4),
      pitch: clamp(angle(pitch - previousManualPose.z) / lastFlightDt, -.95, .95),
      roll: vertical ? 0 : clamp(angle(bank - previousManualPose.x) / lastFlightDt, -1.85, 1.85),
    };
  }
  autopilot.engage(rig.position, flightState.heading, angularVelocity);
  navigationState.arrived = null;
  flightState.mode = 'autopilot';
  refresh();
}

function flyAutopilot(dt) {
  autopilot.step(flightState, rig.position, flightState.airspeed, airWind, dt,
    navigationState.destination, autopilotElevation);
  navigationState.arrived = autopilot.arrived;
  rig.rotation.set(flightState.bank, flightState.heading, flightState.pitch, 'YZX');
  forwardVec.copy(forward).applyQuaternion(rig.quaternion);
  rig.position.addScaledVector(forwardVec, flightState.airspeed * dt).addScaledVector(airWind, dt);
}

const actPose = {}, previewPose = {};
const showCruiseAltitude = 33;
let showAltitude = showCruiseAltitude,
  showClimb = 0,
  previewDelay = 0,
  previewAltitude = showCruiseAltitude;

function showClearance(pace) {
  const interval = .45;
  let act = flightState.act,
    time = flightState.tAct,
    x = origin.x + actDrift.x,
    z = origin.z + actDrift.z,
    y = 0,
    cos = Math.cos(flightState.startHeading),
    sin = Math.sin(flightState.startHeading),
    altitude = showCruiseAltitude;

  // Sample the coming manoeuvres, including the reversal and rise of the half loop.
  for (let ahead = 0; ahead <= 26; ahead += interval) {
    while (time > durations[act]) {
      sampleAct(act, 1, cruise, previewPose);
      x += previewPose.x * cos + previewPose.z * sin;
      z += previewPose.z * cos - previewPose.x * sin;
      y += previewPose.y;
      time -= durations[act];
      if (act === 3) {
        cos = -cos;
        sin = -sin;
      }
      act = (act + 1) % durations.length;
    }
    sampleAct(act, time / durations[act], cruise, previewPose);
    const px = x + previewPose.x * cos + previewPose.z * sin + airWind.x * ahead,
      pz = z + previewPose.z * cos - previewPose.x * sin + airWind.z * ahead,
      margin = 8 + ahead * .38,
      terrain = Math.max(
        terrainAt(px, pz, true),
        terrainAt(px - margin, pz, true),
        terrainAt(px + margin, pz, true),
        terrainAt(px, pz - margin, true),
        terrainAt(px, pz + margin, true),
      );
    altitude = Math.max(altitude, terrain + 12 - y - previewPose.y - Math.max(0, ahead - .65) * 4.4 * pace);
    time += interval * pace;
  }
  return altitude;
}

function guideShow(dt) {
  const pace = Math.max(flightState.airspeed / cruise, flightState.mult);
  previewDelay -= dt;
  if (previewDelay <= 0) {
    previewDelay = .18;
    previewAltitude = showClearance(pace);
  }
  const climb = clamp((previewAltitude - showAltitude) * 1.25, -4.8, 11.8 * pace);
  showClimb = damp(showClimb, climb, 2, dt);
  showAltitude += showClimb * dt;
}

function poseAct() {
  const automatic = flightState.mode === 'auto',
    u = flightState.tAct / durations[flightState.act],
    residual = 1 - smooth(u / 0.16);
  sampleAct(flightState.act, u, cruise, actPose);
  const { x, y, z, roll, tilt, yaw } = actPose;
  const pitch = flightState.startPitch * residual + tilt,
    climbPitch = automatic ? Math.atan2(showClimb * Math.cos(tilt), flightState.airspeed) : 0;
  rig.position.set(
    origin.x + x * Math.cos(flightState.startHeading) + z * Math.sin(flightState.startHeading),
    (automatic ? showAltitude : origin.y) + y,
    origin.z - x * Math.sin(flightState.startHeading) + z * Math.cos(flightState.startHeading),
  );
  rig.rotation.set(flightState.startBank * residual + roll, flightState.startHeading + yaw, pitch + climbPitch, 'YZX');
}

// The jet's local axes are +X forward, +Y up and +Z starboard.
// Stick deflection controls angular rate. Recentring damps the rates,
// while an established bank continues to redirect the flight path.
const manualState = {};

function flyWithStick(dt, input, time) {
  const { x, y, z } = rig.position;
  const { heading, pitch, bank, rollRate, pitchRate, mult, airspeed, grounded, gear, gearDown } = flightState;
  Object.assign(manualState, { x, y, z, q: rig.quaternion.toArray(), heading, pitch, roll: bank,
    rollRate, pitchRate, mult, speed: airspeed, grounded, gear, gearDown });
  const result = stepFlight(manualState, input, dt, time, { wrapPosition: false });
  rig.position.set(manualState.x, manualState.y, manualState.z);
  rig.quaternion.fromArray(manualState.q);
  Object.assign(flightState, { heading: manualState.heading, pitch: manualState.pitch, bank: manualState.roll,
    rollRate: manualState.rollRate, pitchRate: manualState.pitchRate, airspeed: manualState.speed,
    mult: manualState.mult, grounded: manualState.grounded, gear: manualState.gear, gearDown: manualState.gearDown });
  return result;
}

function followAct(dt, time) {
  flightState.tAct = time;
  actDrift.addScaledVector(airWind, dt);
  if (flightState.mode === 'auto') guideShow(dt);
  poseAct();
  rig.position.add(actDrift);
}

function updateFlight(dt) {
  const old = flightOld.copy(rig.position), input = pilotFlightInput();
  const time = challenge.status === 'active' && challenge.timed ? challenge.elapsed : flightState.clock;
  let result;
  windAt(old.x, old.y, old.z, time, airWind);
  if (flightState.mode !== 'manual') {
    flightState.mult = updateThrottle(flightState.mult, input.boost && !input.brake, dt);
    const front = airflow.copy(forward).applyQuaternion(rig.quaternion);
    flightState.airspeed = nextAirspeed(flightState.airspeed, flightState.mult, front.y, dt, input.brake);
  }
  if (flightState.mode === 'manual') {
    previousManualPose.setFromQuaternion(rig.quaternion);
    manualSampleTime = flightState.clock;
    result = flyWithStick(dt, input, time);
  } else if (flightState.mode === 'autopilot') {
    flyAutopilot(dt);
  } else {
    const duration = durations[flightState.act],
      time = flightState.tAct + (dt * flightState.airspeed) / cruise;
    if (time < duration) followAct(dt, time);
    else if (flightState.mode === 'auto') {
      // Carry the remainder into the next act so single-frame speed does not drop at the join.
      const remaining = time - duration,
        remainingDt = (remaining * cruise) / flightState.airspeed;
      followAct(dt - remainingDt, duration);
      beginAct((flightState.act + 1) % names.length, true);
      if (remaining > 0) followAct(remainingDt, remaining);
    } else {
      followAct(dt, duration);
      takeControl();
    }
  }
  if (dt > 0) {
    velocity.subVectors(rig.position, old).multiplyScalar(1 / dt);
    flightState.actualSpeed = flightState.airspeed;
    lastFlightDt = dt;
  }
  fire.visible = input.boost && !input.brake && flightState.mult > 1.08;
  fire.scale.x = 0.42 + (flightState.mult - 1) * (1.28 + 0.1 * Math.sin(flightState.clock * 29));
  return result;
}

let lastFlightDt = 1 / 60;

const flightOld = V(),
  airflow = V(),
  glideUp = V(),
  glideTangent = V(),
  glideDirection = V(),
  glideTarget = new T.Quaternion(),
  increment = new T.Quaternion();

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
  engageAutopilot,
  glideDirection,
  increment,
  lastFlightDt,
  takeControl,
  updateFlight,
};

import { freeJetVelocity } from './flight-context.js';
