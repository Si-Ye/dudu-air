import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { launchBrowser } from './browser.mjs';
import { createGraphicsStore,distanceAtStep,distanceSteps } from '../src/core/graphics-preferences.js';

test('legacy distances are migrated and the range is monotonic', () => {
  for (const [legacy, expected] of Object.entries({near:420,medium:880,far:1700,auto:'auto'})) {
    const store=createGraphicsStore({getItem:()=>JSON.stringify({schemaVersion:1,distance:legacy})});
    assert.equal(store.get().distance,expected);
  }
  assert.equal(distanceAtStep(0),32);
  assert.equal(distanceAtStep(distanceSteps),16000);
  for(let i=1;i<=distanceSteps;i++) assert.ok(distanceAtStep(i)>distanceAtStep(i-1));
});

test('draw distance clips the same real harbor landmark at two horizons and survives reload',async t => {
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:960,height:640},offline:true,reducedMotion:'reduce'});
  await page.addInitScript(()=>{
    window.__THREE_DEVTOOLS__=new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe',({detail:renderer})=>{
      if(!renderer.isWebGLRenderer) return;
      const draw=renderer.render.bind(renderer);
      renderer.render=(scene,camera)=>{
        if(!window.inspectHarbor || document.querySelector('dialog[open]')) return draw(scene,camera);
        const harbor=scene.getObjectByName('海风港湾·灯塔与仓栈');
        if(!harbor) return draw(scene,camera);
        window.inspectHarbor=false;
        const probe=camera.clone(), center=harbor.getWorldPosition(camera.position.clone());
        center.y+=8;
        probe.position.copy(center);
        probe.position.x+=90;probe.position.y+=30;probe.position.z+=105;
        probe.lookAt(center);
        const hooks=new Map();
        let draws=0;
        harbor.traverseVisible(item=>{
          if(!item.isMesh)return;
          const original=item.onBeforeRender;
          hooks.set(item,original);
          item.onBeforeRender=function(...args){ draws++;original.apply(this,args); };
        });
        try {
          draw(scene,probe);
          window.harborSample={far:probe.far,draws,fog:scene.fog.density};
        } finally {
          for(const [mesh,original] of hooks) mesh.onBeforeRender=original;
        }
      };
    });
  });
  await page.goto(pathToFileURL(resolve('dist/dudu-flight-v14.html')).href);
  async function settings() {
    await page.locator('#clubHome [data-route=settings]').click();
    await page.locator('#tab-graphics').click();
  }
  const slider=page.locator('#graphics-distance'), samples=[];
  for(const key of ['Home','End']) {
    await settings();
    await slider.focus();
    await page.keyboard.press(key);
    await page.locator('#clubSettings .settingsBack').click();
    await page.evaluate(()=>{window.inspectHarbor=true;});
    await page.locator('#clubHome [data-route=solo]').click();
    await page.waitForFunction(()=>!!window.harborSample);
    samples.push(await page.evaluate(()=>window.harborSample));
    await page.reload();
  }
  assert.equal(samples[0].far,32);
  assert.equal(samples[0].draws,0);
  assert.equal(samples[1].far,16000);
  assert.ok(samples[1].draws>0);
  assert.ok(samples[1].fog<samples[0].fog);
  await settings();
  assert.equal(await slider.getAttribute('aria-valuetext'),'128 公里');
  await page.getByRole('button',{name:'随画质',exact:true}).click();
  assert.match(await slider.getAttribute('aria-valuetext'),/^自动/);
  const output=resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/release-review');
  await mkdir(output,{recursive:true});
  await writeFile(resolve(output,'horizons.json'),JSON.stringify(samples,null,2));
});
