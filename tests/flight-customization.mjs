import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { launchBrowser } from './browser.mjs';

const out = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/flight-customization');
await mkdir(out, { recursive:true });
const url = pathToFileURL(resolve('dist/dudu-flight-v14.html')).href;
const evidence = (p, name) => p.screenshot({ path:resolve(out,name+'.png') });
const mobile = { viewport:{width:390,height:844}, deviceScaleFactor:1, isMobile:true, hasTouch:true };
async function launch(t, options={}, init) {
  const browser = await launchBrowser();
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:1200,height:720},offline:true,reducedMotion:'reduce',...options});
  p.setDefaultTimeout(15000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  if(init) await p.addInitScript(init);
  await p.goto(url);
  await p.locator('#clubHome[open]').waitFor();
  assert.deepEqual(errors,[]);
  t.after(()=>assert.deepEqual(errors,[]));
  return p;
}
const click = (p,id) => p.locator('#'+id).click();
async function solo(p) { await p.locator('[data-route=solo]').click(); }
async function menu(p,id) { await p.locator('#toolsMenu summary').click(); await click(p,id); }
async function graphics(p) {
  await p.locator('[data-route=settings]').click(); await click(p,'tab-graphics');
}
async function editor(p) { await click(p,'tab-touch'); await click(p,'openTouchEditor'); await p.locator('#touchEditor[open]').waitFor(); }
const focusId=p=>p.evaluate(()=>document.activeElement.id);

async function imageChange(page, first, second) {
  // Compare decoded pixels. GPU dithering can change a channel by one at a static edge.
  return page.evaluate(async ([a,b]) => {
    async function pixels(encoded) {
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      const bitmap=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
      const context=new OffscreenCanvas(bitmap.width,bitmap.height).getContext('2d');context.drawImage(bitmap,0,0);bitmap.close();
      return context.getImageData(0,0,context.canvas.width,context.canvas.height).data;
    }
    const [x,y]=await Promise.all([pixels(a),pixels(b)]);let changed=0;
    for(let i=0;i<x.length;i+=4) if(Math.max(Math.abs(x[i]-y[i]),Math.abs(x[i+1]-y[i+1]),Math.abs(x[i+2]-y[i+2]))>4) changed++;
    return 4*changed/x.length;
  }, [first.toString('base64'),second.toString('base64')]);
}

test('fixed sunset and animated sunset', async t=>{
  const p=await launch(t,{viewport:{width:1672,height:941},deviceScaleFactor:1});
  await p.mouse.move(820,8);
  await p.waitForTimeout(500);
  const a=await evidence(p,'sunset');
  await p.waitForTimeout(300);
  const still=await imageChange(p,a,await p.screenshot());
  assert.ok(still < .00005, 'static pixel difference '+still);
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.waitForTimeout(300);
  const first=await evidence(p,'sunset-motion-a');
  await p.waitForTimeout(650);
  const motion=await imageChange(p,first,await evidence(p,'sunset-motion-b'));
  assert.ok(motion>.01,'moving pixel fraction '+motion);
  await writeFile(resolve(out,'motion.json'),JSON.stringify({still,motion,viewport:[1672,941],dpr:1}));
});

test('desktop menu, flight switch and hint keyboard persistence', async t=>{
  const p=await launch(t);
  await solo(p);
  assert.equal(await p.locator('#modeBtn').getAttribute('data-mode'),'manual');
  await click(p,'modeBtn'); assert.equal(await p.locator('#modeBtn').getAttribute('data-mode'),'autopilot');
  await p.keyboard.press('g'); assert.equal(await p.locator('#modeBtn').getAttribute('data-mode'),'auto');
  await click(p,'modeBtn');assert.equal(await p.locator('#modeBtn').getAttribute('data-mode'),'manual');
  await p.locator('#dismissHints').focus(); await p.keyboard.press('Enter');
  assert.equal(await p.locator(':focus').textContent(),'关闭一次');
  await p.keyboard.press('Escape');assert.equal(await focusId(p),'dismissHints');
  await p.keyboard.press('Enter');await p.keyboard.press('Enter');
  assert.equal(await p.locator('.flightHint').isVisible(),false);
  assert.ok(await p.locator('#toolsMenu summary').evaluate(n=>n===document.activeElement));
  await p.reload();await solo(p);assert.ok(await p.locator('.flightHint').isVisible());
  await click(p,'dismissHints');await p.keyboard.press('Tab');await p.keyboard.press('Enter');
  await p.reload();await solo(p);assert.equal(await p.locator('.flightHint').isVisible(),false);
  await menu(p,'clubOptions');await click(p,'tab-graphics');await click(p,'restoreDesktopHints');await p.keyboard.press('Escape');
  assert.ok(await p.locator('.flightHint').isVisible());
  await p.locator('#toolsMenu summary').click();
  const buttons=p.locator('#toolsMenu .headerBtns button');
  assert.deepEqual(await buttons.allTextContents(),['多人联机','机库与涂装','穿环挑战','操作说明','设置','关于']);
  const positions=await buttons.evaluateAll(bs=>bs.map(b=>[b.offsetLeft,b.offsetTop,b.querySelector('svg').clientWidth]));
  assert.ok(positions.every(([x,y,w],i)=>x===positions[0][0] && w>0 && (!i || y>positions[i-1][1])));
  await evidence(p,'flight-menu');
  await click(p,'flightAbout');await p.locator('#clubAbout[open]').waitFor(); await p.keyboard.press('Escape');
  await menu(p,'help');await p.locator('#guide[open]').waitFor();await p.keyboard.press('Escape');
  await menu(p,'challengeMenu');await p.locator('#challengeRoutes').waitFor();await p.keyboard.press('Escape');
  await menu(p,'model');await p.locator('#backModel').waitFor();await click(p,'backModel');
  await menu(p,'clubLobby');await p.locator('#clubPanel[open]').waitFor();
});

test('touch edit, save, cancel, bounds, scaled multi-touch and simulated rotation',async t=>{
  const p=await launch(t,mobile);
  await p.locator('[data-route=settings]').tap();
  await editor(p);
  const panel=p.locator('#touchEditor');
  const board=panel.locator('.layoutBoard');
  const change=async (key,value)=>panel.locator('[data-edit='+key+']').fill(String(value));
  const touchSession=await p.context().newCDPSession(p);
  const touch=(type,points)=>touchSession.send('Input.dispatchTouchEvent',{type,touchPoints:points});
  async function center(node) {const b=await node.boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};}
  async function dragTo(key,x,y) {
    const box=await board.boundingBox(),start=await center(panel.locator('[data-key='+key+']'));
    await touch('touchStart',[{...start,id:1}]); await touch('touchMove',[{x:box.x+box.width*x,y:box.y+box.height*y,id:1}]);await touch('touchEnd',[]);
  }
  await dragTo('joystick',.33,.66);
  await change('scale',145); await change('opacity',65);
  await panel.locator('[aria-label=向右微调]').tap();
  await dragTo('lock',.999,.999);
  await dragTo('boost',.84,.57);
  await evidence(p,'touch-editor-portrait');
  await panel.locator('header select').selectOption('landscape');
  await dragTo('joystick',.24,.71);
  await change('scale',120);
  await panel.locator('[data-edit=save]').tap();
  await p.locator('#clubSettings .settingsBack').tap();await solo(p);
  assert.equal(await p.locator('#dismissHints').isVisible(),false);
  const stick=p.locator('#joystick'), boost=p.locator('#boost');
  const pos=await stick.boundingBox();
  assert.ok(pos.width>144 && Math.abs((pos.x+pos.width/2)/390-.33)<.03 && Math.abs((pos.y+pos.height/2)/844-.66)<.03,JSON.stringify(pos));
  assert.equal(await stick.evaluate(n=>getComputedStyle(n).opacity),'0.65');
  await p.evaluate(()=>{document.body.style.setProperty('--stage-safe-right','28px');document.body.style.setProperty('--stage-safe-bottom','20px');});
  await p.waitForFunction(()=>{ const b=document.querySelector('[data-hud=lock]'); return parseFloat(b.style.getPropertyValue('--touch-x'))+parseFloat(b.style.getPropertyValue('--touch-size'))<=innerWidth-28.0 && parseFloat(b.style.getPropertyValue('--touch-y'))+parseFloat(b.style.getPropertyValue('--touch-size'))<=innerHeight-20.0; });
  await p.evaluate(()=>{document.body.style.removeProperty('--stage-safe-right');document.body.style.removeProperty('--stage-safe-bottom');});
  await p.locator('#modeBtn').tap();assert.equal(await p.locator('#modeBtn').getAttribute('data-mode'),'autopilot');
  const first={...await center(stick),id:1}, second={...await center(boost),id:2};
  await touch('touchStart',[first]);first.x+=pos.width*.27;await touch('touchMove',[first]);await touch('touchStart',[first,second]);
  await p.locator('#joystick.engaged').waitFor();
  assert.equal(await p.locator('#modeBtn').getAttribute('data-mode'),'manual');
  assert.ok(await boost.evaluate(n=>n.classList.contains('down')));
  await touch('touchEnd',[]);await p.locator('#joystick.engaged').waitFor({state:'hidden'});
  assert.equal(await boost.evaluate(n=>n.classList.contains('down')),false);
  await p.reload();await solo(p);assert.deepEqual(await stick.boundingBox(),pos);
  await click(p,'wide');await p.locator('body.simLandscape').waitFor({state:'attached'});
  const landscapeSize=(await stick.boundingBox()).width;
  assert.ok(landscapeSize>116 && landscapeSize<132, String(landscapeSize));
  await menu(p,'clubOptions');await editor(p);
  assert.equal(await panel.locator('header select').inputValue(),'landscape');
  await evidence(p,'touch-editor-simulated');
  await panel.locator('[data-edit=reset]').tap();await panel.locator('[data-edit=cancel]').tap();await p.locator('#clubSettings .settingsBack').tap();
  assert.equal((await stick.boundingBox()).width,landscapeSize);
  await p.setViewportSize({width:844,height:390});
  await p.waitForFunction(()=>!document.body.classList.contains('simLandscape'));
  await menu(p,'clubOptions');await editor(p);
  await panel.locator('[data-edit=reset]').tap();await panel.locator('[data-edit=save]').tap();await p.locator('#clubSettings .settingsBack').tap();
  assert.ok((await stick.boundingBox()).width<landscapeSize);
});

test('automatic graphics uses rendered frames at two loads and preserves manual changes',async t=>{
  const p=await launch(t,{viewport:{width:640,height:360}});
  await graphics(p);
  const select=p.locator('#graphics-target'), result=p.locator('#graphicsResult');
  const finish=()=>p.waitForFunction(()=>/采用/.test(document.getElementById('graphicsResult').textContent),null,{timeout:150000});
  const records=[];
  const cdp=await p.context().newCDPSession(p);
  for (const [width,height,fps,cpuRate] of [[640,360,'30',1],[1672,941,'60',1],[1672,941,'120',8]]) {
    await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpuRate});
    await p.setViewportSize({width,height}); await select.selectOption(fps);
    await click(p,'tuneGraphics');await finish();
    const read=await result.textContent();
    assert.match(read,/渲染 [\d.]+ ms，首帧 [\d.]+ ms/);
    const stored=await p.evaluate(()=>JSON.parse(localStorage.getItem('dudu-air-graphics')));
    assert.equal(stored.calibratedTarget,Number(fps));
    const gpu=await p.evaluate(()=>{
      const gl=document.getElementById('view').getContext('webgl2'), info=gl.getExtension('WEBGL_debug_renderer_info');
      return info?gl.getParameter(info.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER);
    });
    records.push({width,height,fps,cpuRate,read,level:stored.calibratedLevel,gpu});
    console.log(JSON.stringify(records.at(-1)));
  }
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:1});
  await evidence(p,'graphics-result');
  await writeFile(resolve(out,'graphics-loads.json'),JSON.stringify(records,null,2));
  await click(p,'tuneGraphics');await click(p,'tab-audio');await click(p,'tab-graphics');
  assert.match(await result.textContent(),/取消/);
  await click(p,'tuneGraphics');await click(p,'tuneGraphics');assert.match(await result.textContent(),/取消/);
  await p.locator('.graphicsFields summary').click();await p.locator('#graphics-clouds').selectOption('off');
  await p.locator('#qualitySelect').selectOption('1');await p.reload();await graphics(p);
  assert.equal(await p.locator('#graphics-clouds').inputValue(),'off');assert.equal(await p.locator('#qualitySelect').inputValue(),'1');
  await click(p,'resetGraphics');assert.equal(await p.locator('#graphics-clouds').inputValue(),'auto');
  assert.equal(await p.locator('#qualitySelect').inputValue(),'auto');
  assert.equal(await p.locator('a[href="#flight-check"]').count(),1);
  const trial=p.waitForEvent('popup');await p.locator('a[href="#flight-check"]').click();const diagnostic=await trial;
  await diagnostic.locator('#perfDisplay').waitFor();await diagnostic.close();
});

test('future graphics storage and legacy preset survive calibration and reset',async t=>{
  const p=await launch(t,{viewport:{width:640,height:360}},()=>{
    localStorage.setItem('dudu-air-graphics','{"schemaVersion":99,"unknown":"keep"}');
    localStorage.setItem('dudu-air-pilot','{"schemaVersion":1,"lighting":"basic"}');
    localStorage.setItem('dudu-quality','1');
  });
  await graphics(p);await p.locator('#graphics-target').selectOption('30');await click(p,'tuneGraphics');
  await p.waitForFunction(()=>/采用/.test(document.getElementById('graphicsResult').textContent),null,{timeout:150000});
  assert.match(await p.locator('#graphicsResult').innerText(),/保留新版存档/);
  await click(p,'resetGraphics');
  const storage=await p.evaluate(()=>[localStorage.getItem('dudu-air-graphics'),localStorage.getItem('dudu-quality')]);
  assert.deepEqual(storage,['{"schemaVersion":99,"unknown":"keep"}','1']);
  assert.equal(await p.evaluate(()=>localStorage.getItem('dudu-air-pilot')),'{"schemaVersion":1,"lighting":"basic"}');
});

test('manual graphics parameters reach the actual flight renderer',async t=>{
  const p=await launch(t,{viewport:{width:960,height:600}},()=>{
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
      if(!renderer.isWebGLRenderer)return;
      const draw=renderer.render.bind(renderer);
      renderer.render=(scene,camera)=>{
        if(window.inspectNextFlight && !document.querySelector('dialog[open]')) {
          const record={ width:renderer.domElement.width,far:camera.far,environment:!!scene.environment,shadow:renderer.shadowMap.enabled };
          scene.traverse(node=>{
            if(node.isDirectionalLight && node.castShadow) {record.shadowSize=node.shadow.mapSize.x;record.shadowExtent=node.shadow.camera.right;}
            const uniforms=node.material?.uniforms;
            if(uniforms?.aircraftShadow) { record.water=uniforms.detail.value;record.reflections=uniforms.reflections.value; }
            if(uniforms?.simple && node.isMesh) {
              let visible=true;for(let n=node;n;n=n.parent)visible=visible&&n.visible;record.clouds=visible;
            }
          });
          window.renderedGraphics=record;window.inspectNextFlight=false;
        }
        return draw(scene,camera);
      };
    });
  });
  await graphics(p);await p.locator('.graphicsFields summary').click();
  for(const [key,value] of Object.entries({renderScale:'50',shadows:'512',shadowDistance:'near',reflections:'off',water:'simple',clouds:'off'})) {
    await p.locator('#graphics-'+key).selectOption(value);
  }
  await p.locator('#graphics-distance').focus();
  await p.keyboard.press('Home');
  await p.locator('#clubSettings .settingsBack').click();
  await p.evaluate(()=>{window.inspectNextFlight=true;});await solo(p);
  await p.waitForFunction(()=>!!window.renderedGraphics);
  assert.deepEqual(await p.evaluate(()=>window.renderedGraphics),{width:480,far:32,environment:false,shadow:true,shadowSize:512,shadowExtent:28,water:0,reflections:0,clouds:false});
});

test('auto target runs from defaults and interruptions discard pending measurements',async t=>{
  const p=await launch(t,{viewport:{width:960,height:540}});
  await graphics(p);
  await click(p,'tuneGraphics');
  await p.waitForFunction(()=>/采用/.test(document.getElementById('graphicsResult').textContent),null,{timeout:150000});
  const stored=await p.evaluate(()=>localStorage.getItem('dudu-air-graphics'));
  const calibration=JSON.parse(stored);
  assert.equal(calibration.target,'auto');assert.ok([30,60,120].includes(calibration.calibratedTarget));
  const result=p.locator('#graphicsResult');
  await p.evaluate(()=>{document.getElementById('tuneGraphics').click();document.getElementById('clubSettings').close();});
  await p.locator('#clubSettings').waitFor({state:'hidden'});await graphics(p);
  assert.match(await result.textContent(),/取消/);
  await p.evaluate(()=>{document.getElementById('tuneGraphics').click();window.dispatchEvent(new Event('blur'));});
  assert.match(await result.textContent(),/取消/);
  await p.evaluate(()=>{
    document.getElementById('tuneGraphics').click();
    document.getElementById('view').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
  });
  await p.waitForFunction(()=>/取消/.test(document.getElementById('graphicsResult').textContent));
  assert.equal(await p.evaluate(()=>localStorage.getItem('dudu-air-graphics')),stored);
});
