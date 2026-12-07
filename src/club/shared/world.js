import { clamp, TAU, wrap } from './math.js';
import { ISLAND_SPECS, createIslandSurface } from './terrain.js';
import { OBSERVATORY } from './observatory.js';
import { AIRPORT, airportPavementAt } from './airport.js';

export const MAP_WIDTH = 1920;
export const MAP_DEPTH = 1280;
export const worldDelta = (value, period) => wrap(value + period / 2, period) - period / 2;
export const localAirport = (x, z) => ({
  x: worldDelta(x - AIRPORT.x, MAP_WIDTH), z: worldDelta(z - AIRPORT.z, MAP_DEPTH),
});
export const ZONES = Object.freeze({
  coast: Object.freeze({ x: 0, z: 24, radius: 155, height: 145 }),
  islands: Object.freeze({ x: 307, z: 22, radius: 160, height: 155 }),
  'open-water': Object.freeze({ x: 80, z: 235, radius: 160, height: 160 }),
  [OBSERVATORY.zone]: Object.freeze({ x: OBSERVATORY.x, z: OBSERVATORY.z + 84, radius: 185, height: 160 }),
});

let surfaces;

export function terrainHeight(x, z) {
  surfaces ??= ISLAND_SPECS.map(([cx, cz, rx, rz, height, biome, seed]) => ({
    x: cx, z: cz, rx: rx * 1.3 + 2, rz: rz * 1.3 + 2,
    airport: seed === AIRPORT.seed,
    heightAt: createIslandSurface(rx, rz, height, biome, seed).heightAt,
  }));
  let height = 0;
  for (const surface of surfaces) {
    const dx = worldDelta(x - surface.x, MAP_WIDTH), dz = worldDelta(z - surface.z, MAP_DEPTH);
    if (Math.abs(dx) <= surface.rx && Math.abs(dz) <= surface.rz) {
      height = Math.max(height, surface.heightAt(dx, dz));
      if (surface.airport && Math.abs(dx) <= AIRPORT.halfLength && Math.abs(dz) <= 55) {
        height = Math.max(height, airportPavementAt(dx, dz));
      }
    }
  }
  return height;
}

export function displacement(from, to) {
  return { x: worldDelta(to.x - from.x, MAP_WIDTH), y: to.y - from.y, z: worldDelta(to.z - from.z, MAP_DEPTH) };
}

export function closestContact(a0, a1, b0, b1, radius) {
  const start = displacement(b0, a0);
  const a = displacement(a0, a1), b = displacement(b0, b1);
  const x = a.x - b.x, y = a.y - b.y, z = a.z - b.z;
  const c = start.x ** 2 + start.y ** 2 + start.z ** 2 - radius ** 2;
  if (c <= 0) return 0;
  const speed2 = x * x + y * y + z * z;
  const dot = start.x * x + start.y * y + start.z * z;
  const discriminant = dot * dot - speed2 * c;
  if (dot >= 0 || discriminant < 0) return null;
  const time = (-dot - Math.sqrt(discriminant)) / speed2;
  return time <= 1 ? time : null;
}

export function groundContact(a, b, clearance = 0) {
  const delta = displacement(a, b);
  const finish = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.y, delta.z) / 0.6));
  for (let i = 0; i <= finish; i++) {
    const t = i / finish;
    if (a.y + delta.y * t - clearance <= terrainHeight(a.x + delta.x * t, a.z + delta.z * t)) return t;
  }
  return null;
}

const regions = [[0, 0, 0.72, 0.29], [310, 14, -1.02, 0.58], [586, -174, 1.4, -0.83], [-322, 47, -0.46, -1.21],
  [OBSERVATORY.x, OBSERVATORY.z, 0.84, 0.67]];
const windCyclesX = TAU / MAP_WIDTH;
const windCyclesZ = TAU / MAP_DEPTH;

export function windComponents(x, y, z, time, out = {}) {
  let vx = 0, vz = 0, total = 0;
  for (const [rx, rz, flowX, flowZ] of regions) {
    const dx = worldDelta(x - rx, MAP_WIDTH), dz = worldDelta(z - rz, MAP_DEPTH);
    const a = 1 + (dx * dx + dz * dz) / 7000;
    const weight = 1 / (a * a * a);
    total += weight;
    vx += weight * flowX;
    vz += weight * flowZ;
  }
  const altitude = clamp(y / 75, 0, 1);
  const gust = 1 + 0.12 * Math.sin(time * 0.35 + x * windCyclesX * 4 + z * windCyclesZ * 2) +
    0.07 * Math.sin(time * 0.89 - z * windCyclesZ * 3);
  const shear = ((0.77 + 0.46 * altitude) * gust) / total;
  out.x = vx * shear;
  out.z = vz * shear;
  return out;
}
