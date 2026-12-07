import { stepFlight } from '../shared/flight.js';
import { MAP_DEPTH, MAP_WIDTH, worldDelta } from '../shared/world.js';
import { TICK_HZ } from '../shared/protocol.js';

export const FLIGHT_STEP = 1 / TICK_HZ;
const RENDER_DELAY = 100;
const MAX_EXTRAPOLATION = 0.1;

function mixQuaternion(from, to, fraction) {
  const align = from.reduce((sum, value, index) => sum + value * to[index], 0) < 0 ? -1 : 1;
  const q = from.map((value, index) => value + (to[index] * align - value) * fraction);
  const length = Math.hypot(...q);
  return q.map(value => value / length);
}

function interpolate(previous, next, fraction, extrapolation) {
  if (!previous || previous.lifeId !== next.lifeId || previous.alive !== next.alive) return next;
  if (next.alive === false) return next;
  const x = previous.x + worldDelta(next.x - previous.x, MAP_WIDTH) * fraction;
  const y = previous.y + (next.y - previous.y) * fraction;
  const z = previous.z + worldDelta(next.z - previous.z, MAP_DEPTH) * fraction;
  return { ...next, x: worldDelta(x + (next.vx ?? 0) * extrapolation, MAP_WIDTH),
    y: y + (next.vy ?? 0) * extrapolation, z: worldDelta(z + (next.vz ?? 0) * extrapolation, MAP_DEPTH),
    ...(next.gear === undefined ? {} : { gear: (previous.gear ?? next.gear) * (1 - fraction) + next.gear * fraction }),
    q: next.q ? mixQuaternion(previous.q, next.q, fraction) : undefined };
}

function blendList(previous, next, fraction, extrapolation) {
  if (previous === next && !extrapolation) return next;
  const byId = new Map(previous.map(item => [item.id, item]));
  return next.map(item => interpolate(byId.get(item.id), item, fraction, extrapolation));
}

export class FlightTimeline {
  constructor() { this.clear(); }

  get latest() { return this.frames.at(-1); }

  clear() { this.frames = []; this.inputs = []; }

  add(snapshot, serverTime, playerId) {
    if (snapshot.tick <= (this.latest?.tick ?? -1)) return false;
    this.frames.push({ ...snapshot, serverTime });
    if (this.frames.length > 12) this.frames.shift();
    const current = snapshot.players.find(player => player.id === playerId);
    if (current) this.inputs = this.inputs.filter(entry => entry.seq > current.ack && entry.lifeId === current.lifeId);
    return true;
  }

  remember(input, lifeId) {
    this.inputs.push({ ...input, lifeId });
    if (this.inputs.length > 10) this.inputs.shift();
  }

  sample(serverNow, delay = RENDER_DELAY) {
    if (!this.latest) return null;
    const target = serverNow - delay;
    const at = this.frames.findIndex(frame => frame.serverTime >= target);
    const next = at < 0 ? this.latest : this.frames[at];
    const previous = at <= 0 ? next : this.frames[at - 1];
    const fraction = previous === next ? 1 : Math.max(0, Math.min(1,
      (target - previous.serverTime) / Math.max(1, next.serverTime - previous.serverTime)));
    const extrapolation = at < 0 ? Math.min(MAX_EXTRAPOLATION, (target - next.serverTime) / 1000) : 0;
    return {
      players: blendList(previous.players, next.players, fraction, extrapolation),
      projectiles: blendList(previous.projectiles, next.projectiles, fraction, extrapolation),
    };
  }

  predict(player, currentInput, serverNow, rtt) {
    if (!player?.alive || !this.latest) return player;
    const state = { ...player };
    const ahead = Math.max(0, Math.min(.22, (serverNow - this.latest.serverTime + (rtt ?? 0) / 2) / 1000));
    const worldTime = this.latest.worldTime ?? this.latest.tick * FLIGHT_STEP;
    const steps = Math.ceil(ahead / FLIGHT_STEP);
    const inputs = this.inputs.slice(0, steps);
    for (let index = 0; index < steps; index++) {
      const dt = Math.min(FLIGHT_STEP, ahead - index * FLIGHT_STEP);
      const input = inputs[index] ?? { ...currentInput, stunt: null };
      stepFlight(state, input, dt, worldTime + (index + 1) * FLIGHT_STEP);
    }
    return state;
  }
}
