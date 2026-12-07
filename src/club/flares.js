import * as T from 'three';
import { scene } from '../core/renderer.js';
import { quality } from '../ui/quality.js';
import { feedback } from '../ui/feedback.js';
import { playSound } from './audio/manager.js';
import { rig } from '../models/aircraft.js';
import { airborne } from '../simulation/flight-context.js';
import { flightState } from '../state/session.js';
import { clubActive } from './client/mode.js';
import { FLARE_RELEASE_SECONDS } from './shared/weapons.js';
import { keyLabel } from '../ui/input-bindings.js';

const capacity = 864, trailSamples = 6;
const positions = new Float32Array(capacity * trailSamples * 3);
const tangents = new Float32Array(positions.length);
const glows = new Float32Array(capacity * trailSamples * 2);
const particles = Array.from({length:capacity}, () => ({
  position:new T.Vector3(), velocity:new T.Vector3(), age:0, lifetime:0,
}));
const emitters = new Map();
let completed = new WeakMap();
const geo = new T.BufferGeometry();
geo.setDrawRange(0,0);
geo.setAttribute('position',new T.BufferAttribute(positions,3).setUsage(T.DynamicDrawUsage));
geo.setAttribute('drift',new T.BufferAttribute(tangents,3).setUsage(T.DynamicDrawUsage));
geo.setAttribute('glow',new T.BufferAttribute(glows,2).setUsage(T.DynamicDrawUsage));
const points = new T.Points(geo,new T.ShaderMaterial({
  vertexShader:`
    attribute vec2 glow;
    attribute vec3 drift;
    varying float energy;
    varying vec2 axis;
    void main(){
      energy=glow.x;
      vec4 p=modelViewMatrix*vec4(position,1.);
      vec3 v=mat3(modelViewMatrix)*drift;
      vec2 direction=v.xy-p.xy*v.z/min(-.01,p.z);
      direction.y=-direction.y;
      axis=direction/max(.001,length(direction));
      gl_Position=projectionMatrix*p;
      gl_PointSize=glow.y*clamp(940./max(1.,-p.z),5.,70.);
    }`,
  fragmentShader:`
    varying float energy;
    varying vec2 axis;
    void main(){
      vec2 xy=gl_PointCoord*2.-1.;
      float along=dot(xy,axis), across=dot(xy,vec2(-axis.y,axis.x));
      float radius=dot(xy,xy);
      if(radius>1.)discard;
      float tail=exp(-2.5*(along+.27)*(along+.27)-19.*across*across);
      float core=exp(-18.*dot(xy-.17*axis,xy-.17*axis));
      vec3 color=vec3(1.,.30,.035)*tail+vec3(1.,.90,.65)*core*1.8;
      gl_FragColor=vec4(color,energy*(1.-radius));
    }`,
  transparent:true,depthWrite:false,toneMapped:false,
  // Flare light adds radiance while preserving the reflection's surface coverage.
  blending:T.CustomBlending,blendSrc:T.SrcAlphaFactor,blendDst:T.OneFactor,
  blendSrcAlpha:T.ZeroFactor,blendDstAlpha:T.OneFactor,
}));
points.name='干扰弹光迹';
points.frustumCulled=false;
points.visible=false;
scene.add(points);
let cursor = 0, soloRelease = 0;

function burst(source) {
  const pairs=[1,2,3][quality.level] ?? 2;
  for(let pair=0;pair<pairs;pair++) {
    const spread=4.5+Math.random()*5, rise=1.8+Math.random()*3.4, drift=-2-Math.random()*3;
    for(const side of [-1,1]) {
      const p=particles[cursor++ % capacity];
      p.age=0;
      p.lifetime=2.3+Math.random()*.8;
      p.position.set(-2,-.3,side*1.2).applyQuaternion(source.quaternion).add(source.position);
      p.velocity.set(drift,rise,side*spread).applyQuaternion(source.quaternion);
    }
  }
  points.visible=true;
}

export function emitFlares(source, release, seconds = FLARE_RELEASE_SECONDS) {
  if (!(seconds > 0) || !source?.visible || (completed.get(source) ?? -Infinity) >= release) return;
  const active = emitters.get(source);
  if (active?.release > release) return;
  if (active?.release === release) {
    active.remaining = Math.min(active.remaining, seconds);
    return;
  }
  emitters.set(source, { release, remaining: Math.min(seconds, FLARE_RELEASE_SECONDS), pulse: .19 });
  burst(source);
}

export function updateFlares(dt) {
  if(!points.visible || dt<=0) return;
  for(const [source,emitter] of emitters) {
    emitter.remaining-=dt;
    if(!source.visible || !source.parent || emitter.remaining<=0) {
      if (emitter.remaining <= 0) completed.set(source, emitter.release);
      emitters.delete(source);
      continue;
    }
    emitter.pulse-=dt;
    if(emitter.pulse<=0) {
      burst(source);
      emitter.pulse+=.19;
    }
  }
  let used=0;
  for(const p of particles) {
    if(p.age>=p.lifetime) continue;
    p.age+=dt;
    p.velocity.y-=dt*3.1;
    p.velocity.multiplyScalar(Math.exp(-.18*dt));
    p.position.addScaledVector(p.velocity,dt);
    const fade=T.MathUtils.smoothstep(p.lifetime-p.age,0,1.25);
    for(let k=0;k<trailSamples;k++) {
      const lag=Math.min(p.age,k*.055), tail=1-k/trailSamples, at=used*3;
      positions[at]=p.position.x-p.velocity.x*lag;
      positions[at+1]=p.position.y-p.velocity.y*lag-1.55*lag*lag;
      positions[at+2]=p.position.z-p.velocity.z*lag;
      tangents[at]=p.velocity.x;
      tangents[at+1]=p.velocity.y+3.1*lag;
      tangents[at+2]=p.velocity.z;
      glows[used*2]=fade*tail*tail;
      glows[used*2+1]=(.48+.52*tail)*(.7+.3*fade);
      used++;
    }
  }
  geo.setDrawRange(0,used);
  for(const attrib of Object.values(geo.attributes)) {
    attrib.clearUpdateRanges();
    if(used) attrib.addUpdateRange(0,used*attrib.itemSize);
    attrib.needsUpdate=true;
  }
  points.visible=used>0 || emitters.size>0;
}

export function clearFlares() {
  emitters.clear();
  completed = new WeakMap();
  for(const p of particles) p.lifetime=0;
  points.visible=false;
  geo.setDrawRange(0,0);
}

export function labelSoloFlare() {
  const button = document.getElementById('soloFlare');
  const key = keyLabel('KeyN');
  button.title = `干扰弹 ∞（${key}）`;
  button.setAttribute('aria-label', `无限干扰弹（${key}）`);
}
export function soloFlare() {
  if (clubActive() || !airborne() || !flightState.playing || document.querySelector('dialog[open]')) return;
  emitFlares(rig, ++soloRelease);
  playSound('flare');
  feedback('干扰弹已释放 · ∞');
}
