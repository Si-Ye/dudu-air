import { randomInt } from 'node:crypto';
import { basis, clamp } from '../src/club/shared/math.js';
import { createFlightState, NEUTRAL_INPUT, stepFlight } from '../src/club/shared/flight.js';
import { MAX_INPUT_AGE_MS, TICK_HZ } from '../src/club/shared/protocol.js';
import { closestContact, displacement, groundContact, MAP_DEPTH, MAP_WIDTH, terrainHeight, worldDelta, ZONES } from '../src/club/shared/world.js';
import { staticCoverContact } from '../src/club/shared/cover.js';
import { launchCorridor } from '../src/club/shared/spawn.js';
import { aircraftContact } from '../src/club/shared/aircraft-contact.js';
import { CLUB_WEAPONS, FLARE_RELEASE_SECONDS, WEAPON_STATIONS, weaponOrigin } from '../src/club/shared/weapons.js';

export const rules = Object.freeze({
  hp: 100, protection: 3000, respawn: 5000, emptyTeam: 12_000,
  boundaryGrace: 8000, boundaryAltitude: 195, recentDamage: 8000,
  bulletLife: 620, bulletSpeed: 112, bulletRadius: 2.05, bulletDamage: 16,
  missileLife: 3500, missileSpeed: 55, missileRadius: 3, missileDamage: 66,
  lockRange: 67, lockDot: 0.83, threatRange: 100, flareRange: 90, flareChance: 0.8,
});
export const MAX_ROUND_ROSTER = 64;

const dt = 1 / TICK_HZ;
const distance = ({ x, y, z }) => Math.hypot(x, y, z);
const round = (value, scale = 1000) => Math.round(value * scale) / scale;

function movement({ x, y, z, vx, vy, vz }) {
  return { x: round(x), y: round(y), z: round(z), vx: round(vx), vy: round(vy), vz: round(vz) };
}

function flightView(flight) {
  const { heading, pitch, roll, speed, q, mult, rollRate, pitchRate, stunt, act } = flight;
  return { ...movement(flight), heading: round(heading), pitch: round(pitch), roll: round(roll), speed: round(speed),
    q: q.map(value => round(value, 1_000_000)), mult: round(mult), rollRate: round(rollRate), pitchRate: round(pitchRate),
    stunt, act: act && Object.fromEntries(Object.entries(act).map(([name, value]) => [name, round(value)])) };
}

function pos({ x, y, z }) {
  return { x, y, z };
}

function recentDamage(player, now) {
  return [...player.damage.entries()].filter(([, hit]) => now - hit.time <= rules.recentDamage)
    .sort((a, b) => b[1].time - a[1].time || b[1].damage - a[1].damage || a[0].localeCompare(b[0]));
}

export class Match {
  constructor(settings, members, now, emit, random = () => randomInt(1_000_000) / 1_000_000) {
    this.settings = settings;
    this.teamMatch = settings.mode === 'team';
    this.zone = ZONES[settings.zone];
    this.startedAt = now;
    this.simTime = now;
    this.endsAt = this.teamMatch && settings.duration > 0 ? now + settings.duration * 1000 : null;
    this.tick = 0;
    this.score = { red: 0, blue: 0 };
    this.players = new Map();
    this.stats = new Map();
    this.projectiles = new Map();
    this.serial = 0;
    this.emptyUntil = null;
    this.result = null;
    this.emit = emit;
    this.random = random;
    for (const member of members) this.add(member, now);
  }

  add(member, now) {
    const stat = { id: member.id, name: member.name, team: member.team, kills: 0, deaths: 0, assists: 0 };
    const player = { member, stat, ack: 0, lifeId: 0 };
    this.players.set(member.id, player);
    this.stats.set(member.id, stat);
    this.spawn(player, now);
    return player;
  }

  remove(id) {
    this.players.delete(id);
    // Free flight has no scoreboard. Team rounds retain departed pilots for their results.
    if (!this.teamMatch) this.stats.delete(id);
    for (const [key, projectile] of this.projectiles) {
      if (projectile.ownerId === id) this.projectiles.delete(key);
      else if (projectile.targetId === id) projectile.targetId = null;
    }
  }

  neutralize(id) {
    const player = this.players.get(id);
    if (!player) return;
    player.input = player.buttons = NEUTRAL_INPUT;
    player.actions = {};
    player.inputAt = 0;
  }

  spawn(player, now) {
    const side = player.member.team === 'red' ? Math.PI : 0;
    const seed = Math.random();
    const others = [...this.players.values()].filter(p => p !== player && p.alive);
    let spawn;
    for (let i = 0; i < 36 && !spawn; i++) {
      const fraction = (seed + i * .618033989) % 1;
      const angle = this.teamMatch ? side + (fraction - .5) * 1.8 : fraction * 2 * Math.PI;
      const radius = this.zone.radius * (.30 + Math.random() * .32);
      const x = this.zone.x + Math.cos(angle) * radius, z = this.zone.z - Math.sin(angle) * radius;
      if (player.lastSpawn && Math.hypot(x-player.lastSpawn.x,z-player.lastSpawn.z) < 13) continue;
      const heading = angle + Math.PI + (Math.random() - .5) * 1.1;
      const dx = Math.cos(heading), dz = -Math.sin(heading);
      const corridor = launchCorridor(x,z,heading,this.tick * dt,terrainHeight);
      const base = corridor.altitude + Math.random()*8;
      for (let y=base; y<this.zone.height-8; y+=17) {
        const start = {x,y,z}, end = {x:corridor.endX, y, z:corridor.endZ};
        if ([-5,0,5].some(w => staticCoverContact({x:x-dz*w,y:y-2,z:z+dx*w},
          {x:end.x-dz*w,y:y-2,z:end.z+dx*w}))) continue;
        // Existing pilots keep flying while a new aircraft enters the room.
        const ahead = {x:x+dx*36,y,z:z+dz*36};
        if (others.some(({flight:f}) => closestContact(start,ahead,f,
          {x:f.x+3*f.vx,y:f.y+3*f.vy,z:f.z+3*f.vz},12) !== null)) continue;
        spawn = createFlightState(x,y,z,heading);
        break;
      }
    }
    if (!spawn) {
      // Keep the seat in the respawn queue if every approach is occupied.
      player.flight ??= createFlightState(this.zone.x, 45, this.zone.z, 0);
      player.alive = false;
      player.hp = 0;
      player.damage ??= new Map();
      player.missileMountReadyAt ??= [0,0];
      player.missileSide = player.lockTime = player.heat = player.flare = 0;
      player.respawnAt = now + 250;
      return false;
    }
    player.flight = spawn;
    player.lastSpawn = pos(spawn);
    player.lifeId++;
    player.alive = true;
    player.hp = rules.hp;
    player.heat = 0;
    player.overheated = false;
    player.flare = 1;
    player.flareUntil = 0;
    player.gunSide = player.missileSide = 0;
    player.missileMountReadyAt = [0, 0];
    player.nextGunAt = player.missileReadyAt = now;
    player.protectionUntil = this.teamMatch ? now + rules.protection : 0;
    player.boundaryUntil = player.respawnAt = null;
    player.lockTargetId = null;
    player.lockTime = 0;
    player.damage = new Map();
    this.neutralize(player.member.id);
    return true;
  }

  setInput(id, seq, input, now) {
    const player = this.players.get(id);
    if (!player || seq <= player.ack) return false;
    player.ack = seq;
    if (!player.alive) return true;
    if (input.flare && !player.buttons.flare) player.actions.flare = true;
    if (input.missile && !player.buttons.missile) player.actions.missile = true;
    if (input.stunt !== null && input.stunt !== player.buttons.stunt) player.actions.stunt = input.stunt;
    player.buttons = input;
    player.input = input;
    player.inputAt = now;
    return true;
  }

  handleBoundary(player, now, harm) {
    const plane = player.flight;
    const offsetX = worldDelta(plane.x - this.zone.x, MAP_WIDTH);
    const offsetZ = worldDelta(plane.z - this.zone.z, MAP_DEPTH);
    const outside = this.teamMatch
      ? Math.hypot(offsetX, offsetZ) > this.zone.radius || plane.y >= this.zone.height
      : plane.y >= rules.boundaryAltitude;
    player.boundaryUntil = outside ? player.boundaryUntil ?? (now + rules.boundaryGrace) : null;
    if (player.boundaryUntil !== null && now >= player.boundaryUntil) harm(player, rules.hp, null, 'boundary');
  }

  updateLock(player, active, now) {
    let target = null, highest = -Infinity;
    if (this.teamMatch && active) {
      const front = basis(player.flight.q);
      for (const rival of this.players.values()) {
        if (!rival.alive || rival.member.team === player.member.team) continue;
        const offset = displacement(player.flight, rival.flight);
        const range = distance(offset);
        if (range > rules.lockRange || range < 0.01) continue;
        const dot = (front.dx * offset.x + front.dy * offset.y + front.dz * offset.z) / range;
        const score = dot * 2 - range / rules.lockRange + (player.lockTargetId === rival.member.id ? 0.22 : 0);
        if (dot >= rules.lockDot && score > highest && !staticCoverContact(player.flight, rival.flight) &&
            groundContact(player.flight, rival.flight) === null) {
          highest = score;
          target = rival.member.id;
        }
      }
    }
    if (!target || target !== player.lockTargetId) player.lockTime = 0;
    player.lockTargetId = target;
    if (target) player.lockTime = Math.min(CLUB_WEAPONS.lockTime, player.lockTime + dt * 1000);
    return now >= player.missileReadyAt && player.lockTime >= CLUB_WEAPONS.lockTime ? target : null;
  }

  launch(player, kind, now, targetId = null) {
    const plane = player.flight;
    const { dx, dy, dz } = basis(plane.q);
    const missile = kind === 'missile';
    const side = missile ? player.missileSide : player.gunSide;
    const station = WEAPON_STATIONS[side];
    const origin = weaponOrigin(plane, station, kind);
    let mountReadyAt;
    if (missile) {
      mountReadyAt = now + CLUB_WEAPONS.rackRefill;
      player.missileMountReadyAt[side] = mountReadyAt;
      player.missileSide = 1 - side;
      player.missileReadyAt = Math.max(now + CLUB_WEAPONS.missileCooldown, player.missileMountReadyAt[player.missileSide]);
    } else player.gunSide = 1 - side;
    const speed = missile ? rules.missileSpeed : rules.bulletSpeed;
    const id = String(++this.serial), ownerId = player.member.id;
    const target = this.players.get(targetId);
    const projectile = {
      id, kind, ownerId, team: player.member.team, ...origin,
      vx: dx * speed, vy: dy * speed, vz: dz * speed, targetId,
      targetLife: target?.lifeId,
      endsAt: now + (kind === 'bullet' ? rules.bulletLife : rules.missileLife),
    };
    this.projectiles.set(id, projectile);
    this.emit(missile ? 'missile' : 'gun', {
      playerId: ownerId, targetId, projectileId: id, station: station.key, lifeId: player.lifeId, mountReadyAt, ...origin,
    });
  }

  updateFlare(player, release, now) {
    const started = release && player.flare && (this.teamMatch || this.settings.showWeapons);
    if (started) {
      player.flare = 0;
      player.flareUntil = now + FLARE_RELEASE_SECONDS * 1000;
    } else if (!(player.flareUntil > now) || !this.projectiles.size) return;
    let relevant = 0, diverted = 0;
    for (const projectile of this.projectiles.values()) {
      if (projectile.targetId !== player.member.id || projectile.targetLife !== player.lifeId ||
          projectile.flareChecked || distance(displacement(player.flight, projectile)) > rules.flareRange) continue;
      projectile.flareChecked = true;
      relevant++;
      if (this.random() >= rules.flareChance) continue;
      diverted++;
      projectile.targetId = null;
      // Arc away from the jet; the existing projectile remains visible.
      [projectile.vx, projectile.vy, projectile.vz] = [-projectile.vz, projectile.vy + 9, projectile.vx];
      projectile.decoy = true;
    }
    if (started || relevant) this.emit(started ? 'flare' : 'flare-update', { playerId: player.member.id, lifeId:player.lifeId, ...pos(player.flight), diverted, relevant,
      result: diverted ? 'success' : relevant ? 'failure' : 'clear' });
  }

  stepProjectile(projectile, previous, now, harm) {
    if (now >= projectile.endsAt) return false;
    const before = pos(projectile);
    const target = this.players.get(projectile.targetId);
    if (projectile.targetId && (!target?.alive || target.lifeId !== projectile.targetLife)) projectile.targetId = null;
    if (projectile.targetId) {
      const offset = displacement(projectile, target.flight);
      const length = distance(offset);
      if (length > 0.01) {
        const blend = 0.13, speed = rules.missileSpeed;
        const x = projectile.vx * (1 - blend) + offset.x * speed * blend / length;
        const y = projectile.vy * (1 - blend) + offset.y * speed * blend / length;
        const z = projectile.vz * (1 - blend) + offset.z * speed * blend / length;
        const scale = speed / Math.max(0.01, Math.hypot(x, y, z));
        projectile.vx = x * scale;
        projectile.vy = y * scale;
        projectile.vz = z * scale;
      }
    }
    projectile.x = worldDelta(projectile.x + projectile.vx * dt, MAP_WIDTH);
    projectile.y += projectile.vy * dt;
    projectile.z = worldDelta(projectile.z + projectile.vz * dt, MAP_DEPTH);
    const cover = staticCoverContact(before, projectile);
    const ground = groundContact(before, projectile);
    let earliest = Math.min(ground ?? Infinity, cover?.t ?? Infinity), victim = null;
    if (this.teamMatch && !projectile.decoy) {
      for (const player of this.players.values()) {
        if (!player.alive || player.member.team === projectile.team || now < player.protectionUntil) continue;
        const radius = projectile.kind === 'bullet' ? rules.bulletRadius : rules.missileRadius;
        const hit = closestContact(before, projectile, previous.get(player.member.id), player.flight, radius);
        if (hit !== null && hit < earliest) {
          earliest = hit;
          victim = player;
        }
      }
    }
    if (victim) harm(victim, projectile.kind === 'bullet' ? rules.bulletDamage : rules.missileDamage, projectile.ownerId, projectile.kind);
    if (earliest !== Infinity && projectile.kind === 'missile') {
      const offset = displacement(before, projectile);
      this.emit('impact', { projectileId: projectile.id, playerId: projectile.ownerId,
        obstacleId: !victim && cover?.t === earliest ? cover.id : undefined,
        x: before.x + offset.x * earliest, y: before.y + offset.y * earliest, z: before.z + offset.z * earliest });
    }
    return earliest === Infinity;
  }

  collide(previous, harm) {
    const living = [...this.players.values()].filter(p => p.alive);
    for (let i = 0; i < living.length; i++) for (let j = i + 1; j < living.length; j++) {
      const a = living[i], b = living[j];
      if (!aircraftContact(previous.get(a.member.id), a.flight, previous.get(b.member.id), b.flight)) continue;
      const rivals = this.teamMatch && a.member.team !== b.member.team;
      harm(a, rules.hp, rivals ? b.member.id : null, 'collision');
      harm(b, rules.hp, rivals ? a.member.id : null, 'collision');
    }
  }

  applyDamage(pending, now) {
    for (const [player, hits] of pending) {
      for (const { damage, sourceId, weapon } of hits) {
        player.hp -= damage;
        if (!sourceId) continue;
        const prior = player.damage.get(sourceId)?.damage ?? 0;
        player.damage.set(sourceId, { damage: prior + damage, time: now });
        this.emit('hit', { playerId: sourceId, sourceId, targetId: player.member.id, damage, weapon, ...pos(player.flight) });
      }
    }
    for (const [player, hits] of pending) if (player.hp <= 0) {
      const reason = hits.at(-1).weapon;
      const sources = recentDamage(player, now);
      const killerId = sources[0]?.[0] ?? null;
      const killer = this.stats.get(killerId);
      const assists = [];
      if (killer && this.teamMatch) {
        killer.kills++;
        this.score[killer.team]++;
        for (const [id] of sources.slice(1)) {
          const assistant = this.stats.get(id);
          if (assistant?.team === killer.team) {
            assistant.assists++;
            assists.push(id);
          }
        }
      }
      player.hp = 0;
      player.alive = false;
      player.stat.deaths++;
      player.respawnAt = now + rules.respawn;
      player.lockTargetId = null;
      player.lockTime = 0;
      this.neutralize(player.member.id);
      this.emit('death', { playerId: player.member.id, targetId: player.member.id, killerId, assists,
        reason, ...pos(player.flight), respawnAt: player.respawnAt });
    }
  }

  step(now) {
    if (this.result) return;
    this.simTime = now;
    this.tick++;
    if (this.endsAt !== null && now >= this.endsAt) return this.finish('time', now);
    const previous = new Map(), pending = new Map();
    const harm = (player, damage, sourceId, weapon) => {
      const hits = pending.get(player) ?? [];
      hits.push({ damage, sourceId, weapon });
      pending.set(player, hits);
    };
    for (const player of this.players.values()) {
      if (!player.alive && now >= player.respawnAt) {
        if (this.spawn(player, now)) this.emit('respawn', { playerId: player.member.id, lifeId: player.lifeId, ...pos(player.flight) });
      }
      if (!player.alive) continue;
      const stale = !player.member.connected || now - player.inputAt > MAX_INPUT_AGE_MS;
      const input = stale ? NEUTRAL_INPUT : player.input;
      const actions = stale ? {} : player.actions;
      player.frameInput = input;
      player.frameActions = actions;
      player.actions = {};
      previous.set(player.member.id, { ...pos(player.flight), q:player.flight.q });
      stepFlight(player.flight, { ...input, stunt: actions.stunt ?? null }, dt, this.tick * dt);
      const before = previous.get(player.member.id);
      const contact = groundContact(before, player.flight, 0.65);
      if (staticCoverContact(before, player.flight)) harm(player, rules.hp, null, 'cover');
      else if (contact !== null) harm(player, rules.hp, null, terrainHeight(player.flight.x, player.flight.z) > 0 ? 'terrain' : 'water');
      this.handleBoundary(player, now, harm);
    }
    for (const player of this.players.values()) {
      if (!player.alive || pending.has(player)) continue;
      const input = player.frameInput, actions = player.frameActions;
      const target = this.updateLock(player, input.lock, now);
      if (this.teamMatch || this.settings.showWeapons) {
        if ((input.gun || actions.missile) && this.teamMatch) player.protectionUntil = 0;
        if (input.gun && !player.overheated && now >= player.nextGunAt) {
          player.nextGunAt = now + CLUB_WEAPONS.gunInterval;
          player.heat = Math.min(1, player.heat + 0.118);
          player.overheated = player.heat >= 1;
          this.launch(player, 'bullet', now);
        }
        if (actions.missile && now >= player.missileReadyAt) this.launch(player, 'missile', now, target);
      }
      if (!input.gun || player.overheated) player.heat = Math.max(0, player.heat - 0.37 * dt);
      if (player.heat <= 0.28) player.overheated = false;
    }
    for (const player of this.players.values()) if (player.alive && !pending.has(player)) this.updateFlare(player, player.frameActions.flare, now);
    for (const [id, projectile] of this.projectiles) {
      if (!this.stepProjectile(projectile, previous, now, harm)) this.projectiles.delete(id);
    }
    this.collide(previous, harm);
    this.applyDamage(pending, now);
    if (this.teamMatch && Math.max(this.score.red, this.score.blue) >= this.settings.killTarget) return this.finish('target', now);
    if (this.teamMatch && ['red', 'blue'].some(team => ![...this.players.values()].some(p => p.member.team === team))) {
      this.emptyUntil ??= now + rules.emptyTeam;
      if (now >= this.emptyUntil) return this.finish('empty-team', now);
    } else {
      this.emptyUntil = null;
    }
  }

  finish(reason, now) {
    if (this.result) return this.result;
    const { red, blue } = this.score;
    this.projectiles.clear();
    this.result = { winner: this.teamMatch ? (red === blue ? 'draw' : red > blue ? 'red' : 'blue') : null,
      score: { ...this.score }, reason, duration: Math.max(0, Math.round((now - this.startedAt) / 1000)),
      players: [...this.stats.values()].map(stat => ({ ...stat })) };
    return this.result;
  }

  snapshot(roomId, phase) {
    const players = [];
    const lockedBy = new Map(), threats = new Map();
    for (const player of this.players.values()) {
      if (!player.alive || !player.lockTargetId) continue;
      const attackers = lockedBy.get(player.lockTargetId) ?? [];
      attackers.push(player.member.id);
      lockedBy.set(player.lockTargetId, attackers);
    }
    const projectiles = [];
    for (const projectile of this.projectiles.values()) {
      const { id, kind, ownerId, team, targetId, targetLife } = projectile;
      projectiles.push({ id, kind, ownerId, team, ...movement(projectile), targetId });
      const target = this.players.get(targetId);
      if (!target?.alive || target.lifeId !== targetLife ||
          distance(displacement(target.flight, projectile)) >= rules.threatRange) continue;
      const incoming = threats.get(targetId) ?? [];
      incoming.push(id);
      threats.set(targetId, incoming);
    }
    for (const player of this.players.values()) {
      const { member, stat, flight, hp, alive, lifeId, ack, respawnAt, protectionUntil,
        flare, heat, overheated, missileReadyAt, lockTargetId, lockTime, boundaryUntil } = player;
      players.push({ id: member.id, name: member.name, appearance: member.appearance, livery: member.livery,
        team: member.team, connected: member.connected, ping: member.ping, ...flightView(flight), hp, alive, lifeId, ack, respawnAt,
        protectionUntil, flare, flareUntil:alive ? player.flareUntil : 0, heat: round(heat), overheated, missileReadyAt, lockTargetId, lockProgress: round(lockTime / CLUB_WEAPONS.lockTime),
        missileMounts: player.missileMountReadyAt.map(time => time <= this.simTime),
        missileMountReadyAt: [...player.missileMountReadyAt], nextMissileStation: WEAPON_STATIONS[player.missileSide].key,
        lockedBy: alive ? lockedBy.get(member.id) ?? [] : [], threats: threats.get(member.id) ?? [],
        boundaryUntil, kills: stat.kills, deaths: stat.deaths, assists: stat.assists });
    }
    return { roomId, tick: this.tick, worldTime: this.tick * dt, phase, endsAt: this.endsAt,
      score: { ...this.score }, players, emptyUntil: this.emptyUntil, projectiles };
  }
}
