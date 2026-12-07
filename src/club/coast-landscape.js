import * as T from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { batchProps, box, enamel, place, randomStream } from './scenic-kit.js';

import { plantGroves } from './coastal-trees.js';
import { v15Build } from './local-build.js';

const tau=Math.PI*2;
const rng=randomStream(54791);
const noise=new SimplexNoise({random:rng});
const sample=(x,z)=>noise.noise(x,z)*.59+noise.noise(x*2.17+9,z*2.17)*.27+noise.noise(x*4.3,z*4.3+3)*.14;
const stone=new T.MeshStandardMaterial({vertexColors:true,roughness:.91,side:T.DoubleSide});
const sand=new T.Color(0xd7ae79), cliff=new T.Color(0x585461), turf=new T.Color(0x29462f), crest=new T.Color(0x799254);
stone.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec3 terrainLocal;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nterrainLocal=position;');
  shader.fragmentShader=`varying vec3 terrainLocal;
    float rockHash(vec3 p){p=fract(p*.1031);p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
    float rockDetail(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
      return mix(mix(mix(rockHash(i),rockHash(i+vec3(1,0,0)),f.x),mix(rockHash(i+vec3(0,1,0)),rockHash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(rockHash(i+vec3(0,0,1)),rockHash(i+vec3(1,0,1)),f.x),mix(rockHash(i+vec3(0,1,1)),rockHash(i+1.),f.x),f.y),f.z);}
    `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      vec3 p=terrainLocal;float fissure=rockDetail(p*vec3(.75,.23,1.1));float fleck=rockDetail(p*2.9);
      float layer=sin(p.y*5.9+p.x*.17+7.*fissure);
      float soil=rockDetail(vec3(p.x*.75,p.y*.37,p.z*.85))*.68+rockDetail(p*2.07)*.32;
      float grove=smoothstep(.41,.64,soil)*smoothstep(.9,3.5,p.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.56,.85,.51),grove);
      diffuseColor.rgb*=(.63+.48*fissure+.20*fleck+.078*layer);
    `);
};
const groves=[],rocks=[];

function island(stage,{x,z,rx,rz,h,seed,trees=65,near=false}) {
  const segments=near?140:116, rings=near?47:39;
  function extent(a){ return 1+.085*Math.sin(3*a+seed)+.051*Math.sin(7*a-seed)+.037*Math.cos(11*a+seed); }
  function altitude(u,v){
    const a=Math.atan2(v,u), radius=Math.hypot(u,v)/extent(a);
    const n=sample(u*2.65+seed,v*2.65-seed);
    const core=Math.max(0,1-radius**1.55);
    const spine=near
      ? .48+.069*Math.sin(2.5*u+.45)
      : .46+.49*Math.exp(-((u-.12)**2/.46+(v+.13)**2/.61))+.13*Math.cos(3.15*u+.92*v);
    return -.38+core**1.04*h*(spine+(near?.18:.25)*n)+core*h*.057*(1-Math.abs(noise.noise(u*8+seed,v*8)));
  }
  const pos=[],col=[],idx=[],colour=new T.Color();
  for(let j=0;j<=rings;j++) for(let i=0;i<=segments;i++){
    const a=i/segments*tau,r=j/rings*extent(a),u=r*Math.cos(a),v=r*Math.sin(a),y=altitude(u,v);
    const dx=(altitude(u+.017,v)-altitude(u-.017,v))/(.034*rx),dz=(altitude(u,v+.017)-altitude(u,v-.017))/(.034*rz);
    const slope=Math.hypot(dx,dz), grain=sample(u*10+seed,v*10);
    colour.copy(turf).lerp(cliff,T.MathUtils.smoothstep(slope+.18*grain,.40,1.29));
    colour.lerp(crest,.09+.1*grain).lerp(sand,1-T.MathUtils.smoothstep(y,.35,near?.89:1.42));
    const edgeSun=T.MathUtils.smoothstep(dx*.80+dz*.32,.22,1.12);
    colour.lerp(sand,edgeSun*.22*T.MathUtils.smoothstep(y,1.3,5.5));
    const occlusion=Math.max(0,altitude(u-.12,v-.05)-y)*.11;
    colour.multiplyScalar(Math.max(.55,1-occlusion));
    colour.multiplyScalar(.84+.28*grain+.12*(u+1)/2);
    pos.push(x+u*rx,y,z+v*rz);col.push(colour.r,colour.g,colour.b);
    if(j&&i){const d=j*(segments+1)+i,c=d-1,b=d-segments-1,a=b-1;idx.push(a,b,c,b,d,c);}
  }
  const geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));geo.setAttribute('color',new T.Float32BufferAttribute(col,3));geo.setIndex(idx);geo.computeVertexNormals();
  const mesh=new T.Mesh(geo,stone);mesh.receiveShadow=true;stage.add(mesh);
  const shore=[],si=[],sc=[];
  for(let i=0;i<=segments;i++) {
    const a=i/segments*tau,r=extent(a);
    for(const [offset,shade] of [[-.001,0xf8ead3],[.009,0xb9d6c6],[.037,0x439695]]){
      const t=r+offset*(1+.45*Math.cos(17*a+seed));
      shore.push(x+t*rx*Math.cos(a),.035,z+t*rz*Math.sin(a));
      colour.setHex(shade);sc.push(colour.r,colour.g,colour.b);
    }
    if(i)for(let k=0;k<2;k++){const v=i*3+k;si.push(v-3,v-2,v,v-2,v+1,v);}
  }
  const coast=new T.BufferGeometry();coast.setAttribute('position',new T.Float32BufferAttribute(shore,3));coast.setAttribute('color',new T.Float32BufferAttribute(sc,3));coast.setIndex(si);
  stage.add(new T.Mesh(coast,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,transparent:true,opacity:.42,depthWrite:false})));
  for(let i=0;i<trees;i++){
    const a=rng()*tau,r=Math.sqrt(rng())*.88,u=r*Math.cos(a),v=r*Math.sin(a),y=altitude(u,v);
    if(y<(near?.24:.63) || (near && Math.abs(u)<.23 && Math.abs(v)<.32))continue;
    const patch=sample(u*3.3+seed,v*3.8-3),grade=Math.hypot((altitude(u+.025,v)-y)/(.025*rx),(altitude(u,v+.025)-y)/(.025*rz));
    if(grade>1.45 || patch<-.44 || (patch<-.10 && rng()<.52))continue;
    const selection=rng(),k=(near?.67:1.01)*(.52+rng()*1.02);
    groves.push({x:x+u*rx,y,z:z+v*rz,angle:rng()*tau,lean:(rng()-.44)*.21,height:k,far:!near,
      width:k*(.79+rng()*.49),kind:selection<.39?0:selection<.67?1:selection<.90?2:3,value:.65+rng()*.34});
  }
  for(let i=0;i<(near?80:110);i++){const a=rng()*tau, r=extent(a)*(.944+rng()*.073), k=(near?.28:.56)*(.3+rng());
    rocks.push([x+r*rx*Math.cos(a),.14*k,z+r*rz*Math.sin(a),1.47*k,.85*k,1.02*k,colour.setHSL(.069,.17,.29+rng()*.16,T.SRGBColorSpace).getHex()]);}
  return altitude(0,0);
}
function scatter(stage,geometry,items) {
  const m=new T.InstancedMesh(geometry,enamel(0xffffff,.92),items.length),o=new T.Object3D(),c=new T.Color();
  items.forEach(([x,y,z,sx,sy,sz,tint],i)=>{o.position.set(x,y,z);o.scale.set(sx,sy,sz);o.rotation.y=i*2.399;o.updateMatrix();m.setMatrixAt(i,o.matrix);m.setColorAt(i,c.setHex(tint));});
  m.computeBoundingSphere();stage.add(m);
}
function lighthouse(stage,x,y,z) {
  const g=new T.Group();g.position.set(x,y,z);g.scale.setScalar(.73);stage.add(g);
  const chalk=enamel(0xf1e1b7),red=enamel(0xad4434),rail=enamel(0x353d43,.42,.38),lamp=new T.MeshBasicMaterial({color:0xffe5a3});
  function drum(mat,y,r1,r2,h) { return place(g,new T.CylinderGeometry(r1,r2,h,40),mat,0,y,0); }
  drum(chalk,.76,.68,.84,1.52);drum(red,1.82,.60,.68,.60);drum(chalk,2.44,.54,.60,.65);
  drum(red,3.03,.48,.54,.54);drum(chalk,3.47,.44,.48,.34);drum(rail,3.68,.66,.60,.15);
  drum(lamp,4.08,.34,.34,.67);drum(red,4.54,.035,.61,.42);
  const rod=new T.CylinderGeometry(1,1,1,9);
  for(let i=0;i<12;i++){const a=tau*i/12;place(g,rod,rail,.60*Math.cos(a),3.9,.60*Math.sin(a),.019,.42,.019);
    if(!(i%2))place(g,rod,rail,.39*Math.cos(a),4.06,.39*Math.sin(a),.031,.74,.031);}
  const ring=place(g,new T.TorusGeometry(.60,.025,7,44),rail,0,4.08,0);ring.rotation.x=Math.PI/2;
  for(const fy of [.72,2.42])box(g,rail,0,fy,fy<1?.76:.56,.17,.28,.045);
  box(g,chalk,2,.46,.3,1.9,.92,1.32);
  for(const side of [-1,1]){const roof=box(g,red,2,1.06,.30+side*.40,2.18,.12,.94);roof.rotation.x=side*.4;}
  for(const dx of [1.6,2.4])box(g,rail,dx,.55,.97,.23,.32,.04);
  batchProps(g);
}
export function buildShore(stage) {
  island(stage,{x:21,z:-106,rx:54,rz:30,h:21.9,seed:2.8,trees:870});
  island(stage,{x:48,z:-76,rx:34,rz:16,h:12.8,seed:4.6,trees:320});
  island(stage,{x:4,z:-129,rx:36,rz:18,h:13,seed:5.7,trees:80});
  island(stage,{x:-12,z:-87,rx:17,rz:12,h:5.8,seed:.2,trees:60});
  const h=island(stage,{x:2.38,z:-22.4,rx:10.2,rz:5.3,h:3.3,seed:1.2,trees:85,near:true});
  lighthouse(stage,2.38,h,-22.4);
  plantGroves(stage,groves);
  scatter(stage,new T.IcosahedronGeometry(1,1),rocks);
  groves.length=0;rocks.length=0;
}

// Procedural 3-D density and sunlight inside the cloud, sampled along the viewing ray.
const cloudBox = new T.BoxGeometry(2,2,2);
const fullCloudSize = 80;
function* cloudVolume(seed, size) {
  const random=randomStream(seed), field=new SimplexNoise({random});
  const density=new Uint8Array(size**3*4);
  const lobes=[[-.40,-.012,.02,.41,.38,.48],[-.02,.055,.02,.47,.57,.50],[.45,-.12,.03,.41,.34,.41]];
  for(let i=0;i<13;i++)lobes.push([(random()-.5)*1.30,(random()-.42)*.55,(random()-.5)*.64,.18+random()*.21,.18+random()*.26,.18+random()*.24]);
  const at=(x,y,z)=>4*(x+size*(y+size*z));
  for(let z=0;z<size;z++){
    const pz=(z+.5)*2/size-1;
    const slice = lobes.map(([cx,cy,cz,rx,ry,rz])=>[cx,cy,1/rx,1/ry,1-((pz-cz)/rz)**2]);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const px=(x+.5)*2/size-1,py=(y+.5)*2/size-1;
      let d=-2;
      for(let l=0;l<slice.length;l++){
        const s=slice[l],dx=(px-s[0])*s[2],dy=(py-s[1])*s[3];
        d=Math.max(d,s[4]-dx*dx-dy*dy);
      }
      if(d<-.50)continue;
      const a=field.noise3d(px*3.7,py*4.3,pz*3.5), b=field.noise3d(px*9.1,py*8.7,pz*9.2);
      const signed=d+.37*a+.21*b+.092*field.noise3d(px*19,py*21,pz*18);
      const f=T.MathUtils.smoothstep(signed,-.075,.32);
      density[at(x,y,z)]=Math.round(255*f);
    }
    yield;
  }
  // Bake optical depth toward the sunset. Both channels remain in model space as the cloud drifts.
  const scale = size / fullCloudSize;
  const rays = Array.from({length:Math.round(22*scale)},(_,i)=>[
    -Math.round((i+1)*1.18),Math.round((i+1)*.70),-Math.round((i+1)*.66),
  ]);
  for(let z=0;z<size;z++){
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const slot=at(x,y,z);
      if(!density[slot]){density[slot+1]=255;continue;}
      let depth=0,near=0;
      for(let k=0;k<rays.length;k++){
        const ray=rays[k],i=x+ray[0],j=y+ray[1],h=z+ray[2];
        if(i<0 || j>=size || h<0)break;
        const sample=density[at(i,j,h)]/255;depth+=sample;if(k<Math.round(5*scale))near+=sample;
      }
      density[slot+1]=Math.round(255*Math.exp(-depth*.115/scale));
      density[slot+2]=Math.round(255*Math.exp(-near*.38/scale));
    }
    yield;
  }
  return density;
}

function cloudTexture(density, size) {
  const volume=new T.Data3DTexture(density,size,size,size);
  volume.format=T.RGBAFormat;volume.unpackAlignment=1;volume.minFilter=volume.magFilter=T.LinearFilter;volume.needsUpdate=true;
  return volume;
}

function cloudMaterial(seed, size) {
  const bake = cloudVolume(seed, size);
  let result;
  do { result = bake.next(); } while (!result.done);
  const volume = cloudTexture(result.value, size);
  return new T.ShaderMaterial({side:T.BackSide,transparent:true,depthWrite:false,uniforms:{volume:{value:volume}},
    vertexShader:`varying vec3 local,eye;
    void main(){local=position;eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`precision highp sampler3D;uniform sampler3D volume;varying vec3 local,eye;
    void main(){
      vec3 ray=normalize(local-eye),iv=1./ray;
      vec3 a=(-1.-eye)*iv,b=(1.-eye)*iv,lo=min(a,b),hi=max(a,b);
      float start=max(0.,max(lo.x,max(lo.y,lo.z))),end=min(hi.x,min(hi.y,hi.z));
      if(end<=start)discard;
      float stepSize=(end-start)/46.;vec3 p=eye+ray*(start+stepSize*.5);
      vec3 rgb=vec3(0.);float trans=1.;
      for(int i=0;i<46;i++,p+=ray*stepSize){
        vec3 field=texture(volume,p*.5+.5).rgb;
        float extinction=1.-exp(-field.r*stepSize*21.);
        vec3 shade=mix(vec3(.115,.112,.205),vec3(.43,.306,.31),smoothstep(-.52,.54,p.y));
        float bounce=.22*field.b+.78*pow(field.g,1.3);
        vec3 light=shade+vec3(1.19,.65,.292)*bounce+vec3(.18,.065,.018)*field.b*field.b;
        rgb+=trans*extinction*light;trans*=1.-extinction;
        if(trans<.016)break;
      }
      float alpha=1.-trans;if(alpha<.006)discard;
      gl_FragColor=vec4(rgb/alpha,alpha);
      #include <colorspace_fragment>
    }`});
}
export function cloudBanks(stage) {
  const seeds = [292,713,557];
  const progressive = v15Build;
  const materials=seeds.map(seed=>cloudMaterial(seed,progressive?32:fullCloudSize)),moving=[];
  const groups=[[-52,4.4,-155,13,.95,6],[-41,6.6,-156,10,1.2,5],[-26,7.8,-170,11,1.4,6],[-32,8,-157,9,2,7],[-19,10,-151,13,4,8],[-9,11,-128,10,5,8],[1,12,-118,11,6,10],[16,16,-120,16,9,12],[33,23,-130,19,14,15],[49,32,-118,23,20,17],[71,34,-123,26,25,18],[-7.4,-2.22,2,3.3,2.2,2.1],[-4.75,-2.93,1.4,2.9,2.1,2.1],[2.9,-3.42,-.5,3.1,2.12,2.9]];
  groups.forEach(([x,y,z,a,b,c],i)=>{const m=place(stage,cloudBox,materials[i%3],x,y,z,a,b,c);moving.push([m,x]);});
  let pending = false, index = 0, frames = 0, bake;
  return time=>{
    for(const [m,x] of moving)m.position.x=x+.65*Math.sin(time*.082+x);
    if (!progressive || pending || index === seeds.length || ++frames < 4) return;
    pending = true;
    const refine = () => {
      pending = false;
      if (document.hidden || !document.getElementById('clubHome')?.open ||
          document.getElementById('clubHome').dataset.scene !== 'sunset') return;
      bake ??= cloudVolume(seeds[index], fullCloudSize);
      const limit = performance.now() + 7;
      do {
        const result = bake.next();
        if (!result.done) continue;
        const slot = materials[index++].uniforms.volume;
        slot.value.dispose();
        slot.value = cloudTexture(result.value, fullCloudSize);
        bake = null;
        break;
      } while (performance.now() < limit);
    };
    if (window.requestIdleCallback) requestIdleCallback(refine, { timeout: 170 });
    else setTimeout(refine);
  };
}
