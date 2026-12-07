import assert from 'node:assert/strict';
import test from 'node:test';
import { AIRPORT, airportPavementAt, airportRunwayAt } from '../src/club/shared/airport.js';
import { RunwayFlight, touchdown } from '../src/simulation/runway-flight.js';
import { localAirport, MAP_WIDTH, terrainHeight } from '../src/club/shared/world.js';

const dt = 1 / 60;
const neutral = {};

function advance(lesson, input, seconds) {
  for (let i = 0; i < seconds * 60; i++) {
    lesson.step(dt, typeof input === 'function' ? input(lesson) : input);
  }
}

test('the runway and taxi routes use the modeled surface above the island in both map tiles', () => {
  const { x, z, deck, halfLength, halfWidth } = AIRPORT;
  for (const offset of [0, MAP_WIDTH]) {
    assert.deepEqual(localAirport(x + offset, z), { x: 0, z: 0 });
    assert.equal(terrainHeight(x + offset, z), deck);
    assert.equal(terrainHeight(x + offset + halfLength - 1, z + halfWidth - 1), deck);
    assert.equal(terrainHeight(x + offset - halfLength + 1, z - halfWidth + 1), deck);
    assert.ok(terrainHeight(x + offset, z - 21) < deck);
  }
  assert.equal(airportPavementAt(0, 18), deck);
  assert.equal(airportRunwayAt(0, 18), false);
});

test('takeoff starts stationary, accelerates and rotates under input, and finishes beyond the departure gate', () => {
  const lesson = new RunwayFlight('takeoff', { wind: false });
  const start = { ...lesson.pose };
  advance(lesson, neutral, 1);
  assert.deepEqual(lesson.pose, start);
  advance(lesson, { boost: true, pitch: 1 }, 1);
  assert.equal(lesson.phase, 'taxi');
  assert.equal(lesson.pose.y, start.y);
  advance(lesson, { boost: true, pitch: 1 }, 7);
  assert.equal(lesson.phase, 'taxi');
  for (let i = 0; i < 60 && lesson.phase === 'taxi'; i++) lesson.step(dt, { boost: true, pitch: 1 });
  assert.equal(lesson.phase, 'climb');
  assert.ok(lesson.pose.y > start.y);
  advance(lesson, { boost: true }, 24);
  assert.equal(lesson.phase, 'complete');
  assert.ok(lesson.pose.x > AIRPORT.x + AIRPORT.halfLength);
});

test('landing crosses the deck on main wheels, rolls, then stops only with brakes', () => {
  const lesson = new RunwayFlight('landing', { wind: false });
  for (let i = 0; i < 1500 && lesson.phase === 'approach'; i++) lesson.step(dt, neutral);
  assert.equal(lesson.phase, 'rollout');
  assert.ok(lesson.landing.speed > 8);
  assert.ok(lesson.landing.sink * 8 > 0 && lesson.landing.sink * 8 <= 5);
  assert.ok(Math.abs(lesson.landing.offset) < 0.01);
  advance(lesson, neutral, 1);
  assert.equal(lesson.phase, 'rollout');
  advance(lesson, { brake: true }, 16);
  assert.equal(lesson.phase, 'complete');
  assert.equal(lesson.pose.speed, 0);
});

test('touchdown rejects grass, high sink, bank, nose-first and an earlier obstacle', () => {
  const { deck, x, z, clearance } = AIRPORT;
  const from = { x, y: deck + clearance + .003, z, heading: 0, bank: 0, pitch: 0, speed: 10 };
  const to = { ...from, x: x + .17, y: from.y - .007 };
  assert.equal(touchdown(from, to, dt).reason, '');
  assert.equal(touchdown({ ...from, z: z + 13 }, { ...to, z: z + 13 }, dt), null);
  assert.equal(touchdown(from, { ...to, y: from.y - .11 }, dt).reason, 'sink');
  assert.equal(touchdown(from, { ...to, bank: .31 }, dt).reason, 'bank');
  assert.equal(touchdown(from, { ...to, pitch: -.12 }, dt).reason, 'nose');
  const lesson = new RunwayFlight('landing', { wind: false });
  lesson.pose = from;
  lesson.step(dt, { pitch: -1 }, () => ({ t: 0, label: '碰到障碍物' }));
  assert.equal(lesson.phase, 'failed');
  assert.equal(lesson.reason, '碰到障碍物');
});

test('a skipped circuit cannot count as a completion and an approach retry remains practice', () => {
  const lesson = new RunwayFlight('circuit');
  const approach = new RunwayFlight('landing');
  lesson.pose = { ...approach.pose };
  lesson.phase = 'approach';
  advance(lesson, neutral, 24);
  assert.equal(lesson.phase, 'failed');
  assert.match(lesson.reason, /引导门/);
  lesson.restart(true);
  advance(lesson, state => ({ brake: state.phase === 'rollout' }), 36);
  assert.equal(lesson.phase, 'complete');
  assert.equal(lesson.assistedRestart, true);
});
