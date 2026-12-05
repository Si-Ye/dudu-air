import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

test('photo and wheel transitions reset the simulation clock once per change', async t => {
  const server = await createServer({server:{host:'127.0.0.1',port:0,hmr:false}});
  await server.listen();
  t.after(() => server.close());
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('#clubHome:modal [data-route=solo]').click();
  const result = await page.evaluate(async () => {
    const {timeRevision} = await import('/src/simulation/timestep.js');
    const {openPhoto, closePhoto} = await import('/src/ui/photo.js');
    const {uiState} = await import('/src/state/ui.js');
    const wheel = document.getElementById('stuntWheel');
    const toggle = document.getElementById('stuntToggle');
    const closed = () => new Promise(done => wheel.addEventListener('close', done, {once:true}));
    const measure = async action => {
      const previous = timeRevision();
      await action();
      return timeRevision() - previous;
    };
    const fromFlight = await measure(openPhoto);
    const duplicateOpen = await measure(openPhoto);
    const returnToFlight = await measure(closePhoto);
    toggle.click();
    const fromWheel = await measure(async () => {
      const event = closed();
      openPhoto();
      await event;
    });
    closePhoto();
    toggle.click();
    const normalClose = await measure(async () => {
      const event = closed();
      document.getElementById('wheelClose').click();
      await event;
    });
    toggle.click();
    const nativeClose = await measure(async () => {
      const event = closed();
      wheel.close();
      await event;
    });
    return {fromFlight,duplicateOpen,returnToFlight,fromWheel,normalClose,nativeClose,
      endedClosed:!wheel.open && !uiState.wheel && toggle.getAttribute('aria-expanded')==='false'};
  });
  assert.deepEqual(result,{fromFlight:1,duplicateOpen:0,returnToFlight:1,fromWheel:1,normalClose:1,nativeClose:1,endedClosed:true});
});
