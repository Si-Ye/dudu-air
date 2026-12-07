import * as T from 'three';
import { makeMissileAirframe } from '../models/missile-airframe.js';

const glow = new T.MeshBasicMaterial({ color: 0xffb636, toneMapped: false });
const tracerMaterial = new T.MeshBasicMaterial({color: 0xffdf68, toneMapped: false});
const tracerShape = new T.CylinderGeometry(.047, .065, 2.2, 6).rotateZ(-Math.PI / 2);

const flameShape = new T.ConeGeometry(.15, .8, 12).rotateZ(Math.PI / 2).translate(-.4, 0, 0);
const exhaustShape = new T.CylinderGeometry(.10, .23, 1, 10, 1, true)
  .rotateZ(-Math.PI / 2).translate(-.5, 0, 0);
const exhaustMaterial = new T.ShaderMaterial({
  transparent: true, depthWrite: false,
  vertexShader: `varying float along;
    void main(){along=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader: `varying float along;
    void main(){gl_FragColor=vec4(mix(vec3(.86,.86,.80),vec3(1.,.89,.57),along),smoothstep(.0,.95,along)*.54);
    #include <colorspace_fragment>
    }`,
});
export function projectileModel(missile) {
  if (!missile) return new T.Mesh(tracerShape, tracerMaterial);
  const model = new T.Group();
  model.name = '飞行导弹';
  model.add(makeMissileAirframe());
  const flame = new T.Mesh(flameShape, glow);
  flame.name = '尾焰';
  flame.position.x = -.68;
  model.add(flame);
  const exhaust = new T.Mesh(exhaustShape, exhaustMaterial);
  exhaust.position.x = -1.12;
  exhaust.name = '渐隐尾迹';
  model.add(exhaust);
  return model;
}

// A single billboard batch handles lingering exhaust, impact smoke and sparks.
export function makeOrdnanceEffects(parent) {
  const capacity = 320;
  const geom = new T.InstancedBufferGeometry().copy(new T.PlaneGeometry(1, 1));
  const centers = new T.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(T.DynamicDrawUsage);
  const styles = new T.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(T.DynamicDrawUsage);
  geom.setAttribute('center', centers);
  geom.setAttribute('style', styles);
  const material = new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `attribute vec3 center;attribute vec4 style;varying vec2 uvp;varying vec4 fx;
    void main(){fx=style;uvp=uv*2.-1.;vec4 p=modelViewMatrix*vec4(center,1.);p.xy+=position.xy*style.x;gl_Position=projectionMatrix*p;}`,
    fragmentShader: `varying vec2 uvp;varying vec4 fx;
    void main(){float r=length(uvp),a=atan(uvp.y,uvp.x);
      float edge=r+.045*sin(5.*a+fx.w)+.04*cos(3.*a-fx.w);
      float fade=(1.-smoothstep(.35,1.,edge))*(1.-fx.y);
      vec3 col=mix(vec3(.95,.89,.71),vec3(.52,.57,.58),fx.y);
      if(fx.z==1.) col=mix(vec3(1.,.89,.37),vec3(.93,.19,.035),smoothstep(.0,.8,r+fx.y*.6));
      if(fx.z==2.) col=mix(vec3(.37,.30,.27),vec3(.67,.64,.60),r);
      if(fx.z==3.) col=mix(vec3(.45,.80,.87),vec3(.95,1.,1.),r);
      float alpha=fade*(fx.z==0.? .34:.90);
      if(alpha<.012)discard;gl_FragColor=vec4(col,alpha);
      #include <colorspace_fragment>
    }`,
  });
  const batch = new T.Mesh(geom, material);
  batch.frustumCulled = false;
  batch.name = '弹迹烟火';
  batch.visible = false;
  batch.renderOrder = 3;
  parent.add(batch);
  const particles = Array.from({length: capacity}, () => ({ p: new T.Vector3(), v: new T.Vector3(), life: 0 }));
  let cursor = 0, remaining = false;
  function emit(pos, type, size, life, vx, vy, vz) {
    const p = particles[cursor];
    cursor = (cursor + 1) % capacity;
    Object.assign(p, { type, size, life, age: 0, seed: cursor * 2.4 });
    p.p.copy(pos);
    p.v.set(vx, vy, vz);
    remaining = true;
  }
  return {
    muzzle(pos, missile) {
      emit(pos, 1, missile ? .75 : .48, missile ? .15 : .095, 0, 0, 0);
      if (missile) emit(pos, 0, .58, .42, 0, .25, 0);
    },
    trail(pos) { emit(pos, 0, .70, .68, .1, .22, 0); },
    burst(pos, water, missile) {
      const count = missile ? 28 : 3;
      for (let i = 0; i < count; i++) {
        const smoke = i % 3 === 0, spread = missile ? 5 : 1.3;
        emit(pos, water ? 3 : smoke ? 2 : 1, missile ? 1.4 + Math.random() * 2.3 : .3,
          (smoke ? .85 : .35) + Math.random() * .45, (Math.random() - .5) * spread,
          Math.random() * spread + .4, (Math.random() - .5) * spread);
      }
    },
    clear() {
      for (const p of particles) p.life = 0;
      remaining = batch.visible = false;
    },
    step(dt) {
      if (!remaining) return;
      let n = 0;
      for (const p of particles) {
        if (!p.life) continue;
        p.age += dt;
        if (p.age >= p.life) { p.life = 0; continue; }
        p.p.addScaledVector(p.v, dt);
        const t = p.age / p.life;
        centers.setXYZ(n, p.p.x, p.p.y, p.p.z);
        styles.setXYZW(n++, p.size * (.55 + 1.5 * t), t, p.type, p.seed);
      }
      geom.instanceCount = n;
      remaining = batch.visible = n > 0;
      centers.needsUpdate = styles.needsUpdate = true;
    },
  };
}
