import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {launchBrowser} from './browser.mjs';
import {createServer} from 'vite';
import { artifactPath, evidenceDir } from './release-target.mjs';

const dir=evidenceDir+'/audio-input';await mkdir(dir,{recursive:true});
const server=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();const browser=await launchBrowser();
try{
  const page=await browser.newPage(); const errors=[];
  page.on('pageerror',e=>errors.push(e.message));await page.goto(server.resolvedUrls.local[0]);
  if (await page.locator('#pilotNameDialog[open]').count()) await page.locator('#pilotNameSkip').click();
  if (await page.locator('#clubHome[open]').count()) await page.keyboard.press('Escape');
  await page.locator('#play').click(); // A trusted gesture unlocks audio even for returning profiles.
  const decoded=await page.evaluate(async()=>{
    const {clips}=await import('/src/club/audio/catalog.js');
    const ctx=new AudioContext(), records=[];
    for(const [id,[url]] of Object.entries(clips)){
      const response=await fetch(url), bytes=await response.arrayBuffer();
      const b=await ctx.decodeAudioData(bytes).catch(e=>{throw Error(id+' '+url.slice(0,90)+' '+response.headers.get('content-type')+' '+bytes.byteLength+' '+e.message);});
      let peak=0;for(const sample of b.getChannelData(0))peak=Math.max(peak,Math.abs(sample));
      records.push({id,duration:b.duration,peak});
    }
    await ctx.close();return records;
  });
  const playback=await page.evaluate(async()=>{
    const {clips}=await import('/src/club/audio/catalog.js');
    const {playSound,updateFlightAudio,stopSounds}=await import('/src/club/audio/manager.js');
    const {camera}=await import('/src/core/renderer.js');
    const {Vector3}=await import('/node_modules/three/build/three.module.js');
    updateFlightAudio(camera,false);
    const started=[];
    for(const id of Object.keys(clips)){
      const v=await playSound(id);
      if(v?.src.buffer)started.push(id);
      v?.stop();
    }
    const right=new Vector3().setFromMatrixColumn(camera.matrixWorld,0);
    async function meter(distance){
      const position=camera.position.clone().addScaledVector(right,distance);
      const v=await playSound('gun',position);
      if(!v)throw Error('No positional sound');
      let actual;
      // Capture the actual application PannerNode, then render with its settings deterministically.
      const make=AudioContext.prototype.createPanner;
      AudioContext.prototype.createPanner=function(){actual=make.call(this);return actual;};
      let measured;
      try{measured=await playSound('gun',position);}finally{AudioContext.prototype.createPanner=make;}
      const b=v.src.buffer;v.stop();measured?.stop();
      const off=new OfflineAudioContext(2,b.length,b.sampleRate),pan=off.createPanner(),s=off.createBufferSource();
      pan.panningModel=actual.panningModel;pan.distanceModel=actual.distanceModel;
      pan.refDistance=actual.refDistance;pan.maxDistance=actual.maxDistance;
      const delta=new Vector3(actual.positionX.value,actual.positionY.value,actual.positionZ.value).sub(camera.position);
      pan.positionX.value=delta.dot(right);pan.positionZ.value=-2;
      s.buffer=b;s.connect(pan).connect(off.destination);s.start();
      const result=await off.startRendering();
      return [0,1].map(ch=>Math.sqrt(result.getChannelData(ch).reduce((n,x)=>n+x*x,0)/b.length));
    }
    const left=await meter(-12),rightChannels=await meter(12),far=await meter(100);
    stopSounds();
    const {setProximityAudio}=await import('/src/club/audio/manager.js');
    const pullBuffer=(await playSound('pullUp')).src.buffer;
    stopSounds();
    const originalStart=AudioBufferSourceNode.prototype.start,originalStop=AudioBufferSourceNode.prototype.stop;
    const warnings=[],stopped=[];
    AudioBufferSourceNode.prototype.start=function(...args){if(this.buffer===pullBuffer)warnings.push(this);return originalStart.apply(this,args);};
    AudioBufferSourceNode.prototype.stop=function(...args){stopped.push(this);return originalStop.apply(this,args);};
    try{
      setProximityAudio('pullUp',false,true);
      await new Promise(r=>setTimeout(r,60));
      setProximityAudio('pullUp',false);
      setProximityAudio('',false);
      setProximityAudio('pullUp',false,true);
      setProximityAudio('',false); // Cancel even if decode is pending.
      await new Promise(r=>setTimeout(r,60));
    } finally {
      AudioBufferSourceNode.prototype.start=originalStart;AudioBufferSourceNode.prototype.stop=originalStop;
    }
    return {started:started.length,left,right:rightChannels,far,warnings:warnings.length,looped:warnings.some(s=>s.loop),cancelled:warnings.every(s=>stopped.includes(s))};
  });
  assert.equal(playback.started,47);assert.equal(playback.warnings,1);assert.equal(playback.looped,false);assert.equal(playback.cancelled,true);
  assert(playback.left[0]>playback.left[1] && playback.right[1]>playback.right[0] && playback.far[1]<playback.right[1]/2);
  assert.equal(decoded.length,47);assert(decoded.every(c=>c.duration>0 && c.peak>.001 && c.peak<1));
  const alertPanel=await page.evaluate(async()=>{
    const {groundAt,terrainAt}=await import('/src/world/collision.js');
    const {updateGroundAlert,silenceGroundAlert}=await import('/src/ui/ground-alert.js');
    const lamp=document.querySelector('#groundAlert'), ft=8/.3048, dt=1/30;
    const point={x:0,y:0,z:0};
    search: for(let x=-600;x<600;x+=30)for(let z=0;z<400;z+=30){
      if(Math.max(groundAt(x,z),terrainAt(x,z,true))===0){point.x=x;point.z=z;break search;}
    }
    function dive(id){
      silenceGroundAlert();
      for(let i=0;i<70;i++){
        point.y=(230-85*i*dt)/ft;
        updateGroundAlert(id,point,dt,{x:4,y:-85/ft,z:0},{x:0,y:0,z:-.55,w:.835});
      }
      return lamp.textContent;
    }
    const solo=dive('solo');
    updateGroundAlert(null,point,dt);
    const pause=lamp.hidden,local=dive('club-test-1');
    updateGroundAlert(null,point,dt);
    const spectator=lamp.hidden;
    dive('solo');document.dispatchEvent(new Event('solo-relaunch'));
    return {solo,pause,local,spectator,relaunch:lamp.hidden};
  });
  assert.deepEqual(alertPanel,{solo:'PULL UP',pause:true,local:'PULL UP',spectator:true,relaunch:true});
  await page.locator('#play').click();
  await page.keyboard.press('n');assert.equal(await page.locator('#soloFlare').getAttribute('data-spent'),'true');
  await page.keyboard.press('n');await page.locator('#restartFlight').click();assert.equal(await page.locator('#soloFlare').getAttribute('data-spent'),'false');
  await page.locator('#clubEntry').click();await page.locator('#clubHome [data-route=solo]').click();
  await page.locator('#toolsMenu summary').click();await page.locator('#clubOptions').click();
  await page.getByRole('tab',{name:'操控'}).click();
  await page.locator('#pref-deadzone').fill('0.25');
  await page.keyboard.press('Escape');await page.reload();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('dudu-air-pilot')).controls.deadzone),.25);
  await page.screenshot({path:dir+'/desktop.png'});
  const offline=await browser.newContext({offline:true});const file=await offline.newPage();const remote=[];
  file.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  await file.goto(pathToFileURL(resolve(artifactPath)).href);
  if (await file.locator('#pilotNameDialog[open]').count()) await file.locator('#pilotNameSkip').click();
  if (await file.locator('#clubHome[open]').count()) await file.keyboard.press('Escape');
  await file.keyboard.press('n');
  await file.waitForFunction(()=>document.querySelector('#soloFlare').dataset.spent==='true');await file.waitForTimeout(650);
  assert.deepEqual(remote,[]);assert.deepEqual(errors,[]);
  await writeFile(dir+'/checks.json',JSON.stringify({browser:browser.version(),decoded,playback,alertPanel,offlineRequests:remote,errors},null,2));
  console.log('47 份音频解码及峰值、离线、干扰弹和控制存档通过');
}finally{await browser.close();await server.close();}
