import { evidenceDir } from './release-target.mjs';
import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const out=evidenceDir + '/hud';
await mkdir(out,{recursive:true});
const server=await createServer({cacheDir:'.cache/hud-vite',server:{host:'127.0.0.1',port:0,hmr:false}});
await server.listen();
const browser=await launchBrowser();
const results=[];
try {
  for (const [width,height] of [[1200,800],[320,568],[568,320]]) {
    const page=await browser.newPage({viewport:{width,height},isMobile:width<600,hasTouch:width<600});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
    await page.addInitScript(()=>{
      let frames=[],now=0;
      window.requestAnimationFrame = fn => {frames.push(fn);window.gameReady=true;};
      window.frameGame = (count=1) => {
        while(count--) {const tasks=frames;frames=[];now+=1000/60;tasks.forEach(fn=>fn(now));}
      };
      window.notes=0;
      // Count audible ring/finish buffer starts across asynchronous file decoding.
      const ringBytes=new WeakSet(), ringBuffers=new WeakSet();
      const bytes=Response.prototype.arrayBuffer,decode=AudioContext.prototype.decodeAudioData;
      Response.prototype.arrayBuffer=async function(){
        const data=await bytes.call(this);
        if(/\/(ring|win)\.ogg$/.test(this.url))ringBytes.add(data);
        return data;
      };
      AudioContext.prototype.decodeAudioData=async function(data){
        const buffer=await decode.call(this,data);
        if(ringBytes.has(data))ringBuffers.add(buffer);
        return buffer;
      };
      const start=AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start=function(...args){
        if(ringBuffers.has(this.buffer))window.notes++;
        return start.apply(this,args);
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(()=>window.gameReady,null,{polling:50});
    await page.locator('#clubHome [data-route=solo]').click();
    await page.evaluate(()=>frameGame(2));
    const box=id=>page.locator(id).boundingBox();
    await page.locator('#toolsMenu summary').click();
    await page.waitForFunction(()=>getComputedStyle(toolsMenu.querySelector('.headerBtns')).opacity==='1',null,{polling:40});
    const menu=await box('.headerBtns');
    assert.ok(menu.width<=228 && menu.height<height*.8 && menu.x>=0 && menu.x+menu.width<=width,JSON.stringify({width,height,menu}));
    for(const id of ['audio','regionShortcut']) {
      assert.equal(await page.locator('#flightHeader .topActions #'+id).count(),1);
      assert.equal(await page.locator('#toolsMenu #'+id).count(),0);
    }
    await page.screenshot({path:out+'/'+width+'-menu.png'});
    const fold=page.locator('#foldHeader');
    const openY=(await box('#compass')).y;
    await fold.click();
    await page.waitForFunction(()=>flightHeader.getBoundingClientRect().bottom<=1,null,{polling:40,timeout:3000});
    assert.equal(await fold.getAttribute('aria-expanded'),'false');
    assert.ok(await page.evaluate(()=>flightHeader.inert && !toolsMenu.open));
    assert.ok((await box('#compass')).y<openY-24);
    const tapBox=await box('#foldHeader');
    assert.ok(tapBox.x>=0 && tapBox.x+tapBox.width<=width && tapBox.width>=44 && tapBox.height>=44);
    await page.screenshot({path:out+'/'+width+'-folded.png'});
    await fold.click();
    await page.waitForFunction(()=>Math.abs(flightHeader.getBoundingClientRect().top)<1,null,{polling:40,timeout:3000});
    await page.locator('#toolsMenu summary').click();
    await page.locator('#challengeMenu').click();
    assert.equal(await page.locator('#navTitle').textContent(),'穿环挑战');
    await page.waitForFunction(()=>getComputedStyle(navDialog).opacity==='1',null,{polling:40});
    const closing=await page.evaluate(()=>{
      navDialog.close();
      const rect=audio.getBoundingClientRect();
      return [navDialog.open,document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)?.closest('button')?.id];
    });
    assert.deepEqual(closing,[false,'audio'],'dialog closure immediately releases the controls');
    await page.locator('#regionShortcut').click();
    assert.match(await page.locator('#chartLocation').textContent(),/[A-H][1-6]/);
    await page.locator('#regionChoices').selectOption('1');
    assert.equal(await page.locator('.chartPin').nth(1).getAttribute('aria-pressed'),'true');
    await page.waitForFunction(()=>getComputedStyle(navDialog).opacity==='1',null,{polling:40});
    const navBox=await box('#navDialog'), challengeEntry=await box('#navChallenge');
    assert.ok(challengeEntry.y+challengeEntry.height<navBox.y+navBox.height,'map actions fit inside the dialog');
    await page.screenshot({path:out+'/'+width+'-map-card.png'});
    await page.locator('#setRoute').click();
    await page.evaluate(()=>frameGame(2));
    assert.ok(await page.locator('#bearingTarget').isVisible());
    await page.locator('#routeRead').waitFor({state:'hidden'});
    assert.match(await page.locator('#routeText').textContent(),/椰影环礁/);
    await page.screenshot({path:out+'/'+width+'-navigation.png'});
    const bearings=await page.evaluate(async()=>{
      const {updateCompass,gridReference}=await import('/src/ui/compass.js');
      const {mapWidth,mapDepth}=await import('/src/world/regions.js');
      const sample=(heading,destination)=>{
        updateCompass({x:0,z:0},heading*Math.PI/180,destination*Math.PI/180);
        return [trackNow.textContent,bearingTarget.dataset.edge,bearingTarget.style.left];
      };
      const seam=[sample(359,1),sample(1,359)];
      const edges=[sample(0,-90)[1],sample(0,90)[1]];
      const x=mapWidth/2, z=mapDepth/2;
      return {seam,edges,grid:[gridReference(1-x,1-z),gridReference(x-1,z-1),gridReference(x+1,z+1)]};
    });
    assert.deepEqual(bearings.edges,['left','right']);
    assert.deepEqual(bearings.grid,['A1','H6','A1']);
    assert.ok(bearings.seam[0][2].includes('51.67%') && bearings.seam[1][2].includes('48.33%'));
    if(width===1200) {
      const arrival=await page.evaluate(async()=>{
        const {updateNavigation}=await import('/src/ui/navigation.js');
        const {paintAtmosphere}=await import('/src/world/atmosphere.js');
        const {rescue}=await import('/src/models/parachutist.js');
        const {camera}=await import('/src/core/renderer.js');
        const {flightState}=await import('/src/state/session.js');
        const {regions,mapWidth}=await import('/src/world/regions.js');
        const mode=flightState.mode, rescueQ=rescue.quaternion.clone(), cameraQ=camera.quaternion.clone();
        flightState.mode='chute';
        rescue.rotation.set(0,Math.PI/2,0);
        const target=regions[1],pos=rescue.position.clone().set(target.x+mapWidth,35,target.z);
        updateNavigation(pos,1,paintAtmosphere(pos,0));
        camera.rotateY(1.4);updateNavigation(pos,1,paintAtmosphere(pos,0));
        const snapshot=[trackNow.textContent,bearingTarget.hidden,routeText.textContent,gridNow.textContent];
        rescue.quaternion.copy(rescueQ);camera.quaternion.copy(cameraQ);flightState.mode=mode;
        return snapshot;
      });
      assert.deepEqual(arrival,['090°',true,'椰影环礁 · 已抵达','F4']);
    }
    await page.locator('#regionShortcut').click();
    assert.equal(await page.locator('#routeRead').isVisible(),true);
    const activeNav=await box('#navDialog'), activeEntry=await box('#navChallenge');
    assert.ok(activeEntry.y+activeEntry.height<activeNav.y+activeNav.height,'active route keeps the actions inside the dialog');
    await page.locator('#clearRoute').click();
    await page.evaluate(()=>frameGame());
    assert.equal(await page.locator('#bearingTarget').isVisible(),false);
    assert.equal(await page.locator('#audio').getAttribute('aria-pressed'),'true');
    await page.locator('#regionShortcut').click();
    await page.locator('#navChallenge').click();
    assert.equal(await page.locator('#navMap').isVisible(),false);
    await page.locator('#navBack').click();
    assert.equal(await page.locator('#navMap').isVisible(),true);
    await page.locator('#navChallenge').click();
    await page.locator('#challengeChoices button').first().click();
    await page.evaluate(()=>frameGame(2));
    if(width===1200) {
      await page.screenshot({path:out+'/rings-flight.png'});
      const result=await page.evaluate(async()=>{
        const {challenge}=await import('/src/state/challenge.js');
        const {flightState}=await import('/src/state/session.js');
        const {stepChallenge,updateChallenge}=await import('/src/ui/challenge.js');
        const {rig}=await import('/src/models/aircraft.js');
        const {scene}=await import('/src/core/renderer.js');
        const group=scene.getObjectByName('穿环航线');
        const lead=group.children[0],halo=lead.children[0].material.uniforms;
        const startTime=halo.clock.value;
        frameGame(4);
        const animates=halo.clock.value>startTime;
        play.click();frameGame(3);const pausedTime=halo.clock.value;frameGame(6);
        const frozen=pausedTime===halo.clock.value;play.click();
        function cross(forward=true) {
          const gate=challenge.gates[challenge.index];
          const normal=rig.position.clone().fromArray(gate.normal).multiplyScalar(forward?1:-1);
          const center=rig.position.clone().fromArray(gate.center);
          rig.position.copy(center).add(normal);
          stepChallenge(center.sub(normal),1/120);updateChallenge();
        }
        const atStart=notes;
        cross(false);
        const wrongWay=[challenge.index,notes-atStart];
        cross();flightState.clock+=.25;updateChallenge();
        for(let i=0;i<100 && notes===atStart;i++)await new Promise(r=>setTimeout(r,10));
        const first=[challenge.index,notes-atStart,lead.visible,halo.passed.value,lead.material.visible];
        audio.click();
        while(challenge.status==='active') cross();
        await new Promise(r=>setTimeout(r,100));
        const finalGate=group.children.at(-1);
        const final=[challenge.index,challenge.status,finalGate.visible,group.visible,notes-atStart];
        flightState.clock+=1;updateChallenge();
        const gone=!group.visible;
        challengeRestart.click();
        return {animates,frozen,wrongWay,first,final,gone,restarted:group.children[0].visible&&group.children[0].material.visible};
      });
      assert.deepEqual(result.wrongWay,[0,0]);assert.deepEqual(result.first.slice(0,3),[1,1,true]);
      assert.ok(result.first[3]>.2 && result.first[3]<.5 && !result.first[4]);
      assert.deepEqual(result.final,[6,'complete',true,true,1]);
      assert.ok(result.animates && result.frozen && result.gone && result.restarted);
      // Keep the camera and observer stationary to show only the scored ring's expansion.
      const stills=await page.evaluate(async()=>{
        const {scene,renderer,camera}=await import('/src/core/renderer.js');
        const {rig}=await import('/src/models/aircraft.js');
        const {challenge}=await import('/src/state/challenge.js');
        const {flightState}=await import('/src/state/session.js');
        const {updateChallenge,stepChallenge}=await import('/src/ui/challenge.js');
        const gate=challenge.gates[0],center=rig.position.clone().fromArray(gate.center);
        const normal=rig.position.clone().fromArray(gate.normal),saved=rig.position.clone();
        const cam=camera.clone();cam.fov=43;cam.position.copy(center).addScaledVector(normal,-43);
        cam.lookAt(center);cam.updateProjectionMatrix();
        const capture=()=>{renderer.render(scene,cam);return renderer.domElement.toDataURL().split(',')[1];};
        const frames=[capture()];
        rig.position.copy(center).add(normal);stepChallenge(center.clone().sub(normal),1/120);
        rig.position.copy(saved);
        for(const tick of [.22,.28,.37]){flightState.clock+=tick;updateChallenge();frames.push(capture());}
        return frames;
      });
      for(const [i,png] of stills.entries()) await writeFile(out+'/gate-'+i+'.png',Buffer.from(png,'base64'));
      assert.equal(new Set(stills).size,4);
      results.push(result);
    }
    const crash=()=>page.evaluate(async()=>{
      const {beginImpact}=await import('/src/effects/impact.js');
      const {rig}=await import('/src/models/aircraft.js');
      beginImpact({point:rig.position.clone().setY(0),water:true},true);
      frameGame(2);
    });
    await fold.click();
    await crash();
    const retry=page.getByRole('button',{name:'重试挑战'});
    assert.equal(await retry.isVisible(),true);
    for (const id of ['joystick','boost','bail','modeBtn','stuntToggle','gunFire','missileFire','fp','cam']) {
      assert.equal(await page.locator('#'+id).isVisible(),false,`${id} is hidden after a crash`);
    }
    assert.equal(await retry.locator('.restartFace').evaluate(face=>getComputedStyle(face).animationName),'recoveryGlow');
    await page.screenshot({path:out+'/'+width+'-challenge-retry.png'});
    await page.locator('#photoButton').click();
    assert.equal(await retry.isVisible(),false);
    await page.locator('#photoBack').click();
    assert.equal(await retry.isVisible(),true);
    await retry.click();
    assert.equal(await page.locator('#challengeRead').getAttribute('data-passed'),'0');
    assert.equal(await page.locator('#status').textContent(),'手动驾驶');
    assert.equal(await page.evaluate(()=>flightHeader.inert),true);
    await page.locator('#challengeExit').click();
    await crash();
    const relaunch=page.getByRole('button',{name:'重新起飞',exact:true});
    assert.equal(await relaunch.isVisible(),true);
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await relaunch.locator('.restartFace').evaluate(face=>getComputedStyle(face).animationName),'none');
    await relaunch.click();
    assert.equal(await page.locator('#status').textContent(),'手动驾驶');
    assert.equal(await relaunch.isVisible(),false);
    await fold.click();
    if(width<600) {
      await page.locator('#play').click();
      assert.equal(await page.locator('#gunFire').isEnabled(),false);
      assert.equal(await page.locator('#missileFire').isEnabled(),false);
      await page.locator('#play').click();
      assert.equal(await page.locator('#gunFire').isEnabled(),true);
      assert.equal(await page.locator('#missileFire').isEnabled(),true);
    }
    if(width<600) await page.locator('#bail').click();
    else await page.keyboard.press('e');
    assert.equal(await relaunch.isVisible(),false,'parachute flight omits the crash prompt');
    assert.equal(await page.locator('#joystick').isVisible(),width<600,'parachute leaves touch movement available');
    assert.equal(await page.locator('#cam').isEnabled(),true,'parachute leaves the camera available');
    assert.deepEqual(errors,[]);
    results.push({width,height,menu,tapBox,bearings});
    await page.close();
  }
  await writeFile(out+'/checks.json',JSON.stringify(results,null,2));
  console.log('PASS fold, compact menu, navigation, north seam, gate pulses, scoring, audio mute and crash recovery');
} finally {await browser.close();await server.close();}
