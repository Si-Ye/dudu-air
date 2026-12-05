import { clips } from './catalog.js';
import { getPilotProfile, subscribePilotProfile } from '../personal/profile.js';
import { audioDefaults as defaults } from '../preferences.js';
import { MAP_WIDTH, MAP_DEPTH, worldDelta } from '../shared/world.js';

let ctx, master, muted = false, listenerCamera;
const buses = {}, buffers = new Map(), active = new Set(), loops = new Map();
const bound = (n, a, b) => Math.min(b, Math.max(a,n));
let volumes = getPilotProfile().audio;
const value = key => bound(volumes[key] ?? defaults[key],0,1);
function mix() {
  if (!ctx) return;
  master.gain.setTargetAtTime(muted ? 0 : value('master'),ctx.currentTime,.035);
  for (const [key,node] of Object.entries(buses)) node.gain.setTargetAtTime(value(key),ctx.currentTime,.035);
}
subscribePilotProfile(profile => { volumes = profile.audio; mix(); });
export function setMuted(v) { muted = v; mix(); if (v) stopSounds(); }

export function unlockAudio() {
  if (muted || document.hidden) return;
  try {
    if (!ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      ctx = new Audio();
      master = ctx.createGain();
      const limiter = ctx.createDynamicsCompressor();
      master.connect(limiter).connect(ctx.destination);
      for (const key of Object.keys(defaults).filter(k => k !== 'master')) {
        buses[key] = ctx.createGain(); buses[key].connect(master);
      }
      mix();
    }
    if (ctx.state === 'suspended') ctx.resume().catch(()=>{});
  } catch { /* Browser audio is optional. */ }
}
function buffer(id) {
  if (!buffers.has(id)) buffers.set(id, fetch(clips[id][0]).then(r=>{
    if (!r.ok) throw Error(r.statusText);
    return r.arrayBuffer();
  }).then(b=>ctx.decodeAudioData(b)).catch(()=>null));
  return buffers.get(id);
}

let generation = 0;
const urgent = new Set(['pullUp','terrainAhead','aheadPrefix','terrain','sinkRate','incoming','targeted','hurt','crash','win','loss']);
function spatialize(node, point) {
  const eye = listenerCamera?.position;
  if (!eye) return;
  node.positionX.value = eye.x+worldDelta(point.x-eye.x,MAP_WIDTH);
  node.positionY.value = point.y;
  node.positionZ.value = eye.z+worldDelta(point.z-eye.z,MAP_DEPTH);
}
export async function playSound(id, point, options={}) {
  const gen = generation;
  if (!clips[id] || !ctx || ctx.state !== 'running' || muted || document.hidden) return null;
  const data = await buffer(id);
  if (!data || gen !== generation || muted || document.hidden || (options.valid && !options.valid())) return null;
  if (active.size >= 26) {
    const disposable = [...active].find(v=>!v.src.loop && !urgent.has(v.id));
    if (!urgent.has(id) || !disposable) return null;
    disposable.stop();
  }
  const src=ctx.createBufferSource(), gain=ctx.createGain();
  src.buffer=data; src.loop=!!options.loop;
  gain.gain.value=options.volume ?? 1;
  src.playbackRate.value=src.loop || options.fixedPitch ? 1 : .98+Math.random()*.04;
  let pan;
  if (point && Number.isFinite(point.x) && ctx.createPanner) {
    pan=ctx.createPanner(); pan.panningModel='equalpower'; pan.refDistance=10; pan.maxDistance=240;
    spatialize(pan,point); src.connect(pan).connect(gain);
  } else src.connect(gain);
  gain.connect(buses[clips[id][1]]);
  const voice={id,src,gain,move(p){if(pan) spatialize(pan,p);},stop(){if(active.delete(voice)) src.stop();}};
  src.onended=()=>{active.delete(voice);src.disconnect();pan?.disconnect();gain.disconnect();};
  active.add(voice); src.start(); return voice;
}
function loop(id, vol, rate) {
  let entry=loops.get(id);
  if(vol<=.001) {
    if(entry){loops.delete(id);entry.voice?.stop();}
    return;
  }
  if(!entry) {
    entry={}; loops.set(id,entry);
    playSound(id,null,{loop:true,volume:vol}).then(voice=>{
      if(loops.get(id)!==entry) {voice?.stop();return;}
      if(!voice) loops.delete(id); else entry.voice=voice;
    });
  } else if(entry.voice) {
    entry.voice.gain.gain.setTargetAtTime(vol,ctx.currentTime,.15);
    entry.voice.src.playbackRate.setTargetAtTime(rate,ctx.currentTime,.15);
  }
}
export function updateFlightAudio(camera,flying,speed=12,height=30) {
  listenerCamera=camera;
  if (!ctx || ctx.state!=='running' || document.hidden || muted) return;
  const l=ctx.listener,m=camera.matrixWorld.elements;
  if(l.forwardX) {
    [l.positionX.value,l.positionY.value,l.positionZ.value]=[m[12],m[13],m[14]];
    [l.forwardX.value,l.forwardY.value,l.forwardZ.value]=[-m[8],-m[9],-m[10]];
    [l.upX.value,l.upY.value,l.upZ.value]=[m[4],m[5],m[6]];
  }
  loop('cruise',flying?.56:0,bound(.76+speed/45,.72,1.45));
  loop('wind',flying?bound(speed/65,.08,.42):0,1);
  loop('sea',flying?bound((14-height)/24,0,.5):0,1);
}
let alertState = '', alertRepeat = false, alertVoice = null, alertToken = 0, pendingAlert = false;
export function setProximityAudio(state, repeat = false, retrigger = false) {
  repeat = Boolean(repeat);
  if (state !== alertState || repeat !== alertRepeat || retrigger) {
    alertToken++;
    alertVoice?.stop(); alertVoice = null; pendingAlert = false;
    alertState = state; alertRepeat = repeat;
  } else if (!repeat || alertVoice || pendingAlert) return;
  if (!state || !ctx || ctx.state !== 'running' || muted || document.hidden) return;
  const token = alertToken;
  pendingAlert = true;
  playSound(state, null, { loop: repeat, fixedPitch: true, valid: () => token === alertToken })
    .then(voice => {
      if (token !== alertToken) { voice?.stop(); return; }
      pendingAlert = false;
      alertVoice = voice;
    });
}
export function stopSounds() {
  setProximityAudio('', false);
  generation++; loops.clear();
  for (const v of active) v.stop();
}
document.addEventListener('visibilitychange',()=>{if(document.hidden){stopSounds();ctx?.suspend().catch(()=>{});}else if(!muted) unlockAudio();});
document.addEventListener('club-left',stopSounds);
