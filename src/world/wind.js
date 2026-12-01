import { mapDepth, mapWidth, regions, worldDelta } from './regions.js';
import { V, clamp } from '../core/math.js';

// Velocities are in scene units per second. The same regional wind field
// drives the air mass, fabric, smoke and canopy at their own world positions.
const regionFlow = [
  [0.72, 0.29],
  [-1.02, 0.58],
  [1.4, -0.83],
  [-0.46, -1.21],
];

function windAt(x, y, z, time, out) {
  let vx = 0,
    vz = 0,
    total = 0;
  for (let i = 0; i < regions.length; i++) {
    const dx = worldDelta(x - regions[i].x, mapWidth),
      dz = worldDelta(z - regions[i].z, mapDepth),
      a = 1 + (dx * dx + dz * dz) / 7000,
      k = 1 / (a * a * a);
    total += k;
    vx += k * regionFlow[i][0];
    vz += k * regionFlow[i][1];
  }
  const altitude = clamp(y / 75, 0, 1),
    gust =
      1 +
      0.12 * Math.sin(time * 0.35 + x * 0.012 + z * 0.008) +
      0.07 * Math.sin(time * 0.89 - z * 0.016);
  const shear = ((0.77 + 0.46 * altitude) * gust) / total;
  return out.set(vx * shear, 0, vz * shear);
}

const airWind = V(),
  clothWind = V(),
  windWork = V(),
  actDrift = V();

export { actDrift, airWind, clothWind, windAt, windWork };
