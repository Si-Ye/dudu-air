import { TAU } from './math.js';
import { displacement, terrainHeight } from './world.js';
import { observatoryCover } from './observatory.js';
import { AIRPORT, AIRPORT_BUILDINGS, HANGAR_GABLES, HANGAR_PARTS } from './airport.js';

export const LIGHTHOUSE = Object.freeze({
  x: -36, z: -60, footingWidth: 3.6, baseLift: .1, lowerRise: .4,
  bands: [[2.43, 1.86], [1.57, 1.73], [2.22, 1.61], [1.49, 1.50], [1.28, 1.40]],
  colliderTop: 2.42, colliderBaseRadius: 1.94, colliderTopRadius: 1.36, sides: 16,
});
export const WAREHOUSE = Object.freeze({ id: 'coast-warehouse', x: -31.1, z: -48, width: 8.4, depth: 4.7,
  height: 3.25, rise: 1.39, base: 1.8 });
export const ATOLL_CABINS = [
  { id: 'atoll-cabin-west', x: 278.5, z: -12.3, width: 5.1, depth: 3.7, height: 2.45, rise: 1.65 },
  { id: 'atoll-cabin-center', x: 287.2, z: -17.7, width: 6, depth: 4.65, height: 2.45, rise: 1.65 },
  { id: 'atoll-cabin-east', x: 296.1, z: -12.1, width: 5.5, depth: 4.25, height: 2.45, rise: 1.65 },
];
export const FJORD_CABINS = [
  { id: 'fjord-cabin-west', x: 543, z: -100.4, width: 6.8, depth: 4.6, height: 2.9, rise: 1.5 },
  { id: 'fjord-cabin-east', x: 562, z: -96, width: 5.4, depth: 4.6, height: 2.9, rise: 1.5 },
];
export const ARCH = Object.freeze({
  x: -333.1, z: 42.3, depth: 4.8,
  outline: [
    [-13.8, -1], [-13.7, 3.1], [-11.9, 8], [-9.4, 11.9], [-5.5, 15], [-.8, 16.2],
    [3.6, 15.6], [7.8, 13.3], [11.7, 9.1], [13.4, 4.45], [13.95, -.96],
    [7.5, -1], [7.2, 3], [5.9, 6], [3.45, 8.76], [.41, 10.05],
    [-2.16, 9.8], [-4.9, 8.25], [-6.55, 5.56], [-7.62, 2.72], [-7.4, -1],
  ],
});

export function lighthouseShape(footing) {
  const { x, z, footingWidth, baseLift, lowerRise, bands, colliderTop } = LIGHTHOUSE;
  const base = footing(x, z, footingWidth, footingWidth) + baseLift;
  const bodyTop = base + lowerRise + bands.reduce((height, [rise]) => height + rise, 0);
  return { base, bodyTop, solidHeight: bodyTop - base + colliderTop };
}

export function cabinFloor(x, z, width, depth, base, footing) {
  const porch = .8;
  return Math.max(base, footing(x, z + porch * .3, width + .36, depth + porch * 1.2) + .24);
}

function footing(x, z, width, depth) {
  let height = 0;
  for (const a of [-.5, 0, .5]) for (const b of [-.5, 0, .5]) {
    height = Math.max(height, terrainHeight(x + a * width, z + b * depth));
  }
  return height;
}

// Each plane bounds a convex solid in its local coordinates.
function convexEntry(p, delta, planes) {
  let enter = 0, exit = 1;
  for (const [x, y, z, bound] of planes) {
    const excess = x * p.x + y * p.y + z * p.z - bound;
    const speed = x * delta.x + y * delta.y + z * delta.z;
    if (Math.abs(speed) < 1e-9) {
      if (excess > 0) return null;
      continue;
    }
    const time = -excess / speed;
    if (speed > 0) exit = Math.min(exit, time);
    else enter = Math.max(enter, time);
    if (enter > exit) return null;
  }
  return enter;
}

function box(id, x, y, z, width, height, depth, pitch = 0) {
  const w = width / 2, h = height / 2, d = depth / 2;
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  return { id, x, y, z, reach: Math.hypot(w, h, d), planes: [
    [1, 0, 0, w], [-1, 0, 0, w],
    [0, cos, sin, h], [0, -cos, -sin, h], [0, -sin, cos, d], [0, sin, -cos, d],
  ] };
}

function observatoryShape({ id, x, y, z, radius, sides, width, height, depth, pitch }) {
  if (!radius) return box(id, x, y, z, width, height, depth, pitch);
  const halfHeight = height / 2;
  const insetRadius = radius * Math.cos(Math.PI / sides);
  const planes = [[0, 1, 0, halfHeight], [0, -1, 0, halfHeight]];
  for (let i = 0; i < sides; i++) {
    const angle = (i + .5) * TAU / sides;
    planes.push([Math.sin(angle), 0, Math.cos(angle), insetRadius]);
  }
  return { id, x, y, z, reach: Math.hypot(halfHeight, radius), planes };
}

function cabinShapes({ id, x, z, width, height, depth, rise, base = 0 }) {
  const y = cabinFloor(x, z, width, depth, base, footing);
  const roof = y + height, halfDepth = depth / 2, slope = rise / halfDepth;
  return [
    box(id, x, y + height / 2, z, width, height, depth),
    { id, x, y: roof, z, reach: Math.hypot(width / 2, halfDepth, rise), planes: [
      [1, 0, 0, width / 2], [-1, 0, 0, width / 2], [0, -1, 0, 0],
      [0, 1, slope, rise], [0, 1, -slope, rise],
    ] },
    ...[-1, 1].map(side => box(id, x, roof + rise / 2, z + side * (halfDepth / 2 + .08),
      width + .58, .19, Math.hypot(halfDepth, rise) + .38, side * Math.atan(slope))),
  ];
}

function lighthouseCover() {
  const { x, z, sides, colliderBaseRadius, colliderTopRadius } = LIGHTHOUSE;
  const { base, solidHeight } = lighthouseShape(footing);
  const inset = Math.cos(Math.PI / sides);
  const slope = (colliderTopRadius - colliderBaseRadius) * inset / solidHeight;
  const planes = [[0, 1, 0, solidHeight], [0, -1, 0, 0]];
  for (let i = 0; i < sides; i++) {
    const angle = (i + .5) * TAU / sides;
    planes.push([Math.sin(angle), -slope, Math.cos(angle), colliderBaseRadius * inset]);
  }
  return { id: 'coast-lighthouse', x, y: base, z, reach: Math.hypot(solidHeight, colliderBaseRadius), planes };
}

function insideOutline(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j], [bx, by] = polygon[i];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  return inside;
}

function archEntry(p, delta) {
  const { outline, depth } = ARCH;
  const half = depth / 2;
  if (Math.abs(p.z) <= half && insideOutline(p.x, p.y, outline)) return 0;
  let first = Infinity;
  if (delta.z !== 0) for (const side of [-half, half]) {
    const t = (side - p.z) / delta.z;
    if (t >= 0 && t <= 1 && insideOutline(p.x + delta.x * t, p.y + delta.y * t, outline)) first = Math.min(first, t);
  }
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [a, b] = outline[j], [c, d] = outline[i];
    const x = c - a, y = d - b, den = delta.x * y - delta.y * x;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a - p.x) * y - (b - p.y) * x) / den;
    const side = ((a - p.x) * delta.y - (b - p.y) * delta.x) / den;
    if (t >= 0 && t <= 1 && side >= 0 && side <= 1 && Math.abs(p.z + delta.z * t) <= half) first = Math.min(first, t);
  }
  return first === Infinity ? null : first;
}

let obstacles;

// Use the visible arch outline without bevels or decoration. The open passage stays clear.
export function staticCoverContact(from, to) {
  obstacles ??= [lighthouseCover(), ...[WAREHOUSE, ...ATOLL_CABINS, ...FJORD_CABINS].flatMap(cabinShapes),
    { id: 'mesa-arch', x: ARCH.x, y: 0, z: ARCH.z, reach: 23 },
    ...observatoryCover(footing).map(observatoryShape),
    ...AIRPORT_BUILDINGS.filter(({ id }) => id !== 'airport-hangar').map(({ id, x, z, width, height, depth }) =>
      box(id, AIRPORT.x + x, AIRPORT.ground + height / 2, AIRPORT.z + z, width, height, depth)),
    ...HANGAR_PARTS.map(({ x, y, z, w, h, d, angle }) =>
      box('airport-hangar', AIRPORT.x + x, AIRPORT.ground + y, AIRPORT.z + z, w, h, d, angle)),
    ...HANGAR_GABLES.map(({ x, y, z, w, depth, rise }) => ({
      id: 'airport-hangar', x: AIRPORT.x + x, y: AIRPORT.ground + y, z: AIRPORT.z + z,
      reach: Math.hypot(w / 2, depth / 2, rise), planes: [
        [1, 0, 0, w / 2], [-1, 0, 0, w / 2], [0, -1, 0, 0],
        [0, 1, 2 * rise / depth, rise], [0, 1, -2 * rise / depth, rise],
      ],
    }))];
  const delta = displacement(from, to);
  const length = Math.hypot(delta.x, delta.y, delta.z);
  let nearest = null;
  for (const obstacle of obstacles) {
    const reach = obstacle.reach + length;
    if (Math.abs(from.y - obstacle.y) > reach) continue;
    const offset = displacement(obstacle, from);
    if (Math.abs(offset.x) > reach || Math.abs(offset.z) > reach) continue;
    const t = obstacle.planes ? convexEntry(offset, delta, obstacle.planes) : archEntry(offset, delta);
    if (t !== null && (!nearest || t < nearest.t)) nearest = { id: obstacle.id, t };
  }
  return nearest;
}
