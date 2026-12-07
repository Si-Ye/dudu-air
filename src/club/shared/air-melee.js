import { Match } from './match.js';
import { PracticeAutopilot } from './practice-duel.js';
import { DEFAULT_DUEL_LEVEL, PRACTICE_LIVERIES } from './practice-presets.js';
import { createFlightState, NEUTRAL_INPUT } from './flight.js';
import { clamp, TAU } from './math.js';
import { TICK_HZ } from './protocol.js';
import { MAP_DEPTH, MAP_WIDTH, displacement, terrainHeight, worldDelta, ZONES } from './world.js';

export const MELEE_COUNT = 100;
export const MELEE_STEP = 1 / TICK_HZ;
export const MELEE_PLAYER = 'melee-player';
export const MELEE_START = Object.freeze({ x: ZONES['open-water'].x, z: ZONES['open-water'].z, y: 67 });
const grid = 10;
const goldenAngle = Math.PI * (3 - Math.sqrt(5));
const fraction = number => number - Math.floor(number);

function botMember(slot) {
  const column = slot % grid, row = Math.floor(slot / grid);
  const jitterX = (fraction((slot + 1) * .618033989) - .5) * .31;
  const jitterZ = (fraction((slot + 1) * .414213562) - .5) * .31;
  const x = ((column + .5 + jitterX) / grid - .5) * MAP_WIDTH;
  const z = ((row + .5 + jitterZ) / grid - .5) * MAP_DEPTH;
  const y = Math.max(67 + (slot % 5) * 5, terrainHeight(x, z) + 30);
  const number = String(slot + 1).padStart(3, '0');
  const team = (column + row) % 2 ? 'blue' : 'red';
  return {
    id: 'melee-' + number, name: 'AI ' + number, ai: true, connected: true, team, slot,
    livery: PRACTICE_LIVERIES[team], patrol: { x, z, y, heading: slot * goldenAngle, radius: 225 },
  };
}

class FullMapMatch extends Match {
  findSpawn(player, others) {
    const { patrol, entry } = player.member;
    const site = patrol ?? (!player.lifeId ? entry : player.flight) ?? MELEE_START;
    const heading = (site.heading ?? 0) + player.lifeId * goldenAngle;
    const spread = player.lifeId ? patrol ? 25 : 14 : 0;
    const x = worldDelta(site.x + Math.cos(heading) * spread, MAP_WIDTH);
    const z = worldDelta(site.z - Math.sin(heading) * spread, MAP_DEPTH);
    const terrain = Math.max(terrainHeight(x, z), terrainHeight(x + Math.cos(heading) * 31, z - Math.sin(heading) * 31));
    let y = Math.max(terrain + 24, patrol ? site.y : clamp(site.y, 48, 155));
    // Keep a newly joined plane clear of aircraft already in its flight path.
    while (others.some(other => {
      const gap = displacement({ x, y, z }, other.flight);
      return Math.hypot(gap.x, gap.z) < 14 && Math.abs(gap.y) < 10;
    })) y += 12;
    return createFlightState(x, y, z, heading);
  }
}

export class AirMelee {
  constructor(profile) {
    this.profile = profile;
    this.events = [];
    this.eventId = 0;
    this.hits = this.knockouts = 0;
    const members = Array.from({ length: MELEE_COUNT }, (_, slot) => botMember(slot));
    this.room = { id: 'practice-melee', name: '百机大战', melee: true, phase: 'playing', roundId: 1, members,
      settings: { mode: 'team', zone: 'whole-map', showWeapons: true, capacity: MELEE_COUNT + 1 } };
    let seed = 815;
    this.match = new FullMapMatch({ mode: 'melee', zone: 'open-water', showWeapons: true }, members, 0, (kind, fields) => {
      this.events.push({ id: ++this.eventId, roomId: this.room.id, serverTime: this.match.simTime, kind, ...fields });
      if (kind === 'hit') this.hits++;
      if (kind === 'death' && fields.killerId) this.knockouts++;
    }, () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 0x100000000;
    });
    this.bots = [...this.match.players.values()];
    this.ai = new PracticeAutopilot(this.match, DEFAULT_DUEL_LEVEL, MELEE_COUNT / 2);
    this.player = null;
  }

  get tick() { return this.match.tick; }
  get time() { return this.match.simTime; }

  join(near = MELEE_START) {
    if (this.player) return this.player;
    const member = {
      id: MELEE_PLAYER, name: this.profile?.name ?? '飞行员', team: 'red', slot: 0, connected: true,
      appearance: this.profile?.appearance, livery: this.profile?.liveryId, entry: near,
    };
    this.player = this.match.add(member, this.time);
    this.room.members = [...this.room.members, member];
    return this.player;
  }

  watch() {
    this.match.remove(MELEE_PLAYER);
    this.player = null;
    this.room.members = this.room.members.filter(member => member.id !== MELEE_PLAYER);
  }

  snapshot() { return { ...this.match.snapshot(this.room.id, this.room.phase), roundId: this.room.roundId }; }

  neutralize() { this.match.neutralize(MELEE_PLAYER); }

  takeEvents() { return this.events.splice(0); }

  step(input = NEUTRAL_INPUT) {
    const tick = this.tick + 1, time = tick * MELEE_STEP * 1000;
    const assigned = new Map();
    if (this.player) this.match.setInput(MELEE_PLAYER, tick, { ...NEUTRAL_INPUT, ...input }, time);
    for (const bot of this.bots) {
      if (!bot.alive) continue;
      let target = bot.opponent;
      if (bot.aimLife !== bot.lifeId || !target?.alive || target.lifeId !== bot.opponentLife || tick % 7 === bot.member.slot % 7) {
        target = bot.opponent = this.ai.pickOpponent(bot, assigned);
        bot.aimLife = bot.lifeId;
        bot.opponentLife = target?.lifeId;
      }
      if (target) assigned.set(target.member.id, (assigned.get(target.member.id) ?? 0) + 1);
      this.match.setInput(bot.member.id, tick, this.ai.control(bot, target, time), time);
    }
    this.match.step(time);
  }
}
