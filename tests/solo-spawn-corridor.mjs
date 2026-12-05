import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const vite=await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
await vite.listen();
const browser=await launchBrowser();
try {
  const page=await browser.newPage();
  await page.addInitScript(()=>{window.requestAnimationFrame=()=>0;});
  await page.goto(vite.resolvedUrls.local[0]);
  await page.locator('#clubHome [data-route=solo]').evaluate(button=>button.click());
  const report=await page.evaluate(async()=>{
    const {relaunch}=await import('/src/simulation/rescue.js');
    const {updateFlight}=await import('/src/simulation/flight.js');
    const {flightState}=await import('/src/state/session.js');
    const {impact}=await import('/src/state/impact.js');
    const {rig}=await import('/src/models/aircraft.js');
    const {beforeP,beforeQ,contact,terrainAt}=await import('/src/world/collision.js');
    const {placeMap}=await import('/src/world/harbors.js');
    const testSites=[[97,-25],[270,-40],[554,-123],[-324,-15],[-662,-351]];
    const starts=[];
    // A repeatable selection of real launch offsets and headings in all five regions.
    let state=13793;
    const random=Math.random;
    Math.random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    try {
      for (const [x,z] of testSites) for (let n=0;n<8;n++) {
        flightState.mode='crashed';
        impact.pos.set(x,0,z);
        relaunch();
        const origin=rig.position.clone();
        let minimum=Infinity;
        for (let i=0;i<420;i++) {
          flightState.clock+=1/60;
          beforeP.copy(rig.position);beforeQ.copy(rig.quaternion);
          updateFlight(1/60);
          const hit=contact(beforeP,beforeQ);
          if (hit) throw Error(JSON.stringify({site:[x,z],frame:i,origin:origin.toArray(),pos:rig.position.toArray(),
            heading:flightState.heading,ground:terrainAt(rig.position.x,rig.position.z,true),hit:hit.point.toArray(),label:hit.label}));
          placeMap(rig.position,flightState.clock);
          minimum=Math.min(minimum,rig.position.y-terrainAt(rig.position.x,rig.position.z,true));
        }
        starts.push({site:[x,z],origin:origin.toArray(),spread:Math.hypot(origin.x-x,origin.z-z),minimum});
      }
    } finally {Math.random=random;}
    return starts;
  });
  assert.equal(report.length,40);
  assert.ok(report.every(r=>r.spread>=8 && r.spread<=28 && r.minimum>5));
  const out=resolve('test-results/v14/airspace');
  await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'solo-corridors.json'),JSON.stringify(report,null,2));
  console.log(report.length+' safe seven-second launches, minimum ground clearance '+Math.min(...report.map(r=>r.minimum)).toFixed(2));
} finally {await browser.close();await vite.close();}
