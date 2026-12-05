import { updateNavigation } from '../ui/navigation.js';
import { airborne } from '../simulation/flight-context.js';
import { cloudDepth } from '../effects/clouds.js';
import { $, camera, scene } from '../core/renderer.js';
import { damp } from '../core/math.js';
import { blendClimate, colorsNow, daylight, fogDensity } from './regions.js';
import { skyFill, sun } from '../models/aircraft.js';
import * as T from 'three';
import { feedback, playSound } from '../ui/feedback.js';
import { sea } from './terrain.js';
import { flightState } from '../state/session.js';

const cloudTint = new T.Color(0xd6e4eb);
let mist = 0,
  inCloud = false;

function paintAtmosphere(subject, time, cloudMist = 0) {
  const region = blendClimate(subject);
  sun.position.copy(daylight.direction.value).multiplyScalar(65);
  sun.color.copy(colorsNow[3]);
  sun.intensity = 2.95;
  skyFill.groundColor.copy(colorsNow[4]);
  scene.fog.density = fogDensity + cloudMist * 0.06;
  scene.fog.color.copy(colorsNow[1]).lerp(cloudTint, cloudMist);
  sea.material.uniforms.t.value = time;
  return region;
}

function atmosphere(dt, subject) {
  const v = airborne() ? Math.max(cloudDepth(subject), cloudDepth(camera.position) * 0.8) : 0;
  mist = damp(mist, v, 6, dt);
  updateNavigation(subject, dt, paintAtmosphere(subject, flightState.clock, mist));
  $('mist').style.opacity = String(mist * 0.62);
  if (v > 0.46 && !inCloud) {
    inCloud = true;
    feedback('穿入云层');
    playSound('cloud');
  } else if (v < 0.05 && inCloud) {
    inCloud = false;
    feedback('飞出云层');
  }
}

export { atmosphere, paintAtmosphere };
