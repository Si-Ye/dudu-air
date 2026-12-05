import { ImpactWarning, imminentImpact } from '../simulation/gpws.js';
import { groundAt, terrainAt } from '../world/collision.js';
import { setProximityAudio } from '../club/audio/manager.js';

const warning=new ImpactWarning();
const mapHeight=(x,z)=>terrainAt(x,z,true);
const lamp=document.getElementById('groundAlert');
let pilot=null,untilScan=0,eta=Infinity,audible=false;
function show(on){
  if(lamp.hidden===!on)return;
  lamp.hidden=!on;lamp.textContent=on?'PULL UP':'';
  lamp.dataset.alert=on?'pullUp':'';
}
export function silenceGroundAlert(){
  if(pilot===null)return;
  pilot=null;untilScan=0;eta=Infinity;audible=false;
  warning.reset();show(false);setProximityAudio('',false);
}
export function updateGroundAlert(id,point,dt,velocity,orientation){
  if(!id || !point || !velocity || document.hidden){silenceGroundAlert();return;}
  if(id!==pilot){silenceGroundAlert();pilot=id;}
  if(dt<=0)return;
  untilScan-=dt;
  if(untilScan<=0){
    const ground=Math.max(groundAt(point.x,point.z),mapHeight(point.x,point.z));
    // The model's longitudinal axis is local +X. Its transformed Y distinguishes a dive from a climb.
    const noseY=orientation?2*(orientation.x*orientation.y+orientation.w*orientation.z):0;
    eta=imminentImpact(point,velocity,noseY,ground,mapHeight);untilScan=.075;
  }
  const result=warning.step(eta,dt);
  show(result.lamp);
  if(result.speak)audible=true;
  if(!result.lamp)audible=false;
  setProximityAudio(audible?'pullUp':'',false,result.speak);
}
for(const event of ['solo-relaunch','club-left'])document.addEventListener(event,silenceGroundAlert);
document.addEventListener('visibilitychange',()=>{if(document.hidden)silenceGroundAlert();});
