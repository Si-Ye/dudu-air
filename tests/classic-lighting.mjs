import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from './browser.mjs';

const output=resolve('test-results/history-lighting/classic'), width=960, height=540;
await mkdir(output,{recursive:true});
const browser=await launchBrowser(), samples={};
try {
  for(const [label,artifact] of [['v13','v13'],['classic','v14'],['basic','v14']]) {
    const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,offline:true,reducedMotion:'reduce'});
    await page.addInitScript(label=>{
      localStorage.setItem('dudu-quality','2');
      localStorage.setItem('dudu-air-pilot',JSON.stringify({schemaVersion:1,lighting:label,onboarded:true}));
      const dev=window.__THREE_DEVTOOLS__=new EventTarget();
      dev.addEventListener('observe',({detail:r})=>{
        if(!r.isWebGLRenderer) return;
        const render=r.render.bind(r);
        r.render=(scene,camera)=>{
          if(window.captureCoast && !r.getRenderTarget()) {
            const sea=scene.children.find(o=>o.material?.uniforms?.t && o.material.uniforms.localWater);
            if(sea) {
              window.captureCoast=false;
              const sky=scene.children.find(o=>o.geometry?.type==='SphereGeometry' && o.material.isShaderMaterial);
              const old=sky.position.clone(), time=sea.material.uniforms.t.value;
              const view=camera.clone();
              view.position.set(-58,29,63);view.lookAt(30,9,-30);
              view.fov=52;view.zoom=1;view.aspect=960/540;view.updateProjectionMatrix();
              sky.position.copy(view.position);sea.material.uniforms.t.value=0;
              render(scene,view);
              const sun=scene.children.find(o=>o.isDirectionalLight && o.visible);
              const fill=scene.children.find(o=>o.isHemisphereLight);
              window.captured={png:r.domElement.toDataURL().split(',')[1],size:[r.domElement.width,r.domElement.height],
                hemisphere:fill.color.getHex(),ground:fill.groundColor.getHex(),intensity:fill.intensity,
                sun:sun.intensity,direction:sun.position.clone().sub(sun.target.position).normalize().toArray(),
                fog:scene.fog.density, water:sea.material.uniforms.localWater.value.getHex(),tone:r.toneMapping};
              sky.position.copy(old);sea.material.uniforms.t.value=time;
            }
          }
          return render(scene,camera);
        };
      });
    },label);
    await page.goto(pathToFileURL(resolve('dist/dudu-flight-'+artifact+'.html')).href);
    if(await page.locator('#clubHome[open]').count()) await page.locator('#clubHome [data-route=solo]').click();
    await page.evaluate(()=>window.captureCoast=true);
    await page.waitForFunction(()=>window.captured);
    const {png,...stats}=await page.evaluate(()=>window.captured);
    await writeFile(resolve(output,label+'.png'),Buffer.from(png,'base64'));
    samples[label]=stats;
    await page.close();
  }
  await writeFile(resolve(output,'comparison.json'),JSON.stringify(samples,null,2));
  for(const prop of ['size','hemisphere','ground','intensity','sun','tone']) assert.deepEqual(samples.classic[prop],samples.v13[prop],prop);
  assert.ok(samples.classic.direction.every((v,i)=>Math.abs(v-samples.v13.direction[i])<1e-5));
  assert.ok(Math.abs(samples.classic.fog-samples.v13.fog)<.00005);
  assert.notEqual(samples.basic.water,samples.classic.water);
  console.log('PASS fixed camera: retained V13 versus V14 classic warm fill, ground light, sun, tone and coastal fog');
} finally {await browser.close();}
