import { sea } from './terrain.js';
import { fabricWeather, placeMap } from './harbors.js';
import { flightState } from '../state/session.js';
import { updateClouds } from '../effects/clouds.js';

function scenery(anchor, dt) {
  sea.position.x = anchor.x;
  sea.position.z = anchor.z;
  placeMap(anchor, flightState.clock);
  fabricWeather(flightState.clock, dt);
  updateClouds(anchor, dt);
}

export { scenery };
