import { AIRPORT, AIRPORT_WHEELS, airportPavementAt, airportRunwayAt } from './airport.js';
import { staticCoverContact } from './cover.js';
import { GROUND } from './flight-tuning.js';
import { basis, clamp, qEuler } from './math.js';
import { displacement, localAirport, terrainHeight } from './world.js';

const gradeLimit = .055;

function surfaceAt(x, z) {
  const local = localAirport(x, z);
  const paved = airportPavementAt(local.x, local.z);
  return { height: paved || terrainHeight(x, z), paved, runway: airportRunwayAt(local.x, local.z) };
}

function runoutIsClear(x, z, heading, speed, runway) {
  const dx = Math.cos(heading), dz = -Math.sin(heading);
  const length = speed ** 2 / (2 * GROUND.brake) + 5;
  const steps = Math.ceil(length / 4), stride = length / steps;
  const centre = [];
  for (const lateral of [0, -5, 5]) {
    const sx = x - lateral * dz, sz = z + lateral * dx;
    const start = surfaceAt(sx, sz);
    let height = start.height;
    for (let index = 0; index <= steps; index++) {
      const next = surfaceAt(sx + dx * stride * index, sz + dz * stride * index);
      if (next.height <= .1 || (runway && !next.runway) || Math.abs(next.height - height) > stride * gradeLimit) return false;
      if (lateral && Math.abs(next.height - centre[index]) > Math.abs(lateral) * gradeLimit) return false;
      if (!lateral) centre.push(next.height);
      height = next.height;
    }
    if (staticCoverContact({ x: sx, y: start.height + AIRPORT.clearance, z: sz },
      { x: sx + dx * length, y: height + AIRPORT.clearance, z: sz + dz * length })) return false;
  }
  return true;
}

function landingRunout(x, z, heading, speed, runway) {
  if (!runway) return runoutIsClear(x, z, heading, speed, false);
  // Allow for the front wheel straightening a small crab angle after touchdown.
  const centre = Math.cos(heading) > 0 ? 0 : Math.PI * Math.sign(heading);
  const difference = heading - centre;
  const seconds = Math.abs(difference) / .15;
  const rolling = speed - GROUND.brake * seconds;
  const arc = (speed + rolling) * .5 * seconds;
  const midway = centre + difference / 2;
  if (Math.abs(localAirport(x, z).z) > AIRPORT.halfWidth - 5) return false;
  return runoutIsClear(x + arc * Math.cos(midway), z - arc * Math.sin(midway), centre, rolling, true);
}

function approachIsClear(state, axes, runwayOnly) {
  const horizontal = Math.hypot(axes.dx, axes.dz);
  if (horizontal < .5) return false;
  const dx = axes.dx / horizontal, dz = axes.dz / horizontal, slope = axes.dy / horizontal;
  for (let distance = 6; distance <= 240; distance += 6) {
    const x = state.x + dx * distance, z = state.z + dz * distance;
    const surface = surfaceAt(x, z);
    const height = state.y - AIRPORT.clearance + distance * slope;
    if (height > surface.height + .35) continue;
    const heading = surface.runway ? (dx > 0 ? 0 : Math.PI) : state.heading;
    return surface.height > .1 && (!runwayOnly || surface.runway) &&
      (!surface.runway || Math.abs(dx) > .91) &&
      runoutIsClear(x, z, heading, Math.min(state.speed, GROUND.touchdownMax), surface.runway);
  }
  return false;
}

export function stepLandingGear(state, dt, runwayOnly) {
  const axes = basis(state.q);
  if (state.gearDown && axes.dy > .025) {
    const clearance = state.y - surfaceAt(state.x, state.z).height - AIRPORT.clearance;
    if (clearance >= GROUND.gearRetractionHeight) state.gearDown = false;
  } else if (!state.gearDown && axes.dy < -.018 && state.speed <= GROUND.approachSpeed) {
    const clearance = state.y - surfaceAt(state.x, state.z).height - AIRPORT.clearance;
    if (clearance <= GROUND.gearExtensionHeight) state.gearDown = approachIsClear(state, axes, runwayOnly);
  }
  state.gear = clamp((state.gear ?? 0) + (state.gearDown ? dt : -dt) / GROUND.gearTravel, 0, 1);
}

function wheelPoint(pose, wheel, axes) {
  const y = -AIRPORT.clearance;
  return {
    x: pose.x + wheel.x * axes.dx + y * axes.ux + wheel.z * axes.rx,
    y: pose.y + wheel.x * axes.dy + y * axes.uy + wheel.z * axes.ry,
    z: pose.z + wheel.x * axes.dz + y * axes.uz + wheel.z * axes.rz,
  };
}

export function wheelContact(from, to, dt, gear, runwayOnly = false) {
  if (Math.min(from.y, to.y) > Math.max(surfaceAt(from.x, from.z).height, surfaceAt(to.x, to.z).height) + 3) return null;
  const startAxes = basis(from.q), endAxes = basis(to.q);
  let nearest = null;
  for (const wheel of AIRPORT_WHEELS) {
    const a = wheelPoint(from, wheel, startAxes), b = wheelPoint(to, wheel, endAxes);
    const end = surfaceAt(b.x, b.z);
    if (end.height <= .1 || (runwayOnly && !end.runway)) continue;
    const above = a.y - surfaceAt(a.x, a.z).height, below = b.y - end.height;
    if (above < -.002 || below > 0 || below >= above) continue;
    const t = clamp(above / (above - below), 0, 1);
    if (nearest && t >= nearest.t) continue;
    const movement = displacement(from, to);
    const x = from.x + movement.x * t, z = from.z + movement.z * t;
    const sink = (from.y - to.y) / dt;
    const surface = surfaceAt(x, z);
    const reason = gear < .96 ? 'gear'
      : Math.abs(to.roll) > .20 ? 'bank'
      : (wheel.nose && to.pitch < -.015) || to.pitch < -.07 ? 'nose'
      : sink > GROUND.touchdownSink ? 'sink'
      : surface.runway && Math.abs(Math.cos(to.heading)) < .975 ? 'heading'
      : to.speed < GROUND.touchdownMin || to.speed > GROUND.touchdownMax ? 'speed'
      : !landingRunout(x, z, to.heading, to.speed, surface.runway) ? 'surface' : '';
    nearest = { t, x, z, y: surface.height, speed: to.speed, sink, runway: surface.runway, reason };
  }
  return nearest;
}

export function settleOnWheels(state, hit) {
  state.x = hit.x;
  state.z = hit.z;
  state.y = hit.y + AIRPORT.clearance;
  state.q = qEuler(0, state.heading, 0);
  state.pitch = state.roll = state.rollRate = state.pitchRate = 0;
  state.grounded = state.gearDown = true;
  state.gear = 1;
}

export function stepGround(state, input, dt, runwayOnly) {
  const initial = surfaceAt(state.x, state.z);
  const aligned = initial.runway && Math.abs(Math.cos(state.heading)) > .955;
  const canAccelerate = aligned || !runwayOnly && !initial.paved &&
    (state.speed > GROUND.taxiSpeed || Boolean(input.boost && input.pitch > .18 &&
      runoutIsClear(state.x, state.z, state.heading, GROUND.rotationSpeed, false)));
  const target = canAccelerate ? GROUND.runwaySpeed : GROUND.taxiSpeed;
  const thrust = canAccelerate
    ? GROUND.runwayAcceleration * Math.max(0, 1 - (state.speed / target) ** 2)
    : GROUND.taxiAcceleration;
  const accel = input.brake ? -GROUND.brake
    : input.boost && state.speed < target ? Math.min(thrust, (target - state.speed) / dt) : -GROUND.rollingDrag;
  state.speed = Math.max(0, state.speed + accel * dt);
  const steering = Math.min(1, state.speed / .65) * (.49 - .34 * clamp((state.speed - .65) / 8, 0, 1));
  state.heading -= (input.roll ?? 0) * steering * dt;
  const x = state.x + Math.cos(state.heading) * state.speed * dt;
  const z = state.z - Math.sin(state.heading) * state.speed * dt;
  const surface = surfaceAt(x, z);
  state.q = qEuler(0, state.heading, 0);
  state.gear = 1;
  state.gearDown = true;
  if (surface.height <= .1 || (runwayOnly && !surface.paved) || Math.abs(surface.height - initial.height) > .32) {
    return { t: 1, x, y: surface.height, z, water: surface.height <= .1, reason: 'surface' };
  }
  state.x = x;
  state.z = z;
  state.y = surface.height + AIRPORT.clearance;
  if (canAccelerate && input.pitch > .18 && state.speed >= GROUND.rotationSpeed) {
    state.grounded = false;
    state.y += .025;
    state.q = qEuler(0, state.heading, .075);
  }
  return null;
}
