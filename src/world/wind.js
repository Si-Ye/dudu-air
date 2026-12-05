import { windComponents } from '../club/shared/world.js';
import { V } from '../core/math.js';

// Velocities are in scene units per second. The same regional wind field
// drives the air mass, fabric, smoke and canopy at their own world positions.
function windAt(x, y, z, time, out) {
  out.y = 0;
  return windComponents(x, y, z, time, out);
}

const airWind = V(),
  clothWind = V(),
  windWork = V(),
  actDrift = V();

export { actDrift, airWind, clothWind, windAt, windWork };
