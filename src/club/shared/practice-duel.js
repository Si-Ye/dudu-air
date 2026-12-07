import { Match, rules } from './match.js';
import { createFlightState, NEUTRAL_INPUT } from './flight.js';
import { basis, clamp, TAU, wrap } from './math.js';
import { TICK_HZ } from './protocol.js';
import { closestContact, displacement, terrainHeight } from './world.js';
import { DEFAULT_DUEL_LEVEL, PRACTICE_LIVERIES, duelLevels, practiceFormats } from './practice-presets.js';

export const DUEL_PLAYER = 'practice-player';
export const DUEL_OPPONENT = 'practice-instructor';
const tickMs = 1000 / TICK_HZ;
const turnError = (desired, current) => wrap(desired - current + Math.PI, TAU) - Math.PI;

class TrainingMatch extends Match {
  spawnSeed = 815;

  findSpawn(player, others) {
    if (player.lifeId === 0) {
      const { team, slot = 0 } = player.member;
      const red = team === 'red';
      const lane = slot - (this.settings.capacity / 2 - 1) / 2;
      return createFlightState(this.zone.x + (red ? -1 : 1) * (58 + Math.abs(lane) * 6),
        (red ? 52 : 57) + lane * (red ? 3 : -3), this.zone.z + (red ? -4 : 4) + lane * 19,
        red ? 0 : Math.PI);
    }
    if (this.settings.capacity > 2) return super.findSpawn(player, others, this.random);
    return super.findSpawn(player, others, () => {
      this.spawnSeed = (Math.imul(1664525, this.spawnSeed) + 1013904223) >>> 0;
      return this.spawnSeed / 0x100000000;
    });
  }
}

export class PracticeDuel {
  constructor(profile, roundId = 1, difficulty = DEFAULT_DUEL_LEVEL, teamSize = 1) {
    this.difficulty = Object.hasOwn(duelLevels, difficulty) ? difficulty : DEFAULT_DUEL_LEVEL;
    this.teamSize = [1, 2, 5].includes(teamSize) ? teamSize : 1;
    const { title, killTarget, duration } = practiceFormats[this.teamSize];
    const settings = { mode: 'team', zone: 'open-water', capacity: this.teamSize * 2, duration, killTarget, showWeapons: true };
    const members = [
      { id: DUEL_PLAYER, name: profile.name || '飞行员', team: 'red', connected: true, slot: 0,
        livery: profile.liveryId, appearance: profile.appearance },
    ];
    for (const team of ['red', 'blue']) {
      for (let slot = team === 'red' ? 1 : 0; slot < this.teamSize; slot++) {
        const number = String(slot + Number(team === 'blue')).padStart(2, '0');
        const label = team === 'red' ? '僚机' : '教练机';
        members.push({ id: this.teamSize === 1 ? DUEL_OPPONENT : `practice-${team}-${slot}`,
          name: this.teamSize === 1 ? label : `${label} ${number}`, team, connected: true, slot,
          livery: PRACTICE_LIVERIES[team] });
      }
    }
    this.room = { id: 'practice-duel', name: title, practice: true, teamSize: this.teamSize,
      difficultyLabel: duelLevels[this.difficulty].label, hostId: DUEL_PLAYER, phase: 'playing', roundId, settings, members };
    this.time = 0;
    this.events = [];
    this.eventId = 0;
    let seed = 815;
    this.match = new TrainingMatch(settings, members, this.time, (kind, fields) => {
      this.events.push({ id: ++this.eventId, roomId: this.room.id, serverTime: this.time, kind, ...fields });
    }, this.teamSize === 1 ? Math.random : () => {
      seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
      return seed / 0x100000000;
    });
    this.ai = new PracticeAutopilot(this.match, this.difficulty, this.teamSize);
  }

  snapshot() {
    return { ...this.match.snapshot(this.room.id, this.room.phase), roundId: this.room.roundId };
  }

  takeEvents() { return this.events.splice(0); }

  neutralize() { this.match.neutralize(DUEL_PLAYER); }

  step(input) {
    if (this.match.result) return this.snapshot();
    const tick = this.match.tick + 1;
    this.time = tick * tickMs;
    this.match.setInput(DUEL_PLAYER, tick, input, this.time);
    const assigned = new Map();
    for (const [id, bot] of this.match.players) {
      if (id === DUEL_PLAYER || !bot.alive) continue;
      const target = this.teamSize === 1 ? this.match.players.get(DUEL_PLAYER) : this.ai.pickOpponent(bot, assigned);
      if (target) assigned.set(target.member.id, (assigned.get(target.member.id) ?? 0) + 1);
      this.match.setInput(id, tick, this.instructorInput(bot, target), this.time);
    }
    this.match.step(this.time);
    if (this.match.result) this.room = { ...this.room, phase: 'results', result: this.match.result };
    return this.snapshot();
  }

  instructorInput(opponent, pilot) { return this.ai.control(opponent, pilot, this.time); }
}

export class PracticeAutopilot {
  constructor(match, difficulty, teamSize) {
    this.match = match;
    this.difficulty = difficulty;
    this.teamSize = teamSize;
    this.bots = new Map();
  }

  pickOpponent(bot, assigned) {
    let best = null, cost = Infinity;
    const previous = this.bots.get(bot.member.id);
    const { dx, dy, dz } = basis(bot.flight.q);
    for (const other of this.match.players.values()) {
      if (!other.alive || !this.match.opponents(bot.member, other.member)) continue;
      const gap = displacement(bot.flight, other.flight);
      const range = Math.hypot(gap.x, gap.y, gap.z);
      const attackers = assigned.get(other.member.id) ?? 0;
      if (bot.member.patrol && (range > bot.member.patrol.radius || attackers >= 2)) continue;
      const facing = (gap.x * dx + gap.y * dy + gap.z * dz) / Math.max(range, 1);
      const retained = previous?.targetId === other.member.id && previous.targetLife === other.lifeId;
      const candidate = range - facing * 14 + attackers * 26 - (retained ? 23 : 0);
      if (candidate < cost) {
        best = other;
        cost = candidate;
      }
    }
    return best;
  }

  avoidingAlly(bot) {
    const { flight, member } = bot;
    const ahead = f => ({ x: f.x + f.vx * 1.35, y: f.y + f.vy * 1.35, z: f.z + f.vz * 1.35 });
    const end = ahead(flight);
    for (const other of this.match.players.values()) {
      if (other === bot || !other.alive || other.member.team !== member.team) continue;
      const ally = other.flight;
      if (closestContact(flight, end, ally, ahead(ally), 10) === null) continue;
      const gap = displacement(flight, ally);
      const side = gap.x * Math.sin(flight.heading) + gap.z * Math.cos(flight.heading);
      return Math.abs(side) < 1 ? (member.slot < other.member.slot ? -1 : 1) : -Math.sign(side);
    }
    return 0;
  }

  control(opponent, pilot, time) {
    if (!opponent.alive) return NEUTRAL_INPUT;
    const { flight, lifeId } = opponent;
    const level = duelLevels[this.difficulty];
    const id = opponent.member.id;
    let maneuver = this.bots.get(id);
    if (maneuver?.lifeId !== lifeId) {
      maneuver = { lifeId, returning: false, disengageUntil: 0, disengageHeading: 0, missileAt: 0 };
      this.bots.set(id, maneuver);
    }
    maneuver.targetId = pilot?.member.id;
    maneuver.targetLife = pilot?.lifeId;
    const { patrol } = opponent.member;
    const zone = patrol ?? this.match.zone;
    const home = displacement(flight, { ...zone, y: patrol?.y ?? 54 });
    const rangeFromCenter = Math.hypot(home.x, home.z);
    maneuver.returning = rangeFromCenter > zone.radius * (maneuver.returning ? .43 : patrol ? .74 : .62);
    const target = pilot?.alive ? displacement(flight, pilot.flight) : home;
    const range = Math.hypot(target.x, target.y, target.z);
    const { dx, dy, dz, rx, ry, rz } = basis(flight.q);
    const facing = (target.x * dx + target.y * dy + target.z * dz) / Math.max(range, 1);
    const closing = pilot?.alive && ((flight.vx - pilot.flight.vx) * target.x + (flight.vz - pilot.flight.vz) * target.z) > range * 9;
    const breakawayRange = this.teamSize === 1 || closing ? 29 : 16;
    if (pilot?.alive && !maneuver.returning && time >= maneuver.disengageUntil && range < breakawayRange && facing > .35) {
      maneuver.disengageUntil = time + level.breakawayMs;
      const targetOnRight = target.x * rx + target.y * ry + target.z * rz >= 0;
      maneuver.disengageHeading = flight.heading + (targetOnRight ? 1 : -1);
    }
    const avoid = this.teamSize > 1 && !this.match.freeForAll ? this.avoidingAlly(opponent) : 0;
    const disengaging = time < maneuver.disengageUntil && !maneuver.returning;
    const hunting = pilot?.alive && !maneuver.returning && !disengaging && !avoid;
    const lead = Math.min(.5, range / rules.bulletSpeed) * level.leadWeight;
    let aim = home;
    if (hunting) {
      aim = { x: target.x + pilot.flight.vx * lead, y: target.y + pilot.flight.vy * lead, z: target.z + pilot.flight.vz * lead };
    } else if (patrol && !maneuver.returning) {
      const angle = patrol.heading + time * .00027;
      aim = { x: home.x + Math.cos(angle) * 44, y: home.y, z: home.z - Math.sin(angle) * 44 };
    }
    const heading = avoid ? flight.heading - avoid * .83
      : disengaging ? maneuver.disengageHeading : Math.atan2(-aim.z, aim.x);
    const yawError = turnError(heading, flight.heading);
    if (patrol && time >= (maneuver.checkTerrainAt ?? 0)) {
      maneuver.checkTerrainAt = time + 180 + (opponent.member.slot % 6) * 19;
      maneuver.terrain = Math.max(terrainHeight(flight.x, flight.z),
        terrainHeight(flight.x + flight.vx * 2.1, flight.z + flight.vz * 2.1)) + 18;
    }
    const floor = patrol ? Math.max(32, maneuver.terrain) : 30;
    const ceiling = patrol ? Math.max(128, floor + 26) : 108;
    const pitchTarget = flight.y < floor ? patrol ? .48 : .31 : flight.y > ceiling ? -.28 : disengaging || avoid
      ? .25 : clamp(Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), -.28, .28);
    const pitchError = pitchTarget - flight.pitch;
    const bank = clamp(-yawError * 1.8, -level.bankLimit, level.bankLimit);
    const canFire = hunting && time >= pilot.protectionUntil && time >= opponent.protectionUntil;
    const bursting = (time + level.gunPhaseMs + opponent.member.slot * 137) % 1250 < level.gunBurstMs;
    let flare = false;
    if (opponent.flare) for (const shot of this.match.projectiles.values()) {
      if (shot.targetId !== id || shot.targetLife !== lifeId) continue;
      const offset = displacement(flight, shot);
      if (Math.hypot(offset.x, offset.y, offset.z) < level.flareRange) { flare = true; break; }
    }
    const lock = hunting && level.missileRange > 0 && range < rules.lockRange;
    const selected = opponent.airLock.id;
    const missile = canFire && range > 28 && range < level.missileRange && opponent.airLock.usable
      && (this.teamSize === 1 || selected === pilot.member.id) && time >= Math.max(maneuver.missileAt, opponent.missileReadyAt);
    if (missile && this.teamSize > 1) maneuver.missileAt = time + 1200;
    const gunAngle = level.gunAngle + (this.teamSize > 1 ? .035 : 0);
    return {
      ...NEUTRAL_INPUT,
      roll: clamp((bank - flight.roll) * 2.3 - flight.rollRate * .38, -1, 1),
      pitch: clamp(pitchError * 2.6 - flight.pitchRate * .42, -1, 1),
      yaw: clamp(yawError * 1.15, -level.rudderLimit, level.rudderLimit),
      boost: hunting && range > level.boostRange && rangeFromCenter < zone.radius * .5 && Math.abs(yawError) < .35,
      lock,
      nextTarget: Boolean(this.teamSize > 1 && lock && selected && selected !== pilot.member.id && tickMs * 6 > time % 520),
      gun: canFire && bursting && range < level.gunRange && Math.hypot(yawError, pitchError) < gunAngle,
      missile: Boolean(missile),
      flare,
    };
  }
}
