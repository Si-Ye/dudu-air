import assert from 'node:assert/strict';
import test from 'node:test';
import { PracticeDuel, DUEL_PLAYER, DUEL_OPPONENT } from '../src/club/shared/practice-duel.js';
import { createFlightState, NEUTRAL_INPUT } from '../src/club/shared/flight.js';
import { TICK_HZ } from '../src/club/shared/protocol.js';

const player = (snapshot, id = DUEL_PLAYER) => snapshot.players.find(item => item.id === id);
const emptyScore = { red: 0, blue: 0 };

test('team practice fields both complete formations and both teams fight in the shared match', () => {
  for (const size of [2, 5]) {
    const duel = new PracticeDuel({ name: '编队长' }, 4, 'standard', size);
    const start = duel.snapshot();
    assert.equal(duel.room.teamSize, size);
    assert.equal(start.players.length, size * 2);
    assert.equal(start.players.filter(item => item.team === 'red').length, size);
    assert.equal(new Set(start.players.map(item => item.name)).size, size * 2);
    assert.ok(start.players.every(item => item.alive && item.flare === 3));
    const fired = new Set();
    const successful = new Set();
    const teams = new Map(start.players.map(item => [item.id, item.team]));
    for (let i = 0; i < TICK_HZ * 32; i++) {
      const frame = duel.step(NEUTRAL_INPUT);
      for (const event of duel.takeEvents()) {
        if (i < TICK_HZ * 3) assert.notEqual(event.reason, 'collision', 'formation spawns clear of friendly aircraft');
        if (event.kind === 'gun' || event.kind === 'missile') fired.add(teams.get(event.playerId));
        if (event.kind === 'hit' && event.sourceId && event.weapon !== 'collision') successful.add(teams.get(event.sourceId));
      }
      assert.equal(frame.players.length, size * 2);
    }
    assert.deepEqual(fired, new Set(['red', 'blue']));
    assert.ok(successful.has('blue'), 'enemy bots can hit planes in the normal round');
    const red = duel.match.players.get('practice-red-1');
    const blue = duel.match.players.get('practice-blue-0');
    const { x, z } = duel.match.zone;
    red.flight = createFlightState(x - 25, 60, z - 31, 0);
    blue.flight = createFlightState(x + 16, 60, z - 31, 0);
    blue.flare = 0;
    blue.alive = red.alive = true;
    red.protectionUntil = blue.protectionUntil = 0;
    for (let i = 0; i < 120; i++) {
      duel.step(NEUTRAL_INPUT);
      for (const event of duel.takeEvents()) {
        if (event.kind === 'hit' && event.sourceId === red.member.id && event.targetId === blue.member.id &&
            event.weapon !== 'collision') successful.add('red');
      }
    }
    assert.ok(successful.has('red'), 'a friendly bot can hit its pursued enemy');
  }
});

function approach(level, distance, heading = 0) {
  const duel = new PracticeDuel({}, 1, level);
  const { x, z } = duel.match.zone;
  const instructor = duel.match.players.get(DUEL_OPPONENT);
  const pilot = duel.match.players.get(DUEL_PLAYER);
  instructor.flight = createFlightState(x - 25, 54, z, 0);
  pilot.flight = createFlightState(x - 25 + distance, 54, z, heading);
  instructor.protectionUntil = pilot.protectionUntil = 0;
  return { duel, instructor, pilot };
}

test('practice starts two protected aircraft and a restart starts a fresh round', () => {
  const duel = new PracticeDuel({ name: '试飞员', liveryId: 'mint' }, 7);
  const initial = duel.snapshot();
  assert.equal(duel.room.settings.zone, 'open-water');
  assert.equal(duel.room.settings.killTarget, 3);
  assert.equal(initial.roundId, 7);
  assert.equal(duel.difficulty, 'standard');
  assert.deepEqual(initial.score, emptyScore);
  assert.deepEqual(initial.players.map(({ name, alive, hp }) => [name, alive, hp]),
    [['试飞员', true, 100], ['教练机', true, 100]]);
  assert.ok(initial.players.every(item => item.protectionUntil > duel.time));
  assert.deepEqual(initial.weaponCapacity, { missile: 2, flare: 3 });
  for (const aircraft of initial.players) {
    assert.equal(aircraft.flare, 3);
    assert.deepEqual(aircraft.missileMounts, [true, true]);
  }
  for (let i = 0; i < TICK_HZ * 3; i++) duel.step({ ...NEUTRAL_INPUT, lock: true, gun: true });
  const restarted = new PracticeDuel({ name: '试飞员' }, 8).snapshot();
  assert.equal(restarted.roundId, 8);
  assert.deepEqual(restarted.score, emptyScore);
  assert.equal(restarted.tick, 0);
  assert.deepEqual(restarted.projectiles, []);
  assert.deepEqual(restarted.players.map(({ x, y, z, heading }) => [x, y, z, heading]),
    initial.players.map(({ x, y, z, heading }) => [x, y, z, heading]));
});

test('a practice pilot can use both launch rails at once and refills one missile every three seconds', () => {
  const { duel } = approach('beginner', 60);
  const spent = player(duel.step({ ...NEUTRAL_INPUT, missile: 2, flare: 3 }));
  const launches = duel.takeEvents().filter(event => event.kind === 'missile' && event.playerId === DUEL_PLAYER);
  assert.deepEqual(launches.map(event => event.station), ['left', 'right']);
  assert.deepEqual(spent.missileMountReadyAt.map(deadline => Math.round(deadline - duel.time)), [3000, 6000]);
  assert.deepEqual(spent.missileMounts, [false, false]);
  assert.equal(spent.flare, 0);
  for (let i = 0; i < TICK_HZ * 3 - 1; i++) duel.step(NEUTRAL_INPUT);
  assert.deepEqual(player(duel.snapshot()).missileMounts, [false, false]);
  assert.deepEqual(player(duel.step(NEUTRAL_INPUT)).missileMounts, [true, false]);
  for (let i = 0; i < TICK_HZ * 3; i++) duel.step(NEUTRAL_INPUT);
  assert.deepEqual(player(duel.snapshot()).missileMounts, [true, true]);
  assert.equal(player(duel.snapshot()).flare, 0);
});

test('the three instructors take visibly different amounts of time to turn back after the same crossing', () => {
  const levels = ['beginner', 'standard', 'ace'];
  const returning = levels.map(level => {
    const { duel, instructor, pilot } = approach(level, 26, Math.PI);
    assert.equal(duel.difficulty, level);
    duel.time = 4000;
    assert.ok(duel.instructorInput(instructor, pilot).pitch > 0, 'all three initially break away');
    pilot.flight.x += 25;
    return [1800, 2800, 3900].map(elapsed => {
      duel.time = 4000 + elapsed;
      return duel.instructorInput(instructor, pilot).pitch <= 0;
    });
  });
  assert.deepEqual(returning, [[false, false, true], [false, true, true], [true, true, true]]);
  assert.equal(new PracticeDuel({}, 1, 'constructor').difficulty, 'standard');
});

test('the same approach produces short beginner bursts, standard missile pressure and earlier ace fire', () => {
  const attacks = (level, distance) => {
    const { duel } = approach(level, distance);
    const shots = [];
    for (let i = 0; i < TICK_HZ * 2; i++) {
      duel.step(NEUTRAL_INPUT);
      for (const event of duel.takeEvents()) {
        if (event.playerId === DUEL_OPPONENT && ['gun', 'missile'].includes(event.kind)) shots.push(event);
      }
    }
    return shots;
  };
  const beginner = attacks('beginner', 34);
  assert.ok(beginner.length > 0 && beginner.every(shot => shot.kind === 'gun'));
  assert.ok(beginner.length < attacks('standard', 34).filter(shot => shot.kind === 'gun').length);
  const standard = attacks('standard', 50);
  const ace = attacks('ace', 50);
  assert.equal(standard[0]?.kind, 'missile');
  assert.equal(ace[0]?.kind, 'gun');
  assert.ok(ace[0].serverTime < standard[0].serverTime);
});

test('the instructor maneuvers, scores through combat, and completes a first-to-three practice round', () => {
  const duel = new PracticeDuel({});
  let instructorHit = false, instructorKill = false, humanRespawn = false, instructorTurned = false;
  let snapshot = duel.snapshot(), priorLife = player(snapshot).lifeId;
  const initialHeading = player(snapshot, DUEL_OPPONENT).heading;
  for (let i = 0; i < TICK_HZ * 240 && duel.room.phase === 'playing'; i++) {
    snapshot = duel.step(NEUTRAL_INPUT);
    const instructor = player(snapshot, DUEL_OPPONENT);
    if (Math.cos(instructor.heading - initialHeading) < .8) instructorTurned = true;
    for (const event of duel.takeEvents()) {
      if (event.kind === 'hit' && event.sourceId === DUEL_OPPONENT && event.targetId === DUEL_PLAYER) instructorHit = true;
      if (event.kind === 'death' && event.killerId === DUEL_OPPONENT && ['bullet', 'missile'].includes(event.reason)) instructorKill = true;
      if (event.kind === 'respawn' && event.playerId === DUEL_PLAYER) {
        assert.ok(event.lifeId > priorLife);
        priorLife = event.lifeId;
        humanRespawn = true;
      }
    }
  }
  assert.ok(instructorTurned, 'the opponent changes heading through flight inputs');
  assert.ok(instructorHit, 'the opponent earns points with actual weapons');
  assert.ok(instructorKill, 'at least one point comes from a real weapon defeat');
  assert.ok(humanRespawn, 'a human pilot who loses a life can re-enter before the target score');
  assert.equal(duel.room.phase, 'results');
  assert.equal(duel.room.result.score.blue, 3);
  assert.ok(duel.room.result.score.red < 3);
  assert.equal(duel.room.result.reason, 'target');
  const tick = snapshot.tick;
  assert.equal(duel.step(NEUTRAL_INPUT).tick, tick, 'the result freezes the round');
});
