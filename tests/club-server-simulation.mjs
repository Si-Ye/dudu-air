import assert from 'node:assert/strict';
import test from 'node:test';
import { MAP_DEPTH, MAP_WIDTH, terrainHeight, windComponents } from '../src/club/shared/world.js';
import { OBSERVATORY } from '../src/club/shared/observatory.js';
import { staticCoverContact } from '../src/club/shared/cover.js';
import { aircraftContact } from '../src/club/shared/aircraft-contact.js';
import { createFlightState, NEUTRAL_INPUT, stepFlight } from '../src/club/shared/flight.js';
import { ZONES } from '../src/club/shared/world.js';
import { validateSettings } from '../server/validation.mjs';

test('continuous aircraft contact includes wingtips and wrapped crossings but clears a vertical near miss', () => {
  const pose = (x,y,z) => createFlightState(x,y,z,0);
  for (const origin of [0, MAP_WIDTH / 2]) {
    assert.ok(aircraftContact(pose(origin-12,60,0),pose(origin+12,60,0),pose(origin+12,60,0),pose(origin-12,60,0)));
    assert.ok(!aircraftContact(pose(origin-12,60,0),pose(origin+12,60,0),pose(origin+12,64,0),pose(origin-12,64,0)));
  }
  assert.ok(aircraftContact(pose(0,60,0),pose(0,60,0),pose(0,60,9),pose(0,60,9)));
  assert.ok(!aircraftContact(pose(0,60,0),pose(0,60,0),pose(0,60,10.4),pose(0,60,10.4)));
});

test('a friendly or free-flight collision downs both protected full-health pilots exactly once', async t => {
  for (const mode of ['team','free']) {
    const { a,b,c,place,events,tick,match } = await roomMatch(t,{mode,members:3});
    place(b,65,80,35);
    place(a,-4,65,10);
    place(c,4,65,10,Math.PI);
    tick(10);
    assert.ok(!a.alive && !c.alive && b.alive);
    const deaths=events.filter(e=>e.kind==='death');
    assert.equal(deaths.length,2);
    assert.ok(deaths.every(e=>e.reason==='collision' && e.killerId===null));
    assert.deepEqual(match.score,{red:0,blue:0});
  }
});

test('unlimited rounds accept zero, survive the clock and settle at the kill target', async t => {
  assert.equal(validateSettings({duration:0}).settings.duration,0);
  for (const duration of [-1,'0',1,1801]) assert.throws(()=>validateSettings({duration}));
  const {a,b,match,place,now,advanceTo,tick}=await roomMatch(t,{duration:0,killTarget:1});
  advanceTo(now+86_400_000);
  assert.equal(match.endsAt,null);
  assert.equal(match.result,null);
  place(a,-3,55,0);place(b,3,55,0,Math.PI);
  tick();
  assert.equal(match.result.reason,'target');
});

test('all four zones have varied eight-player respawns with seven seconds of clear forward flight', async () => {
  const {Match}=await import('../server/match.mjs');
  const members=Array.from({length:8},(_,i)=>({id:'seat'+i,name:'seat'+i,team:i%2?'red':'blue',connected:true}));
  for(const [zone,limits] of Object.entries(ZONES)) {
    const match=new Match({zone,mode:'team',duration:0,killTarget:20},members,1000,()=>{});
    for(let round=0;round<5;round++) for(const player of match.players.values()) {
      const previous=player.lastSpawn;
      assert.ok(match.spawn(player,2000+round*1000),zone);
      const f=structuredClone(player.flight);
      assert.ok(Math.hypot(f.x-previous.x,f.z-previous.z)>=13);
      assert.ok(Math.hypot(f.x-limits.x,f.z-limits.z)<limits.radius && f.y<limits.height);
      for(let frame=0;frame<210;frame++) {
        const before={x:f.x,y:f.y,z:f.z};
        stepFlight(f,NEUTRAL_INPUT,1/30,frame/30);
        assert.ok(f.y-terrainHeight(f.x,f.z)>6,zone);
        assert.equal(staticCoverContact(before,f),null,zone);
      }
    }
  }
});

test('one flare charge protects for the full release and expires for late arrivals', async t => {
  let rolls=0;
  const {match,b,now}=await roomMatch(t,{},()=>{rolls++;return .01;});
  const incoming=()=>({...b.flight,targetId:b.member.id,targetLife:b.lifeId,vx:4,vy:0,vz:1});
  match.updateFlare(b,true,now);
  assert.equal(b.flareUntil-now,5400);
  const late=incoming();
  match.projectiles.set('late',late);
  match.updateFlare(b,true,now+5100);
  assert.equal(late.targetId,null);
  assert.equal(b.flareUntil-now,5400);
  match.updateFlare(b,false,now+5200);
  const after=incoming();
  match.projectiles.set('after',after);
  match.updateFlare(b,false,now+5401);
  assert.equal(after.targetId,b.member.id);
  assert.equal(rolls,1);
});

async function roomMatch(t, overrides = {}, random) {
  const { Match, rules } = await import('../server/match.mjs');
  const { createFlightState, NEUTRAL_INPUT } = await import('../src/club/shared/flight.js');
  const events = [];
  const now = 2_000_000;
  const members = ['red', 'blue', 'red'].slice(0, overrides.members ?? 2).map((team, index) =>
    ({ id: 'pilot-' + index, name: 'Pilot ' + index, connected: true, team, appearance: {}, livery: 'classic' }));
  const match = new Match({ mode: 'team', duration: 60, killTarget: 20, zone: 'coast', showWeapons: true, ...overrides },
    members, now, (kind, fields) => events.push({ kind, ...fields }), random);
  const [a, b, c] = match.players.values();
  const place = (player, x, y, z, heading = 0) => { player.flight = createFlightState(x, y, z, heading); };
  let time = now;
  let seq = 0;
  const input = (player, fields) => assert.equal(match.setInput(player.member.id, ++seq, { ...NEUTRAL_INPUT, ...fields }, time), true);
  const tick = (count = 1, between = () => {}) => {
    for (let i = 0; i < count; i++) {
      between(i);
      match.step(time += 1000 / 30);
    }
  };
  const advanceTo = value => match.step(time = value);
  t.after(() => assert.ok([...match.players.values()].every(player => player.flight.q.every(Number.isFinite))));
  return { a, b, c, match, now, rules, events, place, input, tick, advanceTo };
}

test('network flight uses forward X, positive climb and wraps across the map', async () => {
  const { createFlightState, stepFlight } = await import('../src/club/shared/flight.js');
  const edge = MAP_WIDTH / 2;
  const plane = createFlightState(edge - 1, 40, 0, 0);
  for (let i = 0; i < 30; i++) stepFlight(plane, { roll: 0, pitch: 0.5, boost: true }, 1 / 30, i / 30);
  assert.ok(plane.x < 16 - edge && plane.x > -edge);
  assert.ok(plane.y > 41);
  assert.ok(plane.speed > 13 && plane.speed < 18);
  assert.ok(Math.abs(Math.hypot(...plane.q) - 1) < 1e-9);
});

test('a projectile segment detects crossing the world seam and chooses the actual contact time', async () => {
  const { closestContact } = await import('../src/club/shared/world.js');
  const edge = MAP_WIDTH / 2;
  assert.equal(closestContact({ x: edge - 1, y: 20, z: 0 }, { x: 2 - edge, y: 20, z: 0 },
    { x: 1 - edge, y: 20, z: 0 }, { x: 1 - edge, y: 20, z: 0 }, 0.5), 0.5);
  assert.ok(terrainHeight(97, -25) > 10);
  assert.equal(terrainHeight(97 + MAP_WIDTH, -25 - MAP_DEPTH), terrainHeight(97, -25));
});

test('observatory terrain, wind and main physical cover repeat through both world seams', () => {
  const { x, z } = OBSERVATORY;
  const referenceHeight = terrainHeight(x, z);
  assert.ok(referenceHeight > 18);
  assert.equal(terrainHeight(x - MAP_WIDTH, z + MAP_DEPTH), referenceHeight);
  const wind = windComponents(x, 51, z, 70);
  const repeat = windComponents(x - MAP_WIDTH, 51, z + MAP_DEPTH, 70);
  assert.ok(Math.hypot(wind.x - repeat.x, wind.z - repeat.z) < 1e-10);
  const shot = (shiftX, shiftZ, height) => staticCoverContact(
    { x: x - 11 + shiftX, y: height, z: z - 30 + shiftZ },
    { x: x - 11 + shiftX, y: height, z: z + 10 + shiftZ });
  assert.equal(shot(0, 0, 39).id, 'observatory-dome');
  assert.deepEqual(shot(0, 0, 39), shot(MAP_WIDTH, -MAP_DEPTH, 39));
  assert.equal(shot(0, 0, 54), null);
  assert.equal(staticCoverContact(
    { x: x + 3, y: 2.4, z: z + 98 }, { x: x + 3, y: 2.4, z: z + 83 },
  ).id, 'observatory-pier');
  assert.equal(staticCoverContact(
    { x: x - 2, y: .7, z: z + 98 }, { x: x - 2, y: .7, z: z + 92 },
  ).id, 'observatory-workboat');
});

test('team gunfire honors spawn protection, heat and friendly immunity', async t => {
  const { a, b, c, events, place, input, tick, now, match } = await roomMatch(t, { members: 3 });
  place(a, -35, 42, 24);
  place(c, -25, 42, 24);
  place(b, -15, 42, 24);
  tick(85, () => input(a, { gun: true }));
  assert.equal(b.hp, 100);
  assert.equal(c.hp, 100);
  assert.ok(a.protectionUntil < now);
  assert.ok(events.filter(e => e.kind === 'gun').length < 18);
  tick(35);
  tick(20, () => input(a, { gun: true }));
  assert.ok(b.hp < 100);
  assert.equal(c.hp, 100);
  assert.ok(match.projectiles.size < 8);
});

test('enemy tracking takes time and a failed diversion is rolled once per life', async t => {
  let draws = 0;
  const { a, b, c, events, place, input, tick, match } = await roomMatch(t, { members: 3 }, () => { draws++; return 0.999; });
  place(a, -44, 53, 22);
  place(c, -32, 58, 22);
  place(b, 13, 53, 22, Math.PI);
  tick(10, () => input(a, { lock: true }));
  assert.equal(a.lockTargetId, b.member.id);
  assert.ok(a.lockTime > 0 && a.lockTime < 950);
  tick(22, () => input(a, { lock: true }));
  assert.equal(match.snapshot('ROOM', 'playing').players[1].lockedBy[0], a.member.id);
  b.protectionUntil = 0;
  input(a, { lock: true, missile: true });
  input(b, { flare: true });
  tick();
  assert.equal(events.find(e => e.kind === 'missile').targetId, b.member.id);
  assert.equal(events.find(e => e.kind === 'flare').result, 'failure');
  assert.equal(b.flare, 0);
  assert.equal(draws, 1);
  tick(25, i => input(b, { flare: i % 2 === 0 }));
  assert.equal(draws, 1);
  assert.equal(b.hp, 34);
  assert.equal(c.hp, 100);
});

test('flare diverts a tracked projectile only and unlocked launches travel straight', async t => {
  const { a, b, events, place, input, tick, match } = await roomMatch(t, {}, () => 0.1);
  place(a, -34, 47, 22);
  place(b, 2, 47, 22, Math.PI);
  b.protectionUntil = 0;
  input(a, { missile: true });
  tick();
  const free = [...match.projectiles.values()][0];
  assert.equal(free.targetId, null);
  const direction = [free.vx, free.vy, free.vz];
  tick(4, () => input(a, { lock: true }));
  assert.deepEqual([free.vx, free.vy, free.vz], direction);
  assert.equal(events.filter(e => e.kind === 'missile').length, 1);
  // Let the independent missile cooldown expire with both pilots clear of the first projectile.
  place(a, -65, 47, 65);
  place(b, -70, 47, -20);
  tick(125);
  place(a, -36, 47, 22);
  place(b, 14, 47, 22, Math.PI);
  tick(31, () => input(a, { lock: true }));
  input(a, { lock: true, missile: true });
  input(b, { flare: true });
  tick();
  const flare = events.find(e => e.kind === 'flare');
  assert.equal(flare.result, 'success');
  assert.equal(flare.diverted, 1);
  assert.ok([...match.projectiles.values()].every(projectile => projectile.targetId === null));
});

test('an enemy collision batches mutual deaths before resolving the kill target', async t => {
  const { a, b, events, place, tick, match } = await roomMatch(t, { killTarget: 1 });
  place(a, -10, 42, 25);
  place(b, -4, 42, 25, Math.PI);
  a.protectionUntil = b.protectionUntil = 0;
  assert.equal(a.hp, 100);
  assert.equal(b.hp, 100);
  tick(10);
  assert.deepEqual(match.result.score, { red: 1, blue: 1 });
  assert.equal(match.result.winner, 'draw');
  assert.equal(match.result.reason, 'target');
  assert.equal(events.filter(event => event.kind === 'death').length, 2);
  const fixedTick = match.tick;
  tick(300);
  assert.equal(match.tick, fixedTick);
  assert.equal(events.filter(event => event.kind === 'death').length, 2);
});

test('collisions with water and terrain record unscored deaths and respawn resets the life', async t => {
  const { a, b, events, input, place, tick, match, now, advanceTo } = await roomMatch(t);
  input(a, { flare: true });
  tick();
  assert.equal(a.flare, 0);
  place(a, -25, 0.5, 0);
  place(b, 97, 8, -25);
  tick();
  assert.deepEqual(events.filter(e => e.kind === 'death').map(e => e.reason), ['water', 'terrain']);
  assert.deepEqual(match.score, { red: 0, blue: 0 });
  const { respawnAt } = a;
  assert.equal(Math.round(respawnAt - now), 5067);
  assert.equal(respawnAt, events.find(e => e.kind === 'death').respawnAt);
  advanceTo(respawnAt - 1);
  assert.equal(a.alive, false);
  advanceTo(respawnAt);
  assert.equal(a.alive, true);
  assert.equal(a.lifeId, 2);
  assert.equal(a.hp, 100);
  assert.equal(a.flare, 1);
  assert.equal(a.lockTargetId, null);
  assert.ok(a.protectionUntil > respawnAt);
});

test('an enemy recent hit earns a kill on a crash and a second contributor gets an assist', async t => {
  const { a, b, c, events, place, input, tick, match } = await roomMatch(t, { members: 3 });
  place(a, -30, 44, 23);
  place(c, -20, 44, 23);
  place(b, -4, 44, 23);
  b.protectionUntil = 0;
  input(a, { gun: true });
  tick();
  input(a, { gun: false });
  tick(6);
  input(c, { gun: true });
  tick();
  input(c, { gun: false });
  tick(6);
  assert.equal(b.hp, 68);
  place(b, 12, 0.5, 23);
  tick();
  const death = events.find(e => e.kind === 'death');
  assert.equal(death.reason, 'water');
  assert.equal(death.killerId, c.member.id);
  assert.deepEqual(death.assists, [a.member.id]);
  assert.equal(c.stat.kills, 1);
  assert.equal(a.stat.assists, 1);
  assert.deepEqual(match.score, { red: 1, blue: 0 });
});

test('zone grace, time limit and abandonment each end on server time', async t => {
  const { a, b, events, place, tick, match, now, rules, advanceTo } = await roomMatch(t);
  place(a, 180, 70, 24);
  tick();
  const boundary = a.boundaryUntil;
  assert.equal(Math.round(boundary - now), 8033);
  advanceTo(boundary - 1);
  assert.ok(a.alive);
  advanceTo(boundary);
  assert.equal(a.alive, false);
  assert.equal(events.find(e => e.kind === 'death').reason, 'boundary');
  match.remove(b.member.id);
  advanceTo(boundary + 1);
  const endBy = boundary + 1 + rules.emptyTeam;
  advanceTo(endBy - 1);
  assert.equal(match.result, null);
  advanceTo(endBy);
  assert.equal(match.result.reason, 'empty-team');
  const timeout = await roomMatch(t);
  timeout.advanceTo(now + 60_000);
  assert.equal(timeout.match.result.reason, 'time');
  assert.equal(timeout.match.result.winner, 'draw');
});

test('free flight can show weapons without player damage or a time limit', async t => {
  const { a, b, match, events, place, input, tick, advanceTo, now } = await roomMatch(t, { mode: 'free' });
  place(a, -14, 50, 22);
  place(b, 4, 50, 22);
  input(a, { gun: true, missile: true, lock: true });
  tick(20);
  assert.ok(events.some(e => e.kind === 'missile'));
  assert.equal(a.lockTargetId, null);
  assert.equal(b.hp, 100);
  advanceTo(now + 65_000);
  assert.equal(match.result, null);
});

test('authority alternates exact wing stations and reports reloading through respawn', async t => {
  const { a, input, tick, events, match, place, advanceTo } = await roomMatch(t);
  place(a, -45, 44, 25);
  input(a, { gun: true, missile: true });
  tick();
  const launch = events.find(event => event.kind === 'missile');
  const gun = events.find(event => event.kind === 'gun');
  assert.equal(launch.station, 'left');
  assert.equal(gun.station, 'left');
  assert.ok(Math.abs((launch.z - a.flight.z) + 3.25) < .001);
  assert.ok(Math.abs((gun.z - a.flight.z) + 1.62) < .001);
  assert.ok(Math.abs((launch.x - a.flight.x) + 1.51) < .001);
  assert.ok(Math.abs((gun.x - a.flight.x) - .849) < .001);
  let own = match.snapshot('ROOM', 'playing').players[0];
  assert.deepEqual(own.missileMounts, [false, true]);
  assert.equal(own.nextMissileStation, 'right');
  assert.ok(own.missileMountReadyAt[0] > own.missileReadyAt);
  tick(5, () => input(a, { gun: true, missile: false }));
  const rightGun = events.filter(event => event.kind === 'gun').at(-1);
  assert.equal(rightGun.station, 'right');
  input(a, {});
  advanceTo(own.missileReadyAt);
  input(a, { missile: true });
  tick();
  const right = events.filter(event => event.kind === 'missile').at(-1);
  assert.equal(right.station, 'right');
  assert.notEqual(launch.projectileId, right.projectileId);
  assert.ok(Math.abs((right.z - a.flight.z) - 3.25) < .001);
  own = match.snapshot('ROOM', 'playing').players[0];
  assert.deepEqual(own.missileMounts, [false, false]);
  assert.ok(own.missileReadyAt >= own.missileMountReadyAt[0]);
  advanceTo(own.missileMountReadyAt[0]);
  assert.deepEqual(match.snapshot('ROOM', 'playing').players[0].missileMounts, [true, false]);
  place(a, -55, .20, 26);
  tick();
  assert.equal(a.alive, false);
  advanceTo(a.respawnAt);
  assert.deepEqual(match.snapshot('ROOM', 'playing').players[0].missileMounts, [true, true]);
});

test('the swept lighthouse blocks shots and locking while a clear overhead line works', async t => {
  const { a, b, match, place, input, tick, events } = await roomMatch(t);
  place(a, -57, 14.5, -60);
  place(b, -15, 13.97, -60);
  b.protectionUntil = 0;
  tick(10, () => input(a, { lock: true }));
  assert.equal(a.lockTargetId, null);
  place(a, -57, 14.5, -56.75);
  input(a, { missile: true });
  tick(16);
  assert.equal(b.hp, 100);
  assert.ok(events.some(event => event.kind === 'impact' && event.obstacleId === 'coast-lighthouse'));
  place(a, -57, 35, -60);
  place(b, -15, 35, -60);
  tick(31, () => input(a, { lock: true }));
  assert.equal(match.snapshot('ROOM', 'playing').players[0].lockProgress, 1);
  assert.equal(a.lockTargetId, b.member.id);
});

test('arch opening and map repeats use canonical static cover geometry', async () => {
  const { staticCoverContact } = await import('../src/club/shared/cover.js');
  const acrossArch = (x, y, wrap = 0) => staticCoverContact({ x: x + wrap, y, z: 32 }, { x: x + wrap, y, z: 52 });
  assert.equal(acrossArch(-333.1, 5), null);
  assert.equal(acrossArch(-333.1, 13)?.id, 'mesa-arch');
  assert.equal(acrossArch(-343.1, 5)?.id, 'mesa-arch');
  assert.deepEqual(acrossArch(-333.1, 13, MAP_WIDTH), acrossArch(-333.1, 13));
});

test('free flight with effects disabled ignores all weapon and flare inputs', async t => {
  const {a,input,tick,events}=await roomMatch(t,{mode:'free',showWeapons:false});
  input(a,{gun:true,missile:true,flare:true});tick(2);
  assert.equal(a.flare,1);
  assert.ok(!events.some(e=>['gun','missile','flare'].includes(e.kind)));
});
