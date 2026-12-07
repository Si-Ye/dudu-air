import { TAU as pi2, smooth, wrap } from './math.js';
import { OBSERVATORY, OBSERVATORY_MEADOW, meadowDistance } from './observatory.js';
import { AIRPORT, airportElevation } from './airport.js';

export const ISLAND_SPECS = [
  [97, -25, 36, 21, 43, 0, 13],
  [-39, -60, 20, 13, 9, 0, 10],
  [270, -40, 66, 37, 32, 1, 19],
  [554, -123, 74, 38, 75, 2, 27],
  [-324, -15, 82, 40, 55, 3, 39],
  [-67, -179, 95, 54, 53, 0, 8],
  [87, -171, 72, 53, 65, 0, 14],
  [22, 164, 63, 36, 34, 0, 17],
  [352, 68, 71, 31, 38, 1, 31],
  [340, -129, 65, 34, 43, 1, 28],
  [233, 63, 22, 17, 10, 1, 20],
  [385, 9, 20, 12, 11, 1, 91],
  [511, -248, 102, 61, 110, 2, 62],
  [648, -220, 90, 66, 144, 2, 47],
  [654, -58, 68, 33, 79, 2, 53],
  [-390, 108, 90, 45, 67, 3, 23],
  [-274, 147, 77, 38, 52, 3, 71],
  [-457, -77, 78, 51, 75, 3, 43],
  [101, 347, 74, 40, 57, 0, 51],
  [391, 327, 89, 46, 65, 1, 67],
  [-124, -361, 82, 40, 62, 3, 63],
  [-584, 258, 111, 64, 98, 2, 31],
  [OBSERVATORY.x, OBSERVATORY.z, 132, 70, 39, 4, 85],
  [-813, -439, 63, 38, 31, 4, 108],
  [-491, -431, 54, 39, 37, 4, 127],
  [-749, -505, 35, 24, 19, 4, 42],
  [AIRPORT.x, AIRPORT.z, AIRPORT.rx, AIRPORT.rz, 6.2, 0, AIRPORT.seed],
];

function noise(x, z, seed) {
  const a = Math.floor(x),
    b = Math.floor(z);
  let u = x - a,
    v = z - b;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  function hash(i, j) {
    let h = Math.imul(i + seed, 374761393) + Math.imul(j, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  const lerp = (from, to, fraction) => (1 - fraction) * from + fraction * to;
  return lerp(
    lerp(hash(a, b), hash(a + 1, b), u),
    lerp(hash(a, b + 1), hash(a + 1, b + 1), u),
    v,
  );
}

export function createIslandSurface(rx, rz, h, biome, seed) {
  const cols = 112, rows = 34, ring = cols, heights = [], edge = [];
  const samples = [];
  for (let j = 0; j < cols; j++) {
    const a = (j * pi2) / cols,
      f =
        1 +
        0.12 * Math.sin(3 * a + seed) +
        0.08 * Math.cos(5 * a - seed * 0.3) +
        0.037 * Math.cos(9 * a + seed);
    edge.push([rx * Math.cos(a) * f, rz * Math.sin(a) * f]);
  }
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j < cols; j++) {
      const t = i / rows,
        xx = t * edge[j][0],
        zz = t * edge[j][1],
        u = xx / rx,
        v = zz / rz;
      const n = noise(u * 3, v * 3, seed),
        fine = noise(u * 9, v * 9, seed + 1),
        fold = 0.25 * Math.sin(u * 4 + seed * 0.6) + 0.14 * Math.cos(3 * v + seed);
      const ridge = Math.exp(-((v - fold) ** 2) * 7),
        spur = Math.exp(-((u + 0.22 * Math.sin(5 * v + seed) - 0.19) ** 2) * 14);
      let relief = 0.24 + 0.44 * ridge + 0.31 * spur + 0.42 * (n - 0.38) + 0.17 * (fine - 0.45);
      if (biome === 3) {
        const cut = Math.abs(v - 0.32 * Math.sin(3.5 * u + seed));
        relief = (0.53 + 0.38 * n + 0.17 * spur) * (0.35 + 0.65 * Math.min(1, cut * 5));
      }
      const base = Math.max(0, 1 - t ** 1.85) ** (biome === 2 ? 0.9 : 1.48);
      let elevation = h * base * relief;
      if (biome === 3) elevation += 1.8 * Math.sin(elevation * 0.89) * Math.min(1, elevation / 7);
      if (biome === 4 && seed === 85) {
        // Broad inland terrace for the observatory, with a slope down to the south harbor.
        const inland = Math.max(0, 1 - ((u + .10) / .62) ** 2 - ((v + .12) / .63) ** 2);
        const level = Math.min(1, inland * 2.1);
        elevation += (h * .60 - elevation) * level * level * (3 - 2 * level);
      }
      let y = 0.055 + Math.max(0, elevation);
      if (seed === AIRPORT.seed) y = airportElevation(xx, zz, y, t);
      if (seed === 85 && t < .96) {
        const blend = 1 - smooth(meadowDistance(xx + OBSERVATORY.x, zz + OBSERVATORY.z) / 13);
        y += (OBSERVATORY_MEADOW.height - y) * blend;
      }
      heights.push(y);
      samples.push([xx, y, zz, n, fine]);
    }
  }
  function heightAt(px, pz) {
    const angle = wrap(Math.atan2(pz / rz, px / rx), pi2),
      j = Math.min(cols - 1, Math.floor((angle * cols) / pi2)),
      k = (j + 1) % cols,
      A = edge[j],
      B = edge[k],
      det = A[0] * B[1] - B[0] * A[1];
    const alpha = ((px * B[1] - pz * B[0]) * rows) / det,
      beta = ((pz * A[0] - px * A[1]) * rows) / det,
      n = Math.max(0, alpha + beta);
    if (n > rows) return 0;
    const i = Math.min(rows - 1, Math.floor(n)),
      f = n - i,
      l = i * ring,
      m = l + ring;
    if (!i || beta <= (i + 1) * f) {
      const w = beta / (i + 1);
      return (1 - f) * heights[l + j] + (f - w) * heights[m + j] + w * heights[m + k];
    }
    const w = (beta - (i + 1) * f) / i;
    return (1 - f - w) * heights[l + j] + w * heights[l + k] + f * heights[m + k];
  }
  return { cols, rows, edge, heightAt, samples };
}
