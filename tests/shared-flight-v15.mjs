import assert from 'node:assert/strict';
import test from 'node:test';
import { CRUISE, createFlightState, createGroundFlight, NEUTRAL_INPUT, stepFlight } from '../src/club/shared/flight.js';
import { AIRPORT, HANGAR_START } from '../src/club/shared/airport.js';
import { staticCoverContact } from '../src/club/shared/cover.js';
import { OBSERVATORY_MEADOW } from '../src/club/shared/observatory.js';
import { qEuler } from '../src/club/shared/math.js';
import { RunwayFlight } from '../src/simulation/runway-flight.js';

const dt = 1 / 60, kmh = 28.8;

test('level flight approaches the V15 speed targets with bounded thrust and braking', () => {
  const aircraft = createFlightState(80, 85, 235, 0);
  assert.equal(Math.round(CRUISE * kmh), 400);
  aircraft.speed = 300 / kmh;
  const before = aircraft.speed;
  stepFlight(aircraft, NEUTRAL_INPUT, dt, 0);
  assert.ok(Math.abs((aircraft.speed - before) * 8 / dt - 4) < 1e-7);
  aircraft.speed = CRUISE;
  let reached700;
  for (let frame = 1; frame <= 720; frame++) {
    const prior = aircraft.speed;
    stepFlight(aircraft, { ...NEUTRAL_INPUT, boost: true }, dt, frame * dt);
    assert.ok((aircraft.speed - prior) * 8 / dt <= 12 + 1e-7);
    if (!reached700 && aircraft.speed * kmh >= 700) reached700 = frame * dt;
  }
  assert.ok(reached700 >= 7.5 && reached700 <= 8.5, String(reached700));
  assert.ok(aircraft.speed * kmh > 717 && aircraft.speed * kmh <= 720);
  const fast = aircraft.speed;
  stepFlight(aircraft, { ...NEUTRAL_INPUT, boost: true, brake: true }, dt, 12 + dt);
  assert.ok(Math.abs((aircraft.speed - fast) * 8 / dt + 8) < 1e-7);
});

test('a runway launch reaches rotation in eight to nine seconds and carries speed into the climb', () => {
  const lesson = new RunwayFlight('takeoff', { wind: false });
  const start = lesson.pose.x;
  while (lesson.phase === 'taxi' && lesson.elapsed < 10) lesson.step(dt, { boost: true, pitch: 1 });
  assert.equal(lesson.phase, 'climb');
  assert.ok(lesson.elapsed >= 8 && lesson.elapsed <= 9, String(lesson.elapsed));
  const distance = (lesson.pose.x - start) * 8;
  assert.ok(distance >= 400 && distance <= 600, String(distance));
  const launchSpeed = lesson.pose.speed;
  assert.ok(Math.abs(launchSpeed * kmh - 285) < 3);
  lesson.step(dt, { boost: true });
  assert.ok(Math.abs(lesson.pose.speed - launchSpeed) <= 12 * dt / 8 + 1e-8);
  assert.ok(lesson.pose.y > AIRPORT.deck + AIRPORT.clearance);
});

test('the shared airframe can taxi out of the hangar, steer both ways and stop on the apron', () => {
  const { x, z, heading } = HANGAR_START;
  const plane = createGroundFlight(x, z, heading);
  assert.equal(plane.speed, 0);
  assert.equal(plane.y, AIRPORT.deck + AIRPORT.clearance);
  assert.equal(staticCoverContact(plane, { ...plane, z: z - 15 }), null);
  assert.equal(staticCoverContact(plane, { ...plane, z: z + 10 }).id, 'airport-hangar');
  const run = (seconds, input) => {
    for (let i = 0; i < seconds * 60; i++) assert.equal(stepFlight(plane, input, dt, 0).groundImpact, null);
  };
  run(14, { boost: true });
  assert.ok(plane.z < AIRPORT.z + 43);
  assert.ok(plane.speed * kmh <= 25.0001);
  assert.equal(plane.gear, 1);
  run(.5, { boost: true, roll: -1 });
  assert.ok(plane.heading > heading);
  run(1, { boost: true, roll: 1 });
  assert.ok(plane.heading < heading);
  run(2, { brake: true });
  assert.equal(plane.speed, 0);
});

test('automatic gear retracts on a climb and a low meadow approach deploys, touches down and stops', () => {
  const climbing = createFlightState(AIRPORT.x, AIRPORT.deck + AIRPORT.clearance + 7, AIRPORT.z, 0);
  Object.assign(climbing, { q: qEuler(0, 0, .10), gearDown: true, gear: 1 });
  for (let frame = 0; frame < 70; frame++) stepFlight(climbing, NEUTRAL_INPUT, dt, frame * dt);
  assert.equal(climbing.gear, 0);
  const { x, z, angle, height } = OBSERVATORY_MEADOW;
  const heading = -angle, approachPitch = -.03;
  const plane = createFlightState(x - 125 * Math.cos(angle), height + AIRPORT.clearance - 85 * approachPitch,
    z - 125 * Math.sin(angle), heading);
  plane.q = qEuler(0, heading, approachPitch);
  plane.pitch = approachPitch;
  plane.speed = 287 / kmh;
  let hit;
  for (let frame = 0; frame < 630 && !hit; frame++) {
    const desired = plane.y - height - AIRPORT.clearance < .24 ? -.013 : approachPitch;
    const pitch = (desired - plane.pitch) * 15 - plane.pitchRate * .6;
    hit = stepFlight(plane, { brake: true, pitch }, dt, frame * dt, { wind: false }).touchdown;
  }
  assert.ok(hit);
  assert.equal(hit.runway, false);
  assert.equal(hit.reason, '');
  assert.equal(plane.gear, 1);
  assert.equal(plane.grounded, true);
  for (let frame = 0; frame < 940; frame++) {
    assert.equal(stepFlight(plane, { brake: true }, dt, frame * dt, { wind: false }).groundImpact, null);
  }
  assert.equal(plane.speed, 0);

  const sea = createFlightState(80, AIRPORT.clearance + .04, 235, 0);
  sea.q = qEuler(0, 0, -.03);
  sea.speed = 287 / kmh;
  for (let frame = 0; frame < 25; frame++) stepFlight(sea, { brake: true }, dt, frame * dt, { wind: false });
  assert.equal(sea.gear, 0);
  assert.equal(sea.grounded, false);
});
