import { climateAt } from '../ui/navigation.js';
import { airborne } from '../simulation/flight-context.js';
import { cloudDepth } from '../effects/clouds.js';
import { $, camera, scene } from '../core/renderer.js';
import { damp } from '../core/math.js';
import { colorsNow } from './regions.js';
import * as T from 'three';
import { feedback, tone } from '../ui/feedback.js';
import { groundAt } from './collision.js';
import { sea } from './terrain.js';
import { flightState } from '../state/session.js';

let mist = 0,
  inCloud = false,
  lastLow = false;

function atmosphere(dt, subject) {
  climateAt(subject, dt);
  const v = airborne() ? Math.max(cloudDepth(subject), cloudDepth(camera.position) * 0.8) : 0;
  mist = damp(mist, v, 6, dt);
  scene.fog.density = 0.0031 + mist * 0.07;
  scene.fog.color.copy(colorsNow[1]).lerp(new T.Color(0xf1f0df), mist);
  $('mist').style.opacity = String(mist * 0.71);
  if (v > 0.46 && !inCloud) {
    inCloud = true;
    feedback('穿入云层');
    tone(480, 660, 0.11, 'sine', 0.025);
  } else if (v < 0.05 && inCloud) {
    inCloud = false;
    feedback('飞出云层');
  }
  const low = airborne() && subject.y < 12 && subject.y - groundAt(subject.x, subject.z) < 5;
  if (low && !lastLow) {
    feedback('低空飞行');
    tone(350, 288, 0.15, 'triangle');
  }
  lastLow = low;
  sea.material.uniforms.t.value = flightState.clock;
}

export { atmosphere };
