import { TAU, V, clamp } from '../core/math.js';
import { geometry, group, ivory, mat, mesh, navy, red } from '../core/geometry.js';
import { camera, scene } from '../core/renderer.js';
import * as T from 'three';
import { fire, jet, rig } from '../models/aircraft.js';
import { bake } from '../core/mesh-batching.js';
import { groundAt } from '../world/collision.js';
import { buzz, feedback, sound, tone, toneContext } from '../ui/feedback.js';
const dummy = new T.Object3D();
import { forward, keys, velocity, worldUp } from '../simulation/flight-context.js';
import { flightState, rescueState, viewState } from '../state/session.js';
import { resetStick } from '../ui/joystick.js';
import { refresh } from '../ui/instruments.js';
import { freeJetVelocity } from '../simulation/flight-context.js';
import { cruise } from '../simulation/tuning.js';

import { impact } from '../state/impact.js';
import { challenge } from '../state/challenge.js';

const burst = group(scene);

burst.name = '碰撞粒子';

burst.visible = false;

const effectCount = 70,
  fxGeo = new T.IcosahedronGeometry(1, 1),
  fxMat = mat(0xffffff, {
    roughness: 0.95,
    metalness: 0,
  });

const fragments = new T.InstancedMesh(fxGeo, fxMat, effectCount);

fragments.frustumCulled = false;

burst.add(fragments);

const particles = Array.from(
    {
      length: effectCount,
    },
    () => ({
      v: V(),
      size: 0,
      life: 0,
      seed: 0,
    }),
  ),
  fxColor = new T.Color();

const ripples = [];

for (let i = 0; i < 3; i++) {
  const m = mesh(
    burst,
    new T.TorusGeometry(1, 0.026, 8, 64),
    new T.MeshBasicMaterial({
      color: 0xe6f4de,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    }),
  );
  m.rotation.x = -Math.PI / 2;
  ripples.push(m);
}

// Camera-facing procedural billows. Fire, dust, spray and smoke have independent
// lifetimes, growth rates and drift. All textures come from shader noise.
const plumes = Array.from(
  {
    length: 80,
  },
  (_, i) => ({
    i,
    start: 0,
    life: 1,
    size: 1,
    v: V(),
    p: V(),
    seed: 0,
    type: 0,
    depth: 0,
    local: V(),
    age: 0,
  }),
);

const plumeShape = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));

const centers = new T.InstancedBufferAttribute(new Float32Array(plumes.length * 3), 3);

const styles = new T.InstancedBufferAttribute(new Float32Array(plumes.length * 4), 4);

plumeShape.setAttribute('fxCenter', centers);

plumeShape.setAttribute('fxStyle', styles);

plumeShape.instanceCount = plumes.length;

const plumeMesh = mesh(
  burst,
  plumeShape,
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `attribute vec3 fxCenter;attribute vec4 fxStyle;varying vec2 p;varying vec4 style;varying float worldHeight;
 void main(){style=fxStyle;p=uv*2.-1.;vec4 mv=modelViewMatrix*vec4(fxCenter,1.);mv.xy+=position.xy*fxStyle.x;worldHeight=(modelMatrix*vec4(fxCenter,1.)).y+dot(position.xy,vec2(viewMatrix[1][0],viewMatrix[1][1]))*fxStyle.x;gl_Position=projectionMatrix*mv;}`,
    fragmentShader: `varying vec2 p;varying vec4 style;varying float worldHeight;
 float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
 float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
 void main(){float t=style.y,k=style.z,s=style.w;float r=dot(p,p);if(r>=1.)discard;
 vec2 q=p*2.1+vec2(s,-s*.7)+vec2(t*.4,-t*1.3);
 float n=.58*noise2(q)+.29*noise2(q*2.07+3.8)+.13*noise2(q*4.2);
 float thick=clamp(1.-r+(n-.55)*.96,0.,1.);
 float alpha=smoothstep(.04,.57,thick)*(1.-smoothstep(.58,1.,t))*smoothstep(0.,.07,t);
 float light=clamp(.48-.23*p.x+.31*p.y+(n-.5)*1.2,0.,1.);
 vec3 col;
 if(k<.5){
 float heat=clamp(1.-t*1.4+(.58-r)*.50+(n-.5)*.72,0.,1.);
 col=mix(vec3(.085,.07,.065),vec3(.69,.108,.017),smoothstep(.12,.52,heat));
 col=mix(col,vec3(1.,.47,.044),smoothstep(.45,.81,heat));col=mix(col,vec3(1.,.90,.56),smoothstep(.72,1.,heat));
 }else if(k<1.5){col=mix(vec3(.059,.055,.058),vec3(.37,.35,.32),light)*(.69+.35*t);alpha*=.88;}
 else if(k<2.5){col=mix(vec3(.30,.235,.17),vec3(.68,.58,.42),light);alpha*=.57;}
 else{col=mix(vec3(.42,.68,.71),vec3(.94,.99,.93),light);alpha*=.27*smoothstep(.012,.58,worldHeight);}
 alpha*=1.-smoothstep(.81,1.,r);if(alpha<.015)discard;gl_FragColor=vec4(col,alpha);
 #include <colorspace_fragment>
 }`,
  }),
);

plumeMesh.name = '撞击烟火与飞沫';

plumeMesh.frustumCulled = false;

plumeMesh.renderOrder = 4;

const wingDebris = jet.children
  .filter((o) => o.name === '可分离翼面')
  .map((original) => {
    const geometry = original.geometry.clone();
    geometry.computeBoundingBox();
    const center = geometry.boundingBox.getCenter(V());
    geometry.translate(-center.x, -center.y, -center.z);
    const piece = mesh(burst, geometry, original.material[0]);
    piece.material = original.material;
    piece.name = '脱落翼面';
    return {
      piece,
      center,
      v: V(),
      spin: V(),
      settled: false,
    };
  });

// Merge paint groups of identical finish into per-vertex colour, keeping the
// wing geometry captured above available to the debris simulation.
for (const surface of jet.children) {
  if (!Array.isArray(surface.material)) continue;
  const original = surface.geometry,
    paint = surface.material,
    flat = original.toNonIndexed(),
    rgb = new Float32Array(flat.attributes.position.count * 3);
  for (const g of original.groups) {
    const color = paint[g.materialIndex].color;
    for (let j = g.start; j < g.start + g.count; j++) color.toArray(rgb, j * 3);
  }
  flat.clearGroups();
  flat.setAttribute('color', new T.BufferAttribute(rgb, 3));
  surface.geometry = flat;
  surface.material = paint[0].clone();
  surface.material.color.setHex(0xffffff);
  surface.material.vertexColors = true;
}

const panelBatch = group(jet);

for (const part of jet.children.slice()) {
  if (
    part.isMesh &&
    !part.name &&
    !part.material.vertexColors &&
    !part.material.transparent &&
    !part.material.emissive?.getHex() &&
    part.material.isMeshStandardMaterial
  )
    panelBatch.add(part);
}

if (panelBatch.children.length) {
  const shell = bake(panelBatch);
  shell.material.roughness = 0.61;
  shell.material.metalness = 0.1;
}

const impactDirection = V(),
  impactNormal = V(),
  viewDirection = V(),
  impactView = V();

function placeImpactCamera() {
  const hit = impact.pos;
  let best = -Infinity;
  for (let k = 0; k < 8; k++) {
    const a = 0.69 + (k * Math.PI) / 4,
      dx = Math.sin(a) * 19,
      dz = Math.cos(a) * 19;
    let clearance = 12;
    for (const t of [0.18, 0.4, 0.7, 1]) {
      const h = groundAt(hit.x + t * dx, hit.z + t * dz);
      clearance = Math.min(clearance, (hit.y + 1.6 + t * 7.4 - h) / t);
    }
    const score = clearance - (0.9 * (dx * impactDirection.x + dz * impactDirection.z)) / 19;
    if (score > best) {
      best = score;
      impactView.set(dx, Math.max(9, 10 - clearance), dz);
    }
  }
}

function impactNoise(water) {
  if (!sound || !toneContext) return;
  const ctx = toneContext,
    duration = water ? 0.64 : 1.25,
    buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * duration), ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(),
    f = ctx.createBiquadFilter(),
    g = ctx.createGain(),
    t = ctx.currentTime;
  src.buffer = buf;
  f.type = 'lowpass';
  f.frequency.setValueAtTime(water ? 3900 : 2600, t);
  f.frequency.exponentialRampToValueAtTime(water ? 530 : 160, t + duration);
  g.gain.setValueAtTime(water ? 0.22 : 0.37, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}

// Water sheet tears into ballistic droplets. Smaller drops lose horizontal
// momentum faster; each tracked landing starts a short, local capillary ripple.
const dropCount = 218,
  dropStates = Array.from(
    {
      length: dropCount,
    },
    () => ({
      origin: V(),
      velocity: V(),
      radius: 0,
      drag: 0,
      delay: 0,
      land: 0,
    }),
  );

const dropMaterial = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  vertexShader: `varying vec3 n;varying vec3 eye;
 void main(){mat3 m=mat3(instanceMatrix);vec3 norm=normalize(m[0])*normal.x/length(m[0])+normalize(m[1])*normal.y/length(m[1])+normalize(m[2])*normal.z/length(m[2]);n=normalize(mat3(modelMatrix)*norm);vec4 w=modelMatrix*instanceMatrix*vec4(position,1.);eye=cameraPosition-w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: `varying vec3 n;varying vec3 eye;void main(){vec3 N=normalize(n),E=normalize(eye);float rim=pow(1.-max(dot(E,N),0.),2.4);vec3 refl=reflect(-E,N);
 float sky=smoothstep(-.35,.6,refl.y);float glint=pow(max(dot(refl,normalize(vec3(.43,.83,.38))),0.),16.);
 vec3 c=mix(vec3(.13,.43,.46),vec3(.77,.91,.89),sky*.72+rim*.22)+glint*.72;
 gl_FragColor=vec4(c,.29+rim*.37+glint*.32);
 #include <colorspace_fragment>
 }`,
});

const droplets = new T.InstancedMesh(new T.SphereGeometry(1, 9, 7), dropMaterial, dropCount);

droplets.name = '弹道水滴';

droplets.frustumCulled = false;

droplets.renderOrder = 3;

burst.add(droplets);

const landingRings = new T.InstancedMesh(
  new T.RingGeometry(0.93, 1, 28),
  new T.MeshBasicMaterial({
    color: 0xc5e9df,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
    side: T.DoubleSide,
  }),
  64,
);

landingRings.frustumCulled = false;

landingRings.name = '水滴落点';

burst.add(landingRings);

const sheetSegments = 104,
  sheetRows = 8,
  sheetPos = new Float32Array((sheetSegments + 1) * sheetRows * 3),
  sheetUv = [],
  sheetIndex = [];

for (let row = 0; row < sheetRows; row++)
  for (let i = 0; i <= sheetSegments; i++) {
    const j = row * (sheetSegments + 1) + i;
    sheetUv.push(i / sheetSegments, row / (sheetRows - 1));
    if (i && row)
      sheetIndex.push(
        j - sheetSegments - 2,
        j - 1,
        j,
        j - sheetSegments - 2,
        j,
        j - sheetSegments - 1,
      );
  }

const sheetGeometry = geometry(sheetPos, sheetIndex, sheetUv);

const sheet = mesh(
  burst,
  sheetGeometry,
  new T.ShaderMaterial({
    side: T.DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      age: {
        value: 0,
      },
    },
    vertexShader: `varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 st;uniform float age;
 void main(){float a=st.x*6.283185;float grain=.5+.5*sin(a*32.+st.y*8.)*sin(st.y*16.-a*23.);
 float rag=sin(a*17.+age)*.08+sin(a*37.)*.043;
 float h=st.y+rag;float erosion=smoothstep(.36,.97,age)*smoothstep(.27,.83,h);
 if(grain<erosion*.89)discard;
 float foam=smoothstep(.65,.96,h)*(.42+.58*grain);vec3 c=mix(vec3(.18,.52,.56),vec3(.9,.97,.91),foam);
 float opacity=(.31+.38*foam+.16*grain)*smoothstep(.0,.12,st.y)*(1.-smoothstep(.58,1.,age));
 gl_FragColor=vec4(c,opacity);
 #include <colorspace_fragment>
 }`,
  }),
);

sheet.name = '撕裂浪冠';

sheet.frustumCulled = false;

sheet.renderOrder = 2;

const dropDir = V(),
  entryAlong = V(),
  entrySide = V();

let waterGlance = 0,
  sheetPhase = 0;

function startSeaEffects(water) {
  droplets.visible = landingRings.visible = sheet.visible = water;
  if (!water) return;
  entryAlong.set(impactDirection.x, 0, impactDirection.z);
  if (entryAlong.lengthSq() < 0.0001) entryAlong.set(1, 0, 0);
  entryAlong.normalize();
  entrySide.set(-entryAlong.z, 0, entryAlong.x);
  waterGlance = Math.sqrt(Math.max(0, 1 - impactDirection.y ** 2));
  sheetPhase = Math.random() * TAU;
  for (const d of dropStates) {
    const a = Math.random() * TAU,
      scatter = Math.sin(a),
      ahead = Math.cos(a),
      u = Math.random(),
      power = impact.power;
    d.radius = 0.021 + 0.053 * Math.pow(Math.random(), 2.8);
    d.delay = 0.018 + Math.random() * 0.39;
    d.origin
      .copy(entryAlong)
      .multiplyScalar(ahead * 0.64 + waterGlance * d.delay * 4.2)
      .addScaledVector(entrySide, scatter * 0.73);
    d.origin.y = 0.22 + d.delay * 0.7;
    d.velocity
      .copy(entryAlong)
      .multiplyScalar((ahead * (2.3 + u * 2.8) + waterGlance * (2.2 + u * 2.6)) * power)
      .addScaledVector(entrySide, scatter * (3 + u * 4.4) * power);
    d.velocity.y = (2.6 + Math.random() * 5.4 + 1.8 * (1 - waterGlance)) * power;
    d.drag = 0.35 + 0.043 / d.radius;
    d.land = (d.velocity.y + Math.sqrt(d.velocity.y * d.velocity.y + 2 * 11.6 * d.origin.y)) / 11.6;
  }
}

function drawSeaEffects(t) {
  let n = 0,
    hits = 0;
  const gravity = 11.6;
  for (let i = 0; i < dropCount; i++) {
    const d = dropStates[i],
      age = t - d.delay;
    if (age <= 0) continue;
    const time = Math.min(age, d.land),
      decay = Math.exp(-d.drag * time),
      drift = (1 - decay) / d.drag;
    dummy.position.copy(d.origin);
    dummy.position.x += d.velocity.x * drift;
    dummy.position.z += d.velocity.z * drift;
    if (age >= d.land) {
      const rippleAge = age - d.land;
      if (i % 3 || rippleAge > 1.05 || hits >= 64) continue;
      dummy.position.y = 0.047;
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      const radius = 0.056 + 0.47 * rippleAge;
      dummy.scale.set(radius, radius, 1);
      if (rippleAge > 0.82) dummy.scale.multiplyScalar(Math.max(0.01, (1.05 - rippleAge) / 0.23));
      dummy.updateMatrix();
      landingRings.setMatrixAt(hits++, dummy.matrix);
      continue;
    }
    dummy.position.y += d.velocity.y * age - 0.5 * gravity * age * age;
    dropDir.set(d.velocity.x * decay, d.velocity.y - gravity * age, d.velocity.z * decay);
    const stretch = 1 + Math.min(1.9, dropDir.length() * 0.105);
    dummy.quaternion.setFromUnitVectors(worldUp, dropDir.normalize());
    dummy.scale.set(
      d.radius / Math.sqrt(stretch),
      d.radius * stretch,
      d.radius / Math.sqrt(stretch),
    );
    dummy.updateMatrix();
    droplets.setMatrixAt(n++, dummy.matrix);
  }
  droplets.count = n;
  landingRings.count = hits;
  droplets.instanceMatrix.needsUpdate = landingRings.instanceMatrix.needsUpdate = true;
  const age = t / 1.17;
  sheet.visible = age < 1;
  if (!sheet.visible) return;
  const attr = sheet.geometry.attributes.position,
    amp = impact.power * Math.sin(Math.PI * Math.min(1, age) ** 0.67);
  for (let i = 0; i <= sheetSegments; i++) {
    const a = (TAU * i) / sheetSegments,
      cs = Math.cos(a),
      sn = Math.sin(a),
      edge =
        0.75 +
        0.21 * Math.sin(7 * a + sheetPhase) +
        0.13 * Math.sin(13 * a - sheetPhase) +
        0.16 * Math.sin(4 * a);
    for (let j = 0; j < sheetRows; j++) {
      const u = j / (sheetRows - 1),
        rad = 0.62 + t * 2.85 + u * (0.38 + 1.4 * t) + 0.18 * u * u * Math.sin(a * 15 + sheetPhase);
      const along = rad * cs * (1 + 0.32 * waterGlance) + t * waterGlance * (1.45 + 0.9 * u);
      const side = rad * sn * (1 + waterGlance * 0.16),
        y =
          0.035 +
          amp * (u * (2.15 + 0.77 * waterGlance * sn * sn) * edge + 0.36 * Math.sin(Math.PI * u));
      attr.setXYZ(
        j * (sheetSegments + 1) + i,
        entryAlong.x * along + entrySide.x * side,
        y,
        entryAlong.z * along + entrySide.z * side,
      );
    }
  }
  attr.needsUpdate = true;
  sheet.material.uniforms.age.value = age;
}

function seedImpact(hit) {
  const water = hit.water;
  impactDirection.copy(forward).applyQuaternion(rig.quaternion);
  impactNormal.copy(hit.normal || worldUp);
  if (impactNormal.dot(impactDirection) > 0) impactNormal.negate();
  const speed = clamp(
      (impact.own ? flightState.actualSpeed : rescueState.departureSpeed) / cruise,
      0.65,
      2,
    ),
    incidence = Math.abs(impactDirection.dot(impactNormal));
  impact.power = clamp(0.6 + 0.42 * speed + 0.28 * incidence, 0.7, 1.7);
  impact.duration = water ? 4.6 : 9;
  for (const p of plumes) {
    const i = p.i,
      a = Math.random() * TAU,
      u = Math.random(),
      side = V(Math.cos(a), 0, Math.sin(a));
    p.type = water ? 3 : i < 25 ? 0 : i < 60 ? 1 : 2;
    p.seed = Math.random() * 160;
    p.start = p.type === 1 ? 0.1 + u * 2.0 : u * (p.type === 2 ? 0.24 : 0.26);
    p.life =
      p.type === 0
        ? 0.65 + u * 0.8
        : p.type === 1
          ? 3.4 + u * 3.4
          : p.type === 2
            ? 1.9 + u * 1.5
            : 1.1 + u * 1.6;
    p.size =
      (water ? 0.6 : 1) *
      impact.power *
      (p.type === 0
        ? 2.6 + 2 * u
        : p.type === 1
          ? 3 + 3 * u
          : p.type === 2
            ? 2.4 + 2 * u
            : 1.2 + 2 * u);
    p.local.copy(side).multiplyScalar((p.type === 1 ? 1.1 : 0.7) * Math.random());
    p.local.y = 0.2;
    p.v
      .copy(side)
      .multiplyScalar((p.type === 2 ? 4.5 : p.type === 3 ? 3.8 : 2.2) * (0.4 + u))
      .addScaledVector(impactDirection, water ? 2.3 : 2.8)
      .addScaledVector(impactNormal, water ? 3.1 : 2);
    p.v.y = Math.max(0.5, p.v.y) + (p.type === 1 ? 1.8 : p.type === 3 ? 2.6 : 1.3) * u;
  }
  for (const [i, part] of wingDebris.entries()) {
    const obj = part.piece;
    obj.visible = !water;
    part.settled = false;
    obj.position
      .copy(part.center)
      .applyQuaternion(rig.quaternion)
      .add(rig.position)
      .sub(impact.pos);
    obj.quaternion.copy(rig.quaternion);
    part.v
      .copy(impactDirection)
      .multiplyScalar(4.5 * speed)
      .addScaledVector(impactNormal, 4.3 + i * 0.4)
      .addScaledVector(
        V(0, 0, Math.sign(part.center.z)).applyQuaternion(rig.quaternion),
        2.4 + i * 0.3,
      );
    part.spin.set(i % 2 ? 2 : -2, 1.3 + i * 0.26, (i % 2 ? -1 : 1) * 3.7);
  }
  startSeaEffects(water);
  if (impact.own) placeImpactCamera();
  impactNoise(water);
}

function drawImpact(t, dt) {
  const water = impact.water;
  if (water) drawSeaEffects(t);
  camera.getWorldDirection(viewDirection);
  for (const p of plumes) {
    const a = Math.max(0, t - p.start),
      drag = 1 - Math.exp(-a * 1.35);
    p.age = a / p.life;
    p.p.copy(p.local).addScaledVector(p.v, drag * impact.power);
    if (p.type === 1) {
      p.p.y += 1.24 * a + 0.12 * a * a;
      p.p.x += 0.6 * a;
      p.p.z += 0.21 * a;
    } else if (water) {
      p.p.y = Math.max(0.05, p.p.y + 1.6 * a - 2.85 * a * a);
    } else if (p.type === 2) {
      p.p.y = Math.max(0.16, p.p.y - 0.7 * a);
    } else p.p.y += a * 0.81;
    p.depth = p.p.dot(viewDirection);
  }
  plumes.sort((a, b) => b.depth - a.depth);
  for (let i = 0; i < plumes.length; i++) {
    const p = plumes[i],
      u = p.age;
    centers.setXYZ(i, p.p.x, p.p.y, p.p.z);
    styles.setXYZW(
      i,
      u <= 0 || u >= 1 || (water && p.i % 4 !== 0) ? 0 : p.size * (0.53 + 1.55 * Math.sqrt(u)),
      u,
      p.type,
      p.seed,
    );
  }
  centers.needsUpdate = styles.needsUpdate = true;
  for (const part of wingDebris) {
    if (water || part.settled) continue;
    const obj = part.piece;
    part.v.y -= 9.7 * dt;
    obj.position.addScaledVector(part.v, dt);
    obj.rotateX(part.spin.x * dt);
    obj.rotateY(part.spin.y * dt);
    obj.rotateZ(part.spin.z * dt);
    const y =
      groundAt(impact.pos.x + obj.position.x, impact.pos.z + obj.position.z) - impact.pos.y + 0.18;
    if (obj.position.y <= y && part.v.y < 0) {
      obj.position.y = y;
      part.v.y *= -0.22;
      part.v.x *= 0.45;
      part.v.z *= 0.45;
      part.spin.multiplyScalar(0.38);
      if (part.v.length() < 1.35) {
        part.settled = true;
        obj.rotation.set(0.09, obj.rotation.y, 0.035);
      }
    }
  }
}

function beginImpact(hit, own) {
  if (own) challenge.end('碰撞');
  impact.active = impact.locked = true;
  impact.age = 0;
  impact.water = hit.water;
  impact.own = own;
  impact.pos.copy(hit.point);
  impact.entry.copy(rig.position);
  impact.last = hit.water ? '飞机入海' : hit.label || '撞山坠毁';
  burst.visible = true;
  burst.position.copy(hit.point);
  seedImpact(hit);
  fire.visible = false;
  rig.visible = hit.water;
  if (own) {
    resetStick();
    keys.clear();
  }
  for (let i = 0; i < effectCount; i++) {
    const p = particles[i],
      a = Math.random() * TAU,
      u = Math.random(),
      jet = i < 28;
    const speed = hit.water ? 2 + 7 * u : 2 + 9 * u;
    p.v.set(
      Math.cos(a) * speed,
      hit.water ? 3 + Math.random() * 12 : 2 + Math.random() * (jet ? 8 : 4),
      Math.sin(a) * speed,
    );
    p.size = hit.water
      ? 0.045 + Math.random() * 0.15
      : jet
        ? 0.21 + Math.random() * 0.58
        : 0.14 + Math.random() * 0.45;
    p.life = 0.65 + Math.random() * (jet ? 1.6 : 3.5);
    p.seed = Math.random() * TAU;
  }
  if (own) {
    flightState.mode = 'crashed';
    flightState.actualSpeed = 0;
    viewState.camMode = 0;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
    viewState.first = true;
    refresh();
  }
  feedback(
    own
      ? hit.water
        ? '入海 · 水花冲击'
        : '撞击 · 机体解体'
      : hit.water
        ? '弃机已落海'
        : '弃机已撞击地形或物体',
  );
  tone(hit.water ? 185 : 110, 23, 0.65, 'sawtooth', 0.075);
  buzz([45, 30, 75]);
}

function updateImpact(dt) {
  if (!impact.active) return;
  impact.age += dt;
  const t = impact.age,
    water = impact.water;
  drawImpact(t, dt);
  if (water && t < 1.1) {
    rig.position
      .copy(impact.entry)
      .addScaledVector(impact.own ? velocity : freeJetVelocity, Math.min(0.22, t) * 0.48);
    rig.position.y = impact.entry.y - 2 * t - 3 * t * t;
    rig.rotateZ(-dt * 0.38);
    rig.visible = true;
  } else rig.visible = false;
  fragments.count = water ? 0 : 16;
  for (let i = 0; i < fragments.count; i++) {
    const p = particles[i],
      u = t / p.life,
      smoky = !water && i >= 40;
    const age = smoky ? Math.max(0, t - 0.11) : t,
      drag = 1 - Math.exp(-age * 1.18);
    dummy.position.set(
      p.v.x * drag * (smoky ? 0.52 : 1),
      smoky ? age * (1.4 + p.v.y * 0.38) : p.v.y * age - (water ? 6.8 : 5.1) * age * age,
      p.v.z * drag * (smoky ? 0.52 : 1),
    );
    const size =
      p.size *
      (smoky ? 0.48 + t * 0.96 : 1 + 0.5 * Math.sin(Math.min(1, u) * Math.PI)) *
      clamp((1 - u) * 4, 0, 1);
    const ember = water ? size : size * 0.13;
    dummy.scale.set(ember, water ? size * (1.1 + 2 * Math.max(0, 1 - u)) : ember, ember);
    dummy.rotation.set(p.seed + t * 1.7, p.seed * 0.7 + t, 0);
    dummy.updateMatrix();
    fragments.setMatrixAt(i, dummy.matrix);
    if (water) fxColor.setHex(i % 3 ? 0xe8f4df : 0x80ccd0);
    else if (smoky) fxColor.setHex(i % 3 ? 0x69635e : 0x443f40);
    else if (i < 27) fxColor.setHex(u < 0.26 ? 0xffdf82 : u < 0.62 ? 0xff8940 : 0xc94f32);
    else fxColor.setHex(i % 2 ? red : navy);
    fragments.setColorAt(i, fxColor);
  }
  fragments.instanceMatrix.needsUpdate = true;
  if (fragments.instanceColor) fragments.instanceColor.needsUpdate = true;
  for (let i = 0; i < ripples.length; i++) {
    const age = t - 0.24 * i,
      m = ripples[i];
    m.visible = water && age >= 0 && age < 3.4;
    m.position.y = 0.07 + 0.015 * i;
    const radius = Math.max(0.01, 1 + age * (3.7 - i * 0.3));
    m.scale.set(radius * (1 + 0.16 * waterGlance), radius, 0.48);
    m.rotation.z = -Math.atan2(entryAlong.z, entryAlong.x);
    m.material.opacity = clamp(0.32 - age * 0.096, 0, 0.32);
  }
  accentBurst(t, water);
  if (t > impact.duration) {
    impact.active = false;
    burst.visible = false;
  }
}

const brokenParts = new T.InstancedMesh(
  new T.BoxGeometry(1, 1, 1),
  mat(0xffffff, {
    metalness: 0.2,
  }),
  15,
);

brokenParts.frustumCulled = false;

burst.add(brokenParts);

const flash = mesh(
  burst,
  new T.SphereGeometry(1, 30, 20),
  new T.MeshBasicMaterial({
    color: 0xffd78a,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: T.AdditiveBlending,
  }),
);

function accentBurst(t, water) {
  flash.visible = !water && t < 0.19;
  flash.position.y = 0.55;
  flash.scale.setScalar(0.24 + 1.45 * Math.sin(Math.min(1, t / 0.44) * Math.PI * 0.7));
  flash.material.opacity = Math.max(0, 0.85 - 1.9 * t);
  brokenParts.visible = !water && t < 2.8;
  if (!brokenParts.visible) return;
  for (let i = 0; i < 15; i++) {
    const p = particles[30 + i],
      f = Math.exp(-t * 0.65);
    dummy.position.set(p.v.x * t * f, p.v.y * t - 3.9 * t * t + 0.25, p.v.z * t * f);
    dummy.rotation.set(p.seed + 4 * t, p.seed * 0.9 + t * 3, 2 * t + i);
    const sz = p.size * (1 - Math.min(1, t / 2.8));
    dummy.scale.set(sz * (i % 3 ? 1.7 : 3), sz * 0.22, sz * (i % 3 ? 0.84 : 1.7));
    dummy.updateMatrix();
    brokenParts.setMatrixAt(i, dummy.matrix);
    brokenParts.setColorAt(i, fxColor.setHex([red, navy, ivory][i % 3]));
  }
  brokenParts.instanceMatrix.needsUpdate = true;
  brokenParts.instanceColor.needsUpdate = true;
}

export { beginImpact, burst, impactView, updateImpact };
