import { AIRPORT, runwayLessons } from '../club/shared/airport.js';
import { createFlightState, createGroundFlight, stepFlight } from '../club/shared/flight.js';
import { KMH_PER_UNIT } from '../club/shared/flight-tuning.js';
import { wheelContact } from '../club/shared/ground-flight.js';
import { clamp, qEuler, TAU, wrap } from '../club/shared/math.js';
import { localAirport, terrainHeight, windComponents } from '../club/shared/world.js';
import { crossRing } from './ring-course.js';

const gateInputs = [
  ['离场', 132, 21, 0, 1, 0, 24],
  ['横风边', 172, 29, 78, 0, 1, 35],
  ['下风边', -48, 29, 137, -1, 0, 43],
  ['底边', -192, 25, 66, 0, -1, 39],
  ['最后进近', -167, 13, 0, 1, 0, 24],
];
export const runwayGates = gateInputs.map(([label, x, y, z, dx, dz, radius]) => ({
  label, center: [AIRPORT.x + x, y, AIRPORT.z + z], normal: [dx, 0, dz], radius,
}));

const coordinates = ({ x, y, z }) => [x, y, z];
const touchReasons = {
  bank: '接地时机翼倾斜过大',
  nose: '前轮先接地，放平机身后再进近',
  sink: '下沉过快，提前减小下降角',
  heading: '接地时机头偏离跑道方向',
  speed: '接地速度须在 250–295 km/h',
  gear: '起落架尚未完全放下',
  surface: '前方滚行距离不足，沿中线提前接地',
};

const attitude = pose => ({ ...pose, roll: pose.roll ?? pose.bank, q: pose.q ?? qEuler(pose.bank, pose.heading, pose.pitch) });

export function touchdown(from, to, dt, gear = 1) {
  const hit = wheelContact(attitude(from), attitude(to), dt, gear, true);
  return hit && { ...hit, x: localAirport(hit.x, hit.z).x, offset: localAirport(hit.x, hit.z).z };
}

export class RunwayFlight {
  constructor(mode, { wind = true } = {}) {
    this.mode = Object.hasOwn(runwayLessons, mode) ? mode : 'takeoff';
    this.wind = wind;
    this.restart();
  }

  restart(approach = false) {
    const inAir = this.mode === 'landing' || approach;
    this.phase = inAir ? 'approach' : 'taxi';
    this.index = approach && this.mode === 'circuit' ? runwayGates.length : 0;
    this.assistedRestart = approach && this.mode === 'circuit';
    this.elapsed = 0;
    this.reason = '';
    this.landing = null;
    this.flared = false;
    this.sink = 0;
    this.pose = inAir
      ? createFlightState(AIRPORT.x - 208, AIRPORT.deck + AIRPORT.clearance + 6.8, AIRPORT.z, 0)
      : createGroundFlight(AIRPORT.x - 101, AIRPORT.z, 0);
    if (inAir) Object.assign(this.pose, {
      pitch: -.047, q: qEuler(0, 0, -.047), speed: 291 / KMH_PER_UNIT, gear: 1, gearDown: true,
    });
  }

  get done() { return this.phase === 'failed' || this.phase === 'complete'; }
  get grounded() { return this.pose.grounded; }
  get gear() { return this.pose.gear; }
  get gearTarget() { return this.pose.gearDown; }
  get gate() {
    if (this.phase !== 'climb' && this.phase !== 'circuit') return null;
    return this.mode === 'takeoff' || this.mode === 'circuit' ? runwayGates[this.index] : null;
  }

  approachInput(input) {
    if (this.mode === 'free') return input;
    if (this.phase === 'rollout' && Math.abs(input.roll || 0) <= .06) {
      const p = this.pose, { z } = localAirport(p.x, p.z);
      const direction = Math.cos(p.heading) >= 0 ? 1 : -1;
      const centre = (direction > 0 ? 0 : Math.PI) + clamp(z * .025, -.11, .11) * direction;
      const error = wrap(p.heading - centre + Math.PI, TAU) - Math.PI;
      return { ...input, roll: clamp(error * 9, -1, 1) };
    }
    if (this.phase !== 'approach') return input;
    const p = this.pose, local = localAirport(p.x, p.z);
    const direction = Math.cos(p.heading) >= 0 ? 1 : -1, along = local.x * direction;
    if (Math.abs(Math.cos(p.heading)) < .9 || Math.abs(local.z) > 18) return input;
    const clearance = p.y - AIRPORT.deck - AIRPORT.clearance;
    const desiredHeight = Math.max(-.7, (-85 - along) * .052);
    const flareHeight = Math.max(.56, -.92 * p.pitch * p.speed);
    this.flared = !input.boost && clearance < 1.8 && (this.flared || clearance < flareHeight);
    const pitch = this.flared ? -.013 : clamp(-.052 + (desiredHeight - clearance) * .051, -.101, .045);
    const wind = this.wind ? windComponents(p.x, p.y, p.z, this.elapsed) : { z: 0 };
    const correction = clamp((local.z * .37 + wind.z * clamp(clearance / 1.8, 0, 1)) / p.speed, -.33, .33);
    const course = (direction > 0 ? 0 : Math.PI) + correction * direction;
    const error = wrap(course - p.heading + Math.PI, TAU) - Math.PI;
    const bankLimit = clearance > 2 ? .50 : .15;
    const bank = clamp(-error * 3.4, -bankLimit, bankLimit);
    return { ...input,
      pitch: Math.abs(input.pitch || 0) > .06 ? input.pitch : clamp((pitch - p.pitch) * 10 - p.pitchRate * .65, -.6, .6),
      roll: Math.abs(input.roll || 0) > .06 ? input.roll : clamp((bank - p.roll) * 4 - p.rollRate * .4, -.6, .6),
      brake: input.brake || !input.boost,
    };
  }

  step(dt, input = {}, collide) {
    if (this.done || !(dt > 0)) return;
    this.elapsed += dt;
    // Keep direct pose injection available for training diagnostics.
    if (!this.pose.q) {
      const p = this.pose;
      this.pose = { ...createFlightState(p.x, p.y, p.z, p.heading), ...attitude(p), gear: 1, gearDown: true };
    }
    const before = { ...this.pose };
    const result = stepFlight(this.pose, this.approachInput(input), dt, this.elapsed, {
      wind: this.wind, wrapPosition: false, runwayOnly: this.mode !== 'free',
    });
    const { touchdown: hit, groundImpact } = result;
    const obstacle = collide?.(before, this.pose);
    this.sink = -this.pose.vy;
    if (obstacle && (!hit || !hit.reason || obstacle.t < hit.t)) {
      this.pose = before;
      this.fail(obstacle.water ? '落入海面，沿跑道中线重新进近' : obstacle.label || '飞机碰到地形或设施');
      return;
    }
    if (groundImpact || !hit && !this.grounded && this.pose.y < terrainHeight(this.pose.x, this.pose.z) + .6) {
      this.pose = before;
      this.fail(before.grounded ? '滚行越出可用地面，请沿中线减速' : '未在可用地面接地');
      return;
    }
    if (hit) {
      const reason = touchReasons[hit.reason] ||
        (this.mode === 'circuit' && this.index !== runwayGates.length ? '先依次通过起落航线的引导门' :
          this.mode === 'takeoff' ? '保持爬升并通过离场门' : '');
      if (reason) {
        this.pose = before;
        this.fail(reason);
        return;
      }
      this.landing = { ...hit, offset: localAirport(hit.x, hit.z).z };
      this.phase = 'rollout';
      return;
    }
    if (this.grounded) {
      if (this.phase === 'rollout' && this.pose.speed === 0) this.phase = this.mode === 'free' ? 'taxi' : 'complete';
      return;
    }
    if (before.grounded) this.phase = 'climb';
    this.checkGate(before);
    this.updateApproach();
  }

  updateApproach() {
    const p = this.pose, local = localAirport(p.x, p.z);
    const along = local.x * (Math.cos(p.heading) >= 0 ? 1 : -1);
    if (this.phase === 'approach' && (along > AIRPORT.halfLength + 4 || Math.abs(local.z) > 37)) this.phase = 'enroute';
    if (this.phase === 'climb' && this.mode === 'free' && p.y > AIRPORT.deck + 17) this.phase = 'enroute';
    if (this.phase === 'enroute' && this.mode !== 'takeoff' && (this.mode !== 'circuit' || this.index === runwayGates.length) &&
        Math.abs(Math.cos(p.heading)) > .9 && Math.abs(local.z) < 23 &&
        along < -100 && along > -280 && p.y < 33) this.phase = 'approach';
  }

  checkGate(before) {
    const gate = this.gate;
    if (!gate || crossRing(coordinates(before), coordinates(this.pose), gate) === null) return;
    this.index++;
    if (this.mode === 'takeoff') this.phase = 'complete';
    else this.phase = this.index === runwayGates.length ? 'approach' : 'circuit';
  }

  fail(reason) {
    this.phase = 'failed';
    this.reason = reason;
    this.pose.speed = 0;
  }
}
