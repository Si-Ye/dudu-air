import { loops, sea } from './terrain.js';
import { wrap } from '../core/math.js';
import { fabricWeather, placeMap } from './harbors.js';
import { flightState } from '../state/session.js';
import { updateClouds } from '../effects/clouds.js';

for (const q of loops) q.z = q.m.position.z;

function scenery(anchor, dt) {
  sea.position.x = anchor.x;
  sea.position.z = anchor.z;
  for (const q of loops) {
    q.m.position.x = anchor.x + wrap(q.x - anchor.x + q.period / 2, q.period) - q.period / 2;
    const spacing = q.period === 510 ? 530 : 450;
    q.m.position.z = anchor.z + wrap(q.z - anchor.z + spacing / 2, spacing) - spacing / 2;
  }
  placeMap(anchor, flightState.clock);
  fabricWeather(flightState.clock, dt);
  updateClouds(anchor, dt);
}

export { scenery };
