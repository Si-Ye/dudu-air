import { basis, clamp, damp, qAxis, qEuler, qMultiply, smooth } from './math.js';
import { MAP_DEPTH, MAP_WIDTH, windComponents, worldDelta } from './world.js';
import { sampleAct, STUNT_DURATIONS } from './stunts.js';

export const CRUISE = 11.8;
export const NEUTRAL_INPUT = Object.freeze({ roll: 0, pitch: 0, yaw: 0, boost: false,
  gun: false, missile: false, flare: false, lock: false, stunt: null });

export const updateThrottle = (mult, boost, dt) => damp(mult, boost ? 1.85 : 1, 2.5, dt);

export function nextAirspeed(speed, mult, noseY, dt) {
  const engineTarget = CRUISE * mult;
  const thrustAndDrag = (0.23 * (engineTarget ** 2 - speed ** 2)) / CRUISE;
  return clamp(speed + (thrustAndDrag - 3.45 * noseY) * dt, CRUISE * 0.36, CRUISE * 2.38);
}

export function rotateManual(state, roll, pitch, dt, yaw = 0) {
  const response = value => value * (0.58 + 0.42 * value * value);
  state.rollRate = damp(state.rollRate, response(roll) * 1.76, 6.8, dt);
  state.pitchRate = damp(state.pitchRate, response(pitch) * 0.83, 5.9, dt);
  let q = qMultiply(state.q, qAxis(1, 0, 0, state.rollRate * dt));
  q = qMultiply(q, qAxis(0, 0, 1, state.pitchRate * dt));
  if (yaw) q = qMultiply(q, qAxis(0, 1, 0, response(yaw) * 0.36 * dt));
  const { dx, dy, dz, ux, uy, uz } = basis(q);
  const x = dy * uz - dz * (uy - 1), y = dz * ux - dx * uz, z = dx * (uy - 1) - dy * ux;
  const magnitude = Math.hypot(x, y, z);
  if (magnitude > 1e-6) {
    q = qMultiply(qAxis(x / magnitude, y / magnitude, z / magnitude, magnitude * 0.18 * dt / state.mult), q);
    const norm = Math.hypot(...q);
    q = q.map(value => value / norm);
  }
  state.q = q;
}

function capture(state) {
  const { dx, dy, dz, uy, ry } = basis(state.q);
  if (Math.hypot(dx, dz) > 0.03) state.heading = Math.atan2(-dz, dx);
  state.pitch = Math.asin(clamp(dy, -1, 1));
  state.roll = Math.atan2(-ry, uy);
}

export function createFlightState(x, y, z, heading) {
  return { x, y, z, heading, pitch: 0, roll: 0, q: qEuler(0, heading, 0), speed: CRUISE,
    mult: 1, rollRate: 0, pitchRate: 0, vx: CRUISE * Math.cos(heading), vy: 0, vz: -CRUISE * Math.sin(heading),
    act: null, stunt: null };
}

function startStunt(state, index) {
  return { index, time: 0, x: state.x, y: state.y, z: state.z,
    heading: state.heading, pitch: state.pitch, roll: state.roll, windX: 0, windZ: 0 };
}

function flyStunt(state, act, wind, dt) {
  const duration = STUNT_DURATIONS[act.index];
  const time = Math.min(duration, act.time + dt * state.speed / CRUISE);
  const progress = time / duration;
  const pose = {};
  sampleAct(act.index, progress, CRUISE, pose);
  const cos = Math.cos(act.heading), sin = Math.sin(act.heading);
  const windX = act.windX + wind.x * dt, windZ = act.windZ + wind.z * dt;
  const residual = 1 - smooth(progress / 0.16);
  state.x = act.x + pose.x * cos + pose.z * sin + windX;
  state.y = act.y + pose.y;
  state.z = act.z + pose.z * cos - pose.x * sin + windZ;
  state.q = qEuler(act.roll * residual + pose.roll, act.heading + pose.yaw, act.pitch * residual + pose.tilt);
  state.act = time < duration ? { ...act, time, windX, windZ } : null;
  state.stunt = state.act?.index ?? null;
  if (!state.act) state.rollRate = state.pitchRate = 0;
}

export function stepFlight(state, input, dt, worldTimeSeconds) {
  const x = state.x, y = state.y, z = state.z;
  const wind = windComponents(x, y, z, worldTimeSeconds);
  state.mult = updateThrottle(state.mult, input.boost, dt);
  state.speed = nextAirspeed(state.speed, state.mult, basis(state.q).dy, dt);
  if (!state.act && Number.isInteger(input.stunt) && input.stunt >= 0 && input.stunt < STUNT_DURATIONS.length) {
    state.act = startStunt(state, input.stunt);
  }
  if (state.act) {
    flyStunt(state, state.act, wind, dt);
  } else {
    rotateManual(state, input.roll ?? 0, input.pitch ?? 0, dt, input.yaw ?? 0);
    const { dx, dy, dz } = basis(state.q);
    state.x += (dx * state.speed + wind.x) * dt;
    state.y += dy * state.speed * dt;
    state.z += (dz * state.speed + wind.z) * dt;
  }
  capture(state);
  state.vx = worldDelta(state.x - x, MAP_WIDTH) / dt;
  state.vy = (state.y - y) / dt;
  state.vz = worldDelta(state.z - z, MAP_DEPTH) / dt;
  state.x = worldDelta(state.x, MAP_WIDTH);
  state.z = worldDelta(state.z, MAP_DEPTH);
}
