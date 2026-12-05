import { CRUISE } from './flight.js';
import { windComponents } from './world.js';

// Trace seven seconds of neutral flight plus the nose and tail, including regional wind.
export function launchCorridor(x, z, heading, clock, elevation) {
  const dx = Math.cos(heading), dz = -Math.sin(heading);
  let px = x - 5 * dx, pz = z - 5 * dz, floor = 0;
  const wind = {};
  for (let step = 0; step <= 32; step++) {
    const time = Math.max(0, step * .25 - 5 / CRUISE);
    for (const offset of [-7, -3.5, 0, 3.5, 7]) {
      floor = Math.max(floor, elevation(px - dz * offset, pz + dx * offset, time));
    }
    if (step === 32) break;
    windComponents(px, Math.max(33, floor + 16), pz, clock + time, wind);
    px += (dx * CRUISE + wind.x) * .25;
    pz += (dz * CRUISE + wind.z) * .25;
  }
  return { altitude: Math.max(33, floor + 16), endX: px, endZ: pz };
}
