import * as T from 'three';
import { renderer } from '../core/renderer.js';
import { createPersonalAircraft } from '../models/personal-aircraft.js';
import { setMascotBlink } from '../models/mascot-assets.js';
import { coastSun, makeCoastMaterials, polishAirframe, sunsetEdgeLight } from './home-lighting.js';
import { buildShore, cloudBanks } from './coast-landscape.js';
import { makeHangar } from './hangar-set.js';
import { reflectionSky } from './scenic-kit.js';
import { seaSurface } from '../world/sea-surface.js';

const camera=new T.PerspectiveCamera(32,1,.08,1500);
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
let coast,hangar;
function makeCoast() {
  const scene=new T.Scene();scene.fog=new T.FogExp2(0xa3a0ad,.0044);
  scene.environment=reflectionSky();scene.environmentIntensity=.52;
  const materials=makeCoastMaterials();
  const sky=new T.Mesh(new T.SphereGeometry(760,32,22),materials.sky);scene.add(sky);
  const set=new T.Group();set.rotation.y=.58;scene.add(set);
  const landscape=new T.Group();landscape.position.y=-9.3;set.add(landscape);buildShore(landscape);
  const sea=new T.Mesh(seaSurface(2700),materials.sea);sea.position.y=-9.3;sea.rotation.x=-Math.PI/2;scene.add(sea);
  const clouds=cloudBanks(set);
  const aircraft=createPersonalAircraft();polishAirframe(aircraft.rig);sunsetEdgeLight(aircraft.rig);
  const seated=aircraft.rig.getObjectByName('肥嘟嘟');if(seated)seated.scale.multiplyScalar(1.13);
  aircraft.rig.scale.setScalar(1.065);
  scene.add(aircraft.rig);
  aircraft.rig.traverse(m=>{
    if(m.isMesh && ![].concat(m.material).some(material=>material.transparent)){
      m.castShadow=true;m.receiveShadow=true;
    }
  });
  scene.add(new T.HemisphereLight(0xe4eafe,0x9c6d4f,.82));
  const sun=new T.DirectionalLight(0xffb166,2.68);sun.position.copy(coastSun).multiplyScalar(90);sun.position.y=25;scene.add(sun);
  sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);
  Object.assign(sun.shadow.camera,{left:-6,right:6,top:6,bottom:-6,near:75,far:120});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.016;sun.shadow.bias=-.00028;
  sun.shadow.intensity=.66;sun.shadow.autoUpdate=false;sun.shadow.needsUpdate=true;
  let lastShadow=-1;
  const key=new T.DirectionalLight(0xffe3bb,1.02);key.position.set(4,7,3);scene.add(key);
  const rim=new T.DirectionalLight(0xffb063,1.8);rim.position.set(1,3,-7);scene.add(rim);
  return {scene,update(t){
    sky.position.copy(camera.position);materials.time.value=t;clouds(t);
    if(Math.abs(t-lastShadow)>.10){sun.shadow.needsUpdate=true;lastShadow=t;}
    aircraft.rig.position.set(.31+.06*Math.sin(t*.37),.92+.14*Math.sin(t*.73),-.09+.11*Math.cos(t*.33));
    aircraft.rig.rotation.set(.225+.047*Math.sin(t*.51),-.41+.036*Math.sin(t*.37),.025+.019*Math.sin(t*.62),'YXZ');
    aircraft.animate({time:t,roll:.18*Math.sin(t*.69),pitch:.12*Math.sin(t*.55)});
    const blink=Math.abs(((t+.7)%5.15)-3);setMascotBlink(Math.max(0,1-blink/.095));
  }};
}
const aim=new T.Vector3();
export function renderHome(mode,width,height,now) {
  const night=mode==='hangar', time=reduce.matches?0:now/1000;
  const set=night?(hangar??=makeHangar()):(coast??=makeCoast());
  const aspect=width/height,portrait=aspect<.8, angle=night?.53:.58;
  const dist=night?14.15:13.35;
  camera.aspect=aspect;
  const horizontalFit=portrait?.38:Math.max(.28, .475/aspect);
  camera.fov=T.MathUtils.radToDeg(2*Math.atan(portrait?horizontalFit/aspect:horizontalFit));
  const drift=night?.032:.07;
  camera.position.set(Math.sin(angle)*dist+drift*Math.sin(time*.19),night?3.85:2.40,Math.cos(angle)*dist);
  aim.set(0,night?1.94:1.59,0);camera.lookAt(aim);
  camera.setViewOffset(width,height,portrait?0:width*(night?.129:-.160),height*(portrait?.21:night?.004:0),width,height);
  set.update(time);
  const oldShadow=renderer.shadowMap.enabled,oldTone=renderer.toneMapping,exposure=renderer.toneMappingExposure;
  try{
    renderer.shadowMap.enabled=true;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=night?1.12:1.10;
    renderer.render(set.scene,camera);
  } finally {renderer.shadowMap.enabled=oldShadow;renderer.toneMapping=oldTone;renderer.toneMappingExposure=exposure;}
}
