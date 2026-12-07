import assert from 'node:assert/strict';
import test from 'node:test';
import { AirMelee, MELEE_PLAYER, MELEE_STEP } from '../src/club/shared/air-melee.js';
import { MeleeObserver } from '../src/club/melee-observer.js';
import { createFlightState } from '../src/club/shared/flight.js';
import { rules } from '../src/club/shared/match.js';
import { MAP_DEPTH, MAP_WIDTH, displacement } from '../src/club/shared/world.js';
import { TEAM_WEAPONS } from '../src/club/shared/weapons.js';

function coverage(bots, divisions) {
  const cells = Array(divisions ** 2).fill(0);
  for (const { alive, flight } of bots) if (alive) {
    const column = Math.floor((flight.x / MAP_WIDTH + .5) * divisions);
    const row = Math.floor((flight.z / MAP_DEPTH + .5) * divisions);
    cells[row * divisions + column]++;
  }
  return cells;
}

test('100 independent AI start individually distributed and keep fighting across the map', () => {
  const battle = new AirMelee();
  assert.equal(battle.bots.length, 100);
  assert.equal(battle.player, null);
  assert.ok(coverage(battle.bots, 10).every(count => count === 1));
  for (let i = 0; i < battle.bots.length; i++) for (let j = i + 1; j < battle.bots.length; j++) {
    const { x, z } = displacement(battle.bots[i].flight, battle.bots[j].flight);
    assert.ok(Math.hypot(x, z) > 84);
  }
  const kinds = new Set();
  for (let step = 1; step <= 60 / MELEE_STEP; step++) {
    battle.step();
    for (const event of battle.takeEvents()) kinds.add(event.kind);
    if (step % 300 === 0) {
      const cells = coverage(battle.bots, 5);
      assert.ok(cells.filter(Boolean).length >= 23);
      assert.ok(Math.max(...cells) <= 12);
    }
  }
  assert.ok(kinds.has('missile') && kinds.has('gun') && kinds.has('flare') && kinds.has('respawn'));
  assert.ok(battle.hits > 0 && battle.knockouts > 0);
  assert.ok(battle.bots.some(pilot => pilot.lifeId > 1 && pilot.alive));
});

test('joining the full-map battle uses the practice ammunition, and leaving keeps all AI', () => {
  const battle = new AirMelee();
  const start = { x: -690, y: 150, z: -355, heading: 0 };
  const actor = battle.join(start);
  assert.equal(battle.join(), actor);
  assert.equal(battle.match.weaponRules, TEAM_WEAPONS);
  assert.ok(Math.hypot(actor.flight.x - start.x, actor.flight.z - start.z) < .01);
  assert.equal(battle.match.players.size, 101);
  battle.step({ missile: 2, flare: 3, boost: true, roll: .8, pitch: .5 });
  assert.equal(actor.flare, 0);
  assert.ok(actor.flight.rollRate > 0);
  const ready = actor.missileMountReadyAt;
  assert.ok(Math.abs(ready[0] - battle.time - 3000) < .01);
  assert.ok(Math.abs(ready[1] - ready[0] - 3000) < .01);
  const launches = [...battle.match.projectiles.values()].filter(shot => shot.ownerId === MELEE_PLAYER);
  assert.equal(launches.length, 2);
  assert.ok(launches.every(shot => shot.kind === 'missile' && shot.endsAt === battle.time + rules.missileLife));
  while (battle.time < ready[0]) battle.step();
  assert.equal(ready.filter(deadline => deadline <= battle.time).length, 1);
  assert.equal(actor.lifeId, 1);
  assert.ok(actor.flight.x > start.x + 20);
  battle.watch();
  assert.equal(battle.player, null);
  assert.equal(battle.match.players.size, 100);
  assert.ok([...battle.match.projectiles.values()].every(shot => shot.ownerId !== MELEE_PLAYER));
});

test('the common hit test crosses the world seam and allows same-livery opponents in a free-for-all', () => {
  const { match, bots } = new AirMelee();
  const [pilot, , rival] = bots;
  assert.equal(pilot.member.team, rival.member.team);
  assert.equal(match.opponents(pilot.member, rival.member), true);
  pilot.flight = createFlightState(MAP_WIDTH / 2 - 4, 80, 31, 0);
  rival.flight = createFlightState(-MAP_WIDTH / 2 + 3, 80, 33, 0);
  rival.protectionUntil = 0;
  const time = 4000;
  match.launch(pilot, 'bullet', time);
  const [shot] = match.projectiles.values();
  rival.flight.z = shot.z;
  const previous = new Map(bots.map(bot => [bot.member.id, { ...bot.flight }]));
  const hits = [];
  for (let frame = 0; frame < 6 && !hits.length; frame++) {
    match.stepProjectile(shot, previous, time + frame * MELEE_STEP * 1000, (...hit) => hits.push(hit));
  }
  assert.equal(hits.length, 1);
  assert.equal(hits[0][0], rival);
  assert.equal(hits[0][1], rules.bulletDamage);
  assert.ok(shot.x < -MAP_WIDTH / 2 + 10);
});

test('creative observer turns in the mouse direction, flies level and hovers without input', () => {
  const view = new MeleeObserver();
  view.reset({ x: 0, y: 70, z: 0 });
  view.pointAt({ x: 0, y: 0, z: -1 });
  view.look(100, 100);
  assert.ok(view.direction().x > 0 && view.direction().y < 0);
  const altitude = view.position.y;
  const before = view.position.clone();
  view.move(0, 1, 0, false, .3);
  assert.equal(view.position.y, altitude);
  assert.ok(view.position.distanceTo(before) > 15);
  const hover = view.position.clone();
  view.move(0, 0, 0, false, .5);
  assert.ok(view.position.equals(hover));
  view.move(0, 0, 1, false, .3);
  assert.ok(view.position.y > altitude + 12);
});
