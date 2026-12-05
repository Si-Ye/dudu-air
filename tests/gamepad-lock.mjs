import {artifactPath,evidenceDir} from './release-target.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
let browser;
try {
  await server.listen();
  browser = await launchBrowser();
  const page = await browser.newPage({viewport:{width:1100,height:660}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    let queue = [], time = performance.now();
    window.requestAnimationFrame = fn => queue.push(fn);
    window.advance = count => {
      for (let i=0; i<count; i++) {
        time += 1000 / 60;
        const batch = queue;
        queue = [];
        for (const fn of batch) fn(time);
      }
    };
    const pad = window.testPad = {index:0,connected:true,mapping:'standard',axes:[0,0,0,0],
      buttons:Array.from({length:17}, () => ({pressed:false,value:0}))};
    Object.defineProperty(navigator, 'getGamepads', {value:() => [pad.connected ? pad : null]});
    window.pressPad = index => {
      pad.buttons[index].pressed = true;
      window.advance(1);
      pad.buttons[index].pressed = false;
      window.advance(1);
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.bringToFront();
  await page.locator('#clubHome:modal [data-route=solo]').click();
  const controls = await page.evaluate(async () => {
    const {flightState,viewState} = await import('/src/state/session.js');
    const {padInput} = await import('/src/state/gamepad.js');
    const {scene} = await import('/src/core/renderer.js');
    const live = name => scene.getObjectsByProperty('name',name).filter(o=>o.visible).length;
    const pad = window.testPad;
    window.advance(2);
    pad.axes = [.75,-.5,.65,0];
    pad.buttons[6].pressed = pad.buttons[7].pressed = true;
    window.advance(20);
    const analog = flightState.mode === 'manual' && padInput.x > .5 && padInput.y > .3 && viewState.orbit !== 0;
    const triggers = padInput.boost && live('黄色曳光') >= 2;
    pad.axes.fill(0);
    pad.buttons[5].pressed = true;
    window.advance(45);
    const single = live('航展导弹') === 1;
    pad.connected = false;
    window.advance(1);
    const disconnected = !padInput.gun && !padInput.boost;
    pad.connected = true;
    window.advance(1);
    const reconnect = !padInput.gun && !padInput.boost;
    pad.buttons.forEach(b=>b.pressed=false);
    window.advance(1);
    window.pressPad(3);
    const wheel = document.querySelector('#stuntWheel');
    const opened = wheel.open;
    window.pressPad(13);
    const focused = wheel.contains(document.activeElement);
    window.pressPad(0);
    const activated = !wheel.open;
    window.pressPad(8);
    const map = !!document.querySelector('dialog[open]');
    window.pressPad(1);
    window.pressPad(9);
    const paused = !flightState.playing;
    window.pressPad(9);
    window.pressPad(2);
    const cockpit = viewState.camMode === 4;
    window.pressPad(0);
    const ejected = !['manual','auto','crashed'].includes(flightState.mode);
    window.pressPad(0);
    const relaunched = flightState.mode==='manual';
    return {analog,triggers,single,disconnected,reconnect,opened,focused,activated,map,paused,cockpit,ejected,relaunched};
  });
  for (const [name,passed] of Object.entries(controls)) assert.ok(passed,name);

  const result = await page.evaluate(async () => {
    const {rig,weaponStations} = await import('/src/models/aircraft.js');
    const {renderer,camera,scene} = await import('/src/core/renderer.js');
    const {flightState} = await import('/src/state/session.js');
    const {rock} = await import('/src/world/terrain.js');
    const {placeMap} = await import('/src/world/harbors.js');
    const {updateTargetLock,lockedScenery,targetPoint,clearTargetLock} = await import('/src/ui/target-lock.js');
    const {clearOrdnance,stepOrdnance} = await import('/src/simulation/ordnance.js');
    const {pollGamepad} = await import('/src/ui/gamepad.js');
    const setFrames = n => {for(let i=0;i<n;i++) updateTargetLock(1/60,true);};
    clearOrdnance();
    flightState.mode='manual';
    placeMap(rock.position.clone(),0);
    scene.updateMatrixWorld(true);
    const marker=document.querySelector('#aimMarker');
    let house,center,acquiring;
    for(const item of scene.getObjectsByProperty('name','岸边船屋')) {
      item.geometry.computeBoundingSphere();
      center=item.localToWorld(item.geometry.boundingSphere.center.clone());
      camera.position.copy(center);
      camera.position.y+=22;
      camera.position.z+=19;
      camera.lookAt(center);
      clearTargetLock();
      setFrames(12);
      acquiring=marker.dataset.phase==='acquiring' && !lockedScenery();
      setFrames(29);
      if(lockedScenery()?.object===item) {house=item;break;}
    }
    if(!house) throw Error('船屋锁定未生效：'+marker.dataset.phase);
    const locked=marker.dataset.phase==='locked';
    camera.lookAt(center.clone().addScalar(190));
    setFrames(8);
    const lost=!lockedScenery();
    camera.lookAt(center);
    setFrames(48);
    const selected=lockedScenery();
    renderer.render(scene,camera);
    // Approach over the dock, away from the taller warehouse alongside this roof.
    const {forward} = await import('/src/simulation/flight-context.js');
    rig.quaternion.setFromUnitVectors(forward,center.clone().set(-.2,-.9,-.3).normalize());
    rig.position.copy(camera.position);
    rig.position.sub(weaponStations[0].missileMount.getWorldPosition(center.clone()).sub(rig.position));
    rig.updateMatrixWorld(true);
    const mount=weaponStations[0].missileMount;
    const start=mount.getWorldPosition(center.clone());
    window.finishLockShot=()=>{
      pollGamepad(1/60);
      window.testPad.buttons[5].pressed=true;
      pollGamepad(1/60);
      const shot=scene.getObjectByName('航展导弹');
      const fromMount=shot.visible && !mount.visible && shot.position.distanceTo(start)<.001;
      stepOrdnance(1/60);
      const direction=shot.position.clone().sub(start).normalize(),last=shot.position.clone();
      for(let i=0;i<4;i++) stepOrdnance(1/60);
      const curved=direction.dot(shot.position.clone().sub(last).normalize())<.999;
      for(let i=0;i<90;i++) stepOrdnance(1/60);
      return {fromMount,curved,hit:!house.parent && !shot.visible,reloaded:mount.visible,cleared:!targetPoint(selected,center)};
    };
    return {acquiring,locked,lost};
  });
  await mkdir(evidenceDir,{recursive:true});
  await page.screenshot({path:evidenceDir+'/lock.png',timeout:10000});
  const impact = await page.evaluate(()=>window.finishLockShot());
  for (const [name,passed] of Object.entries({...result,...impact})) assert.ok(passed,name);
  const batches = await page.evaluate(async () => {
    const {camera} = await import('/src/core/renderer.js');
    const {landforms,stoneGeo} = await import('/src/world/terrain.js');
    const {updateTargetLock,clearTargetLock,lockedScenery,targetPoint} = await import('/src/ui/target-lock.js');
    const {breakScenery} = await import('/src/world/projectile-contact.js');
    const acquire = () => {
      clearTargetLock();
      for(let n=0;n<38;n++) updateTargetLock(1/60,true);
      return lockedScenery();
    };
    const scenery = landforms.flatMap(root=>root.children);
    const checked=[];
    for(const type of ['tree','rock']) {
      let verified=false;
      for(const object of scenery.filter(o=>type==='tree' ? o.userData.treeSpecies : o.geometry===stoneGeo)) {
        if(object.count<2 || !object.visible) continue;
        // Remove the first instance while the last one is selected. It moves into slot zero.
        const index=object.count-1, transform=object.matrixWorld.clone();
        object.getMatrixAt(index,transform);
        object.geometry.computeBoundingSphere();
        const center=object.localToWorld(object.geometry.boundingSphere.center.clone().applyMatrix4(transform));
        camera.position.copy(center);
        camera.position.y+=13;
        camera.position.z+=.05;
        camera.lookAt(center);
        const target=acquire();
        if(target?.object!==object || target.instanceId!==index) continue;
        const point=center.clone();
        targetPoint(target,point);
        breakScenery({object,instanceId:0});
        const after=center.clone();
        const follows=targetPoint(target,after) && after.distanceTo(point)<1e-6 && target.instanceId===0;
        breakScenery(target);
        verified=follows && !targetPoint(target,after);
        break;
      }
      checked.push(verified);
    }
    return checked;
  });
  assert.deepEqual(batches,[true,true],'tree and rock targets retain identity when another instance disappears');
  await page.goto(pathToFileURL(resolve(artifactPath)).href);
  if (await page.locator('#clubHome[open]').count()) await page.locator('#clubHome [data-route=solo]').click();
  const packaged = await page.evaluate(() => {
    window.advance(2);
    window.testPad.axes[0]=.7;
    window.advance(3);
    window.testPad.axes[0]=0;
    window.pressPad(2);
    const cockpit=document.body.classList.contains('cockpit');
    window.pressPad(8);
    const map=document.getElementById('navDialog').open;
    window.pressPad(1);
    const back=!document.getElementById('navDialog').open;
    window.pressPad(12);
    const tools=document.getElementById('toolsMenu').open;
    window.pressPad(1);
    window.pressPad(13);
    const photo=document.body.classList.contains('photoMode');
    window.pressPad(1);
    window.pressPad(4);
      if (document.getElementById('modeBtn')?.dataset.mode === 'autopilot') {
        window.pressPad(4);
      }
    const auto=document.getElementById('status').textContent==='自动航展';
    return {cockpit,map,back,tools,photo,auto};
  });
  assert.deepEqual(packaged,{cockpit:true,map:true,back:true,tools:true,photo:true,auto:true},'offline HTML controller input');
  const padHints = page.locator('#padHints');
  const keyboardHints = page.locator('#keyboardHints');
  assert.ok(await padHints.isVisible());
  assert.equal(await keyboardHints.isVisible(),false);
  assert.match(await padHints.innerText(),/RT\/R2/);
  await page.keyboard.press('g');
  await page.evaluate(()=>{window.testPad.axes[0]=.09; window.advance(5);});
  assert.ok(await keyboardHints.isVisible(),'idle stick drift leaves keyboard hints in place');
  await page.evaluate(()=>{window.testPad.axes[0]=.7; window.advance(1);});
  assert.ok(await padHints.isVisible(),'moving the stick switches back');
  await page.mouse.move(250,160);
  await page.evaluate(()=>window.advance(2));
  assert.ok(await keyboardHints.isVisible(),'mouse takes over even with a held stick');
  await page.evaluate(()=>{window.testPad.axes[0]=0; window.pressPad(9);});
  assert.match(await padHints.innerText(),/^Start\/Options\s*继续$/);
  await page.evaluate(()=>window.pressPad(9));
  await page.screenshot({path:evidenceDir+'/desktop-gamepad-hints.png'});
  await page.evaluate(()=>window.pressPad(0));
  assert.ok(await page.locator('#padMoveHint').isVisible());
  assert.equal(await page.locator('#padRescueHint').textContent(),'重飞');
  assert.doesNotMatch(await padHints.innerText(),/机枪|导弹/);
  await page.evaluate(()=>{window.testPad.connected=false; window.advance(1);});
  assert.ok(await keyboardHints.isVisible(),'disconnect restores keyboard hints');
  assert.deepEqual(errors,[]);
  console.log('通过标准手柄轮询、模拟摇杆和扳机、断开重连、菜单与座舱、离机、停留锁定与移开失锁、肩键发射、弯曲飞行动画、船屋命中及机翼补充。');
} finally {
  await browser?.close();
  await server.close();
}
