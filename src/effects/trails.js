import * as T from 'three';
import { mesh } from '../core/geometry.js';
import { scene } from '../core/renderer.js';
import { airborne, forward, ports, worldUp } from '../simulation/flight-context.js';
import { rig } from '../models/aircraft.js';
import { TAU, V, clamp, smooth } from '../core/math.js';
import { flightState, rescueState } from '../state/session.js';
import { impact } from '../state/impact.js';
import { windAt } from '../world/wind.js';

// Continuous colored display smoke, reconstructed from the flown positions.
const trails = [],
  smokeColors = [0xdc664b, 0xffefd3, 0x5b9fa8],
  hist = [],
  segments = 224,
  sides = 8,
  deltaSample = 0.066;

for (const c of smokeColors) {
  const pos = new Float32Array(segments * sides * 3),
    idx = [];
  for (let i = 1; i < segments; i++)
    for (let j = 0; j < sides; j++) {
      let a = (i - 1) * sides + j,
        b = (i - 1) * sides + ((j + 1) % sides);
      idx.push(a, b, a + sides, b, b + sides, a + sides);
    }
  const geo = new T.BufferGeometry();
  geo.setAttribute('position', new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage));
  geo.setIndex(idx);
  const rgba = new Float32Array(segments * sides * 4);
  for (let i = 0; i < segments; i++) {
    const age = i / (segments - 1),
      fade = 1 - age * age;
    for (let j = 0; j < sides; j++) rgba.set([1, 1, 1, fade], 4 * (i * sides + j));
  }
  geo.setAttribute('color', new T.BufferAttribute(rgba, 4));
  const m = mesh(
    scene,
    geo,
    new T.MeshBasicMaterial({
      vertexColors: true,
      color: c,
      side: T.DoubleSide,
      transparent: true,
      opacity: 0.59,
      depthWrite: false,
    }),
  );
  m.name = '航展烟带';
  m.frustumCulled = false;
  m.renderOrder = 1;
  trails.push(m);
}

function exhaustPoints() {
  return ports.map((p) => p.clone().applyQuaternion(rig.quaternion).add(rig.position));
}

const ringCos = Array.from(
    {
      length: sides,
    },
    (_, i) => Math.cos((TAU * i) / sides),
  ),
  ringSin = Array.from(
    {
      length: sides,
    },
    (_, i) => Math.sin((TAU * i) / sides),
  );

let previousPorts = null,
  trailFade = 0,
  sampledRings = 1;

function resetSmoke() {
  hist.length = 0;
  previousPorts = exhaustPoints();
  for (let i = 0; i < segments; i++) hist.push(previousPorts);
  flightState.smokeTime = trailFade = 0;
  sampledRings = 1;
}

function smoke(dt) {
  const emit = !impact.locked && rig.visible && (airborne() || rescueState.jumpTime < 0.85);
  trailFade = emit ? 0 : trailFade + dt;
  for (const m of trails) {
    m.visible = trailFade < 5;
    m.material.opacity = 0.59 * (1 - smooth(trailFade / 5));
  }
  if (trailFade >= 5) return;
  const head = emit ? exhaustPoints() : hist[segments - 1];
  if (emit) flightState.smokeTime += dt;
  while (flightState.smokeTime >= deltaSample) {
    flightState.smokeTime -= deltaSample;
    sampledRings = Math.min(segments, sampledRings + 1);
    hist.shift();
    const part = dt > 0 ? clamp(1 - flightState.smokeTime / dt, 0, 1) : 1;
    const sample = previousPorts.map((p, k) => p.clone().lerp(head[k], part)),
      center = sample[1];
    sample.born = flightState.clock - flightState.smokeTime;
    sample.wind = windAt(center.x, center.y, center.z, sample.born, V());
    hist.push(sample);
  }
  if (emit) previousPorts = head;
  const v = V(),
    a = V(),
    b = V(),
    other = V(0, 0, 1),
    p = V(),
    prev = V();
  for (let k = 0; k < trails.length; k++) {
    const geom = trails[k].geometry;
    geom.setDrawRange(0, (sampledRings - 1) * sides * 6);
    const attr = geom.attributes.position;
    for (let i = 0; i < sampledRings; i++) {
      const f = i / (segments - 1),
        sample = i ? hist[segments - i] : head,
        prior = hist[Math.max(0, segments - i - 1)];
      p.copy(sample[k]);
      prev.copy(prior[k]);
      if (sample.wind) p.addScaledVector(sample.wind, flightState.clock - sample.born);
      if (prior.wind) prev.addScaledVector(prior.wind, flightState.clock - prior.born);
      v.subVectors(p, prev);
      if (v.lengthSq() < 1e-7) v.copy(forward).applyQuaternion(rig.quaternion);
      v.normalize();
      a.crossVectors(v, Math.abs(v.y) > 0.94 ? other : worldUp).normalize();
      b.crossVectors(v, a);
      for (let j = 0; j < sides; j++) {
        const rad = 0.085 + 0.54 * f,
          ca = rad * ringCos[j],
          cb = rad * ringSin[j];
        attr.setXYZ(
          i * sides + j,
          p.x + a.x * ca + b.x * cb,
          p.y + a.y * ca + b.y * cb + 0.13 * f * Math.sin(i * 0.095),
          p.z + a.z * ca + b.z * cb + 0.87 * f * Math.sin(i * 0.046 + k * 0.53) + 1.2 * f * f,
        );
      }
    }
    attr.needsUpdate = true;
  }
}

export { resetSmoke, smoke };
