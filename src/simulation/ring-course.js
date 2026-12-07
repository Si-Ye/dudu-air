import { mapDepth, mapWidth, worldDelta } from '../world/regions.js';

const forwardAlignment = 0.5; // Within 60 degrees of the gate's forward direction.
const dot = ([x, y, z], [u, v, w]) => x * u + y * v + z * w;
const displacement = (from, to) => [
  worldDelta(to[0] - from[0], mapWidth),
  to[1] - from[1],
  worldDelta(to[2] - from[2], mapDepth),
];

// Both the rendered gate and scoring use the nearest copy in the repeating world.
function gateAim(position, gate) {
  const offset = displacement(position, gate.center);
  const returning = dot(offset, gate.normal) <= 0;
  if (returning) {
    for (let i = 0; i < 3; i++) offset[i] -= gate.normal[i] * 28;
  }
  return { offset, returning };
}

// Intersect the whole movement segment with the gate plane, so a frame can
// cross more than one gate without skipping the required order.
function crossRing(from, to, gate, after = -1) {
  const toCenter = displacement(from, gate.center);
  const distanceToPlane = dot(toCenter, gate.normal);
  if (distanceToPlane <= 0) return null;
  const motion = displacement(from, to);
  const advance = dot(motion, gate.normal);
  if (advance < distanceToPlane || advance < forwardAlignment * Math.hypot(...motion)) return null;
  const t = distanceToPlane / advance;
  if (t <= after + 1e-8) return null;
  const miss = toCenter.map((distance, i) => distance - motion[i] * t);
  return Math.hypot(...miss) < gate.radius ? t : null;
}

class RingCourse {
  constructor() {
    this.status = 'idle';
    this.index = 0;
    this.elapsed = 0;
    this.gates = [];
    this.reason = '';
    this.splits = [];
    this.practice = false;
    this.timed = false;
  }
  start(gates, { timed = false } = {}) {
    this.gates = gates;
    this.status = gates.length ? 'active' : 'complete';
    this.index = 0;
    this.elapsed = 0;
    this.reason = '';
    this.splits = [];
    this.practice = false;
    this.timed = timed;
  }
  end(reason) {
    if (this.status !== 'active') return;
    this.status = 'ended';
    this.reason = reason;
  }
  resumeCheckpoint() {
    if (!this.index || this.index >= this.gates.length || this.status === 'idle') return false;
    this.elapsed = this.splits.at(-1);
    this.status = 'active';
    this.reason = '';
    this.practice = true;
    return true;
  }
  update(from, to, dt) {
    if (this.status !== 'active') return;
    let t = -1;
    while (this.index < this.gates.length) {
      const hit = crossRing(from, to, this.gates[this.index], t);
      if (hit === null) break;
      t = hit;
      this.index++;
      this.splits.push(this.elapsed + t * dt);
    }
    if (this.index === this.gates.length) {
      this.elapsed += t * dt;
      this.status = 'complete';
    } else this.elapsed += dt;
  }
}
export { crossRing, gateAim, RingCourse };
