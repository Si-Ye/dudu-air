import * as T from 'three';
import { group, mat, mesh } from '../core/geometry.js';
import { scene } from '../core/renderer.js';
import { random } from '../world/terrain.js';
import { V, clamp, smooth, wrap } from '../core/math.js';
import { rig } from '../models/aircraft.js';
import { flightState } from '../state/session.js';
import { windAt, windWork } from '../world/wind.js';
import { impact } from '../state/impact.js';
import { airborne, forward, worldUp } from '../simulation/flight-context.js';
import { localRight } from '../simulation/flight-context.js';
import { nearestCoord } from '../world/harbors.js';
import { beforeP } from '../world/collision.js';

const cloudGeo = new T.IcosahedronGeometry(1, 2),
  cloudMat = mat(0xfff5df, {
    roughness: 1,
    flatShading: false,
  });

cloudGeo.computeVertexNormals();

// Shared smooth normals across the non-indexed icosphere.
cloudGeo.setAttribute('normal', cloudGeo.attributes.position.clone());

const cloudSeeds = [
  [48, 33, 1, 3.4],
  [75, 42, 15, 3.1],
  [-55, 44, -76, 4.2],
  [37, 50, -100, 4.6],
  [85, 67, -113, 6],
  [-30, 75, -147, 6.3],
  [59, 26, -56, 2.8],
  [-20, 23, -80, 3.1],
  [-105, 37, -90, 4.8],
];

const clouds = group(scene),
  cloudData = [];

for (let i = 0; i < 38; i++) {
  const [x, y, z, r] = cloudSeeds[i] || [
    (random() - 0.5) * 500,
    17 + random() * 72,
    -52 - random() * 160,
    2.4 + random() * 4.9,
  ];
  for (let j = -3; j <= 3; j++) {
    const size = r * (0.43 + 0.48 * (1 - Math.abs(j) / 3) + 0.17 * random());
    cloudData.push([
      x + j * r * 0.88,
      y + size * 0.33 + random() * r * 0.45,
      z + random() * 2,
      size * (1.25 + random() * 0.4),
      size * 0.68,
      size * 0.88,
    ]);
  }
}

const cloudMesh = new T.InstancedMesh(cloudGeo, cloudMat, cloudData.length);

clouds.add(cloudMesh);

cloudMesh.frustumCulled = false;

const dummy = new T.Object3D();

// Wake segments live in world space. A downwash core opens behind the fuselage,
// then drifts with the wind and loses definition as surrounding cloud mixes in.
const wakeSlots = 20,
  wakeLife = 12;

const driftByCloud = Array.from(
  {
    length: 38,
  },
  () => V(),
);

const wakes = Array.from(
  {
    length: wakeSlots,
  },
  (_, index) => ({
    index,
    a: new T.Vector4(0, 0, 0, -1),
    b: V(),
    birth: -100,
    last: -100,
  }),
);

const cloudCells = cloudData.map(() => [0, 0, 0, 1, 1, 1]),
  wakeMask = new T.InstancedBufferAttribute(new Float32Array(cloudData.length), 1);

cloudGeo.setAttribute('wakeMask', wakeMask);

cloudMesh.name = '积云与尾流';

let wakeIndex = -1,
  previousInCloud = false;

function wakeDistance(p, x, y, z) {
  const vx = p.b.x - p.a.x,
    vy = p.b.y - p.a.y,
    vz = p.b.z - p.a.z;
  const t = clamp(
    ((x - p.a.x) * vx + (y - p.a.y) * vy + (z - p.a.z) * vz) /
      (vx * vx + vy * vy + vz * vz + 0.001),
    0,
    1,
  );
  return Math.hypot(x - p.a.x - t * vx, (y - p.a.y - t * vy) * 1.12, z - p.a.z - t * vz);
}

// Stripped wisps retain their world positions after the aircraft leaves.
// The opposed circulations are around the aircraft's flight axis, including
// steep climbs and inverted flight, not around a fixed vertical axis.
const parcelCount = 136,
  parcels = Array.from(
    {
      length: parcelCount,
    },
    () => ({
      origin: V(),
      side: V(),
      up: V(),
      forward: V(),
      age: 99,
      life: 1,
      sign: 1,
      radius: 1,
      phase: 0,
    }),
  );

const parcelGeo = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));

const parcelCenters = new T.InstancedBufferAttribute(new Float32Array(parcelCount * 3), 3);

const parcelStyles = new T.InstancedBufferAttribute(new Float32Array(parcelCount * 4), 4);

parcelGeo.setAttribute('centerAt', parcelCenters);

parcelGeo.setAttribute('shape', parcelStyles);

parcelGeo.instanceCount = 0;

const cloudWisps = mesh(
  scene,
  parcelGeo,
  new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      haze: {
        value: new T.Color(0xd5e3df),
      },
    },
    vertexShader: `attribute vec3 centerAt;attribute vec4 shape;varying vec2 p;varying vec4 s;varying float dist;
 void main(){s=shape;p=uv*2.-1.;vec4 q=viewMatrix*vec4(centerAt,1.);dist=-q.z;q.xy+=position.xy*shape.xy;gl_Position=projectionMatrix*q;}`,
    fragmentShader: `varying vec2 p;varying vec4 s;varying float dist;uniform vec3 haze;
 float h(vec2 k){return fract(sin(dot(k,vec2(127.1,311.7)))*43758.5453);}
 float n(vec2 k){vec2 i=floor(k),f=fract(k);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+1.),f.x),f.y);}
 void main(){vec2 k=p*2.3+vec2(s.w,-s.w*.17);float f=.65*n(k)+.35*n(k*2.13);
 float mass=smoothstep(.0,.77,1.-dot(p,p)+(f-.6)*1.24)*(1.-smoothstep(.70,1.,dot(p,p)));
 float alpha=mass*s.z*smoothstep(.6,3.,dist);if(alpha<.012)discard;
 vec3 c=mix(vec3(.64,.73,.73),vec3(1.,.96,.83),clamp(.59+.26*p.y+.32*f,0.,1.));
 gl_FragColor=vec4(mix(c,haze,smoothstep(45.,200.,dist)*.68),alpha);
 #include <colorspace_fragment>
 }`,
  }),
);

cloudWisps.name = '被翼尖卷走的云絮';

cloudWisps.frustumCulled = false;

cloudWisps.renderOrder = 2;

const cloudMotion = cloudData.map(() => ({
  offset: V(),
  velocity: V(),
  loss: 0,
}));

const probeSide = V(),
  probeUp = V(),
  probeFront = V(),
  samplePos = V(),
  parcelPos = V(),
  toCell = V();

let emitDebt = 0,
  parcelIndex = 0;

function cloudContact(i, dt) {
  const c = cloudCells[i],
    m = cloudMotion[i],
    px = c[0] - rig.position.x,
    py = c[1] - rig.position.y,
    pz = c[2] - rig.position.z;
  if (Math.abs(px) > c[3] + 7 || Math.abs(py) > c[4] + 7 || Math.abs(pz) > c[5] + 7) return false;
  toCell.set(px, py, pz);
  const side = clamp(toCell.dot(probeSide), -4.5, 4.5),
    nose = clamp(toCell.dot(probeFront), -1.3, 3.2);
  samplePos.copy(rig.position).addScaledVector(probeSide, side).addScaledVector(probeFront, nose);
  const d =
    ((samplePos.x - c[0]) / (c[3] + 0.48)) ** 2 +
    ((samplePos.y - c[1]) / (c[4] + 0.42)) ** 2 +
    ((samplePos.z - c[2]) / (c[5] + 0.48)) ** 2;
  if (d >= 1) return false;
  const force = (1 - d) * (0.74 + 0.26 * flightState.mult),
    sign = side === 0 ? (i % 2 ? 1 : -1) : Math.sign(side);
  m.velocity
    .addScaledVector(probeSide, sign * force * 15 * dt)
    .addScaledVector(probeUp, -force * 2 * dt)
    .addScaledVector(probeFront, force * 4 * dt);
  m.loss = Math.min(0.74, m.loss + dt * force * 1.8);
  if (emitDebt >= 1) {
    const p = parcels[parcelIndex++ % parcelCount];
    emitDebt--;
    p.origin
      .copy(samplePos)
      .lerp(toCell.set(c[0], c[1], c[2]), 0.31)
      .addScaledVector(probeUp, (Math.random() - 0.5) * 0.7);
    const particleSign =
      Math.abs(side) < Math.min(1.8, c[5] * 0.58) ? (parcelIndex % 2 ? 1 : -1) : sign;
    p.origin.addScaledVector(probeSide, particleSign * Math.min(1.2, c[5] * 0.32));
    p.side.copy(probeSide);
    p.up.copy(probeUp);
    p.forward.copy(probeFront);
    p.sign = particleSign;
    p.phase = Math.random() * 1.7;
    p.wind = windAt(p.origin.x, p.origin.y, p.origin.z, flightState.clock, p.wind || V());
    p.age = 0;
    p.life = 3.1 + Math.random() * 2.7;
    p.radius = (0.9 + Math.random() * 0.95) * Math.min(1.5, c[4] / 1.5);
  }
  return true;
}

function drawWisps(dt) {
  let count = 0;
  for (const p of parcels) {
    p.age += dt;
    if (p.age >= p.life) continue;
    const a = p.age,
      u = a / p.life,
      e = 1 - Math.exp(-a * 0.86),
      spin = 2.15 * a + p.phase;
    parcelPos
      .copy(p.origin)
      .addScaledVector(p.side, p.sign * e * (3.9 + 1.15 * Math.cos(spin)))
      .addScaledVector(p.up, e * (1.18 * Math.sin(spin) - 0.31 * a))
      .addScaledVector(p.forward, 1.5 * e);
    if (p.wind) parcelPos.addScaledVector(p.wind, a);
    parcelCenters.setXYZ(count, parcelPos.x, parcelPos.y, parcelPos.z);
    parcelStyles.setXYZW(
      count,
      p.radius * (1.8 + 1.55 * u),
      p.radius * (1.5 + 0.7 * u),
      0.68 * smooth(a / 0.3) * (1 - smooth(u)),
      p.phase * 27 + a * 0.15,
    );
    count++;
  }
  parcelGeo.instanceCount = count;
  parcelCenters.needsUpdate = parcelStyles.needsUpdate = true;
}

function updateClouds(anchor, dt) {
  let touching = false;
  const crossing =
    dt > 0 &&
    !impact.locked &&
    rig.visible &&
    (airborne() || flightState.mode === 'jump' || flightState.mode === 'chute');
  if (dt) {
    probeSide.copy(localRight).applyQuaternion(rig.quaternion);
    probeUp.copy(worldUp).applyQuaternion(rig.quaternion);
    probeFront.copy(forward).applyQuaternion(rig.quaternion);
    emitDebt = Math.min(3, emitDebt + dt * 32);
  }
  for (let i = 0; i < cloudData.length; i++) {
    const [x, y, z, sx, sy, sz] = cloudData[i],
      c = cloudCells[i];
    const drift = driftByCloud[Math.floor(i / 7)];
    if (dt && i % 7 === 0) {
      const mid = cloudData[i + 3],
        wx = nearestCoord(mid[0] + drift.x, anchor.x, 500),
        wz = nearestCoord(mid[2] + drift.z, anchor.z, 480);
      drift.addScaledVector(windAt(wx, mid[1], wz, flightState.clock, windWork), dt);
    }
    c[0] = anchor.x + wrap(x + drift.x - anchor.x + 250, 500) - 250;
    c[1] = y + 0.14 * Math.sin(flightState.clock * 0.13 + i * 0.19);
    c[2] = anchor.z + wrap(z + drift.z - anchor.z + 240, 480) - 240;
    c[3] = sx;
    c[4] = sy;
    c[5] = sz;
    const m = cloudMotion[i];
    if (dt) {
      m.velocity.addScaledVector(m.offset, -0.55 * dt).multiplyScalar(Math.exp(-0.95 * dt));
      m.offset.addScaledVector(m.velocity, dt);
      m.loss *= Math.exp(-dt * 0.34);
    }
    c[0] += m.offset.x;
    c[1] += m.offset.y;
    c[2] += m.offset.z;
    if (crossing && cloudContact(i, dt)) touching = true;
    c[3] *= 1 - m.loss * 0.6;
    c[4] *= 1 - m.loss * 0.72;
    c[5] *= 1 - m.loss * 0.6;
  }
  if (dt) {
    for (const w of wakes) {
      const age = flightState.clock - w.last;
      w.a.w = age < wakeLife ? age : -1;
      if (w.a.w < 0) continue;
      const sink = 0.24 * Math.exp(-age * 0.27);
      windAt(w.b.x, w.b.y, w.b.z, flightState.clock, windWork);
      w.a.x += windWork.x * dt;
      w.b.x += windWork.x * dt;
      w.a.z += windWork.z * dt;
      w.b.z += windWork.z * dt;
      w.a.y -= sink * dt;
      w.b.y -= sink * dt;
    }
    if (touching) {
      let w = wakes[wakeIndex];
      if (
        !previousInCloud ||
        !w ||
        flightState.clock - w.birth > 0.29 ||
        w.b.distanceTo(beforeP) > 4
      ) {
        wakeIndex = (wakeIndex + 1) % wakeSlots;
        w = wakes[wakeIndex];
        w.a.set(beforeP.x, beforeP.y, beforeP.z, 0);
        w.birth = flightState.clock;
      }
      w.b.copy(rig.position);
      w.last = flightState.clock;
      w.a.w = 0;
    }
    previousInCloud = touching;
  }
  dummy.rotation.set(0, 0, 0);
  for (let i = 0; i < cloudCells.length; i++) {
    const c = cloudCells[i];
    let strength = 0,
      pushX = 0,
      pushZ = 0,
      firstWake = -1,
      secondWake = -1,
      secondStrength = 0;
    for (const w of wakes) {
      if (
        w.a.w < 0 ||
        Math.abs(c[0] - w.b.x) > c[3] + 12 ||
        Math.abs(c[1] - w.b.y) > c[4] + 9 ||
        Math.abs(c[2] - w.b.z) > c[5] + 12
      )
        continue;
      const d = wakeDistance(w, c[0], c[1], c[2]),
        life = 1 - smooth(w.a.w / wakeLife);
      const influence = life * clamp(1 - d / (Math.max(c[3], c[5]) + 6), 0, 1);
      if (influence > strength) {
        secondWake = firstWake;
        secondStrength = strength;
        firstWake = w.index;
        strength = influence;
        const dx = w.b.x - w.a.x,
          dz = w.b.z - w.a.z,
          len = Math.hypot(dx, dz) || 1;
        const side = (c[0] - w.b.x) * -dz + (c[2] - w.b.z) * dx >= 0 ? 1 : -1;
        const curl = side * (1 - Math.exp(-w.a.w * 2.2));
        pushX = (-dz / len) * curl;
        pushZ = (dx / len) * curl;
      } else if (influence > secondStrength) {
        secondWake = w.index;
        secondStrength = influence;
      }
    }
    c[0] += pushX * strength * 1.7;
    c[2] += pushZ * strength * 1.7;
    c[1] -= strength * (Math.abs(pushX) + Math.abs(pushZ)) * 0.32;
    c[3] *= 1 + 0.07 * strength;
    c[4] *= 1 - 0.13 * strength;
    dummy.position.set(c[0], c[1], c[2]);
    dummy.scale.set(c[3], c[4], c[5]);
    dummy.updateMatrix();
    cloudMesh.setMatrixAt(i, dummy.matrix);
    wakeMask.setX(i, strength > 0 ? 1 : 0);
    nearestWakeIds.setXY(i, firstWake, secondWake);
  }
  cloudMesh.instanceMatrix.needsUpdate = nearestWakeIds.needsUpdate = wakeMask.needsUpdate = true;
  drawWisps(dt);
}

// Integrate optical thickness across each ellipsoidal parcel. Its surface is
// only a ray bound, so thin edges and excavated channels fade continuously.
const nearestWakeIds = new T.InstancedBufferAttribute(
  new Float32Array(cloudCells.length * 2).fill(-1),
  2,
);

cloudGeo.setAttribute('nearestWake', nearestWakeIds);

cloudMesh.material = new T.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: T.DoubleSide,
  forceSinglePass: true,
  uniforms: {
    startPts: {
      value: wakes.map((w) => w.a),
    },
    endPts: {
      value: wakes.map((w) => w.b),
    },
  },
  vertexShader: `attribute vec2 nearestWake;varying vec2 ids;varying vec3 center;varying vec3 radii;varying vec3 surface;
 void main(){mat4 m=modelMatrix*instanceMatrix;center=m[3].xyz;radii=vec3(length(m[0].xyz),length(m[1].xyz),length(m[2].xyz));surface=(m*vec4(position,1.)).xyz;ids=nearestWake;gl_Position=projectionMatrix*viewMatrix*vec4(surface,1.);}`,
  fragmentShader: `uniform vec4 startPts[20];uniform vec3 endPts[20];varying vec2 ids;varying vec3 center;varying vec3 radii;varying vec3 surface;
 float hash3(vec3 p){p=fract(p*.1031);p+=dot(p,p.yxz+33.33);return fract((p.x+p.y)*p.z);}
 float vapor(vec3 v){vec3 k=floor(v),s=fract(v);s=s*s*(3.-2.*s);
 return mix(mix(mix(hash3(k),hash3(k+vec3(1,0,0)),s.x),mix(hash3(k+vec3(0,1,0)),hash3(k+vec3(1,1,0)),s.x),s.y),
 mix(mix(hash3(k+vec3(0,0,1)),hash3(k+vec3(1,0,1)),s.x),mix(hash3(k+vec3(0,1,1)),hash3(k+vec3(1,1,1)),s.x),s.y),s.z);}
 float hollow(vec3 point,int j){
 if(j<0)return 0.;vec4 a=startPts[j];if(a.w<0.)return 0.;
 vec3 v=endPts[j]-a.xyz,q=point-a.xyz;q-=v*clamp(dot(q,v)/(dot(v,v)+.0001),0.,1.);
 float mixing=1.-smoothstep(.7,12.,a.w);
 float eddy=.48*sin(point.y*1.2+a.w)*sin(point.z*.91+point.x*.31-a.w*.7);
 return (1.-smoothstep(1.9,4.8,length(q)+eddy))*mixing;
 }
 void main(){vec3 eye=(cameraPosition-center)/radii;bool inside=dot(eye,eye)<1.;
 if(gl_FrontFacing==inside)discard;vec3 ray=normalize(surface-cameraPosition),d=ray/radii;
 float aa=dot(d,d),b=dot(d,eye),disc=b*b-aa*(dot(eye,eye)-1.);if(disc<=0.)discard;
 float root=sqrt(disc),enter=max(0.,(-b-root)/aa),leave=(-b+root)/aa,span=leave-enter;
 float mass=0.,light=0.;
 if(ids.x<0. && enter>68.){
   vec3 p=cameraPosition+ray*(enter+.50*span);vec3 local=(p-center)/radii;
   float n=vapor((p-center)*.72+center*.13);
   mass=3.4*smoothstep(-.03,.56,1.-dot(local,local)+(n-.54)*.64);
   light=mass*clamp(.54+.33*local.y+.16*local.z+.24*(n-.5),0.,1.);
 }else for(int i=0;i<4;i++){
 vec3 p=cameraPosition+ray*(enter+span*(float(i)+.5)*.25),local=(p-center)/radii;
 float n=vapor((p-center)*.72+center*.13);
 float density=smoothstep(-.04,.48,1.-dot(local,local)+(n-.54)*.68);
 density*=1.-max(hollow(p,int(ids.x)),hollow(p,int(ids.y)));
 mass+=density;light+=density*clamp(.54+.33*local.y+.16*local.z+.24*(n-.5),0.,1.);
 }
 float alpha=(1.-exp(-mass*span*.145))*smoothstep(.16,1.35,leave);
 if(alpha<.012)discard;
 vec3 col=mix(vec3(.48,.61,.62),vec3(1.,.96,.82),clamp(light/max(.001,mass),0.,1.));
 col=mix(col,vec3(.62,.76,.75),smoothstep(75.,320.,enter)*.64);
 gl_FragColor=vec4(col,alpha);
 #include <colorspace_fragment>
 }`,
});

function cloudDepth(p) {
  let density = 0;
  for (const [x, y, z, rx, ry, rz] of cloudCells) {
    if (Math.abs(y - p.y) > ry * 1.2) continue;
    const d = ((x - p.x) / rx) ** 2 + ((y - p.y) / ry) ** 2 + ((z - p.z) / rz) ** 2;
    if (d < 1.3) density = Math.max(density, clamp((1.3 - d) * 1.7, 0, 1));
  }
  if (!density) return 0;
  // Freshly struck cloud still envelops the cockpit before the vortex matures.
  let clear = 0;
  for (const w of wakes) {
    if (w.a.w < 0) continue;
    clear = Math.max(
      clear,
      (1 - smooth(wakeDistance(w, p.x, p.y, p.z) / 4.5)) *
        (1 - smooth(w.a.w / wakeLife)) *
        smooth(w.a.w / 0.45),
    );
  }
  return density * (1 - clear);
}

export { cloudDepth, updateClouds };
