import { artifactPath, evidenceDir } from './release-target.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from './browser.mjs';

const url = pathToFileURL(resolve(artifactPath)).href;
const browser = await launchBrowser();
try {
  const context = await browser.newContext({ offline: true, viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await page.addInitScript(() => {
    let frame, now = 0;
    window.requestAnimationFrame = cb => { frame = cb; };
    window.step = (count = 1) => {
      for (let i = 0; i < count; i++) { now += 1000 / 60; frame(now); }
    };
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail}) => {
      if (detail.isScene && !window.gameScene) window.gameScene = detail;
      if (detail.isWebGLRenderer) {
        const render = detail.render.bind(detail);
        detail.render = (scene, camera) => { window.lastCamera = camera; render(scene, camera); };
      }
    });
  });
  const errors=[];
  page.on('pageerror', e => errors.push(e.message));
  const mouseClick = () => page.mouse.click(630,350);
  const waitLock = expected => page.waitForFunction(value =>
    (document.pointerLockElement === document.getElementById('view')) === value, expected);
  await page.goto(url);
  await page.evaluate(() => step(2));
  assert.equal(await page.locator('.keyStrip').isVisible(),true);
  assert.equal(await page.locator('.commands').isVisible(),false);
  await page.keyboard.press('g');
  assert.equal(await page.locator('#phase').textContent(),'自由飞行');
  await page.locator('#restartFlight').click();
  assert.deepEqual(await page.evaluate(() => gameScene.getObjectByName('航展飞机').position.toArray()),[0,33,0]);
  await page.evaluate(() => step());
  await mkdir(evidenceDir,{recursive:true});
  await page.screenshot({path:evidenceDir + '/desktop-free-flight.png'});
  await page.mouse.move(630,350); await page.mouse.down(); await page.mouse.move(700,370); await page.mouse.up();
  assert.equal(await page.evaluate(() => !!document.pointerLockElement),false,'a drag ends normally');
  await mouseClick(); await waitLock(true);
  await page.keyboard.press('f'); await page.evaluate(() => step());
  const initial=await page.evaluate(() => lastCamera.quaternion.toArray());
  await page.mouse.move(760,330,{steps:4}); await page.evaluate(() => step());
  const moved=await page.evaluate(() => lastCamera.quaternion.toArray());
  assert.ok(moved.some((v,i)=>Math.abs(v-initial[i])>.03),'locked mouse motion turns cockpit view');
  await page.keyboard.press('Escape'); await waitLock(false);
  // Fresh gestures after a browser Escape can be throttled. Each scenario uses a new session.
  for (const [key,selector] of [['h','#guide'],['m','#modelBar'],['p','#photoUI'],['Space','#status']]) {
    await page.reload(); await page.evaluate(() => step(2)); await mouseClick(); await waitLock(true);
    await page.keyboard.press(key); await waitLock(false);
    assert.ok(await page.locator(selector).isVisible());
    if(key==='Space') assert.equal(await page.locator(selector).textContent(),'已暂停');
  }
  await page.reload(); await page.evaluate(() => step(2));
  await page.keyboard.press('g');
  await mouseClick(); await waitLock(true);
  await page.evaluate(() => { gameScene.getObjectByName('航展飞机').position.set(0,-1,110); step(3); });
  await waitLock(false);
  await mouseClick();
  assert.equal(await page.evaluate(() => !!document.pointerLockElement),false);
  await page.locator('#crashRestart').click();
  assert.equal(await page.locator('#status').textContent(),'手动驾驶');
  await page.reload(); await page.evaluate(() => step(2));
  await page.keyboard.press('e');
  assert.equal(await page.locator('#restartFlight').getAttribute('aria-label'),'就地重新起飞');
  await page.locator('#restartFlight').click();
  assert.equal(await page.locator('#status').textContent(),'手动驾驶');
  await page.evaluate(() => { HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new Error('denied')); });
  await mouseClick();
  await page.waitForFunction(() => mouseHint.textContent.includes('拖动'));
  assert.deepEqual(errors,[]);
  console.log('PASS desktop keyboard strip; real pointer lock, camera movement, Escape and modal releases; denied-lock fallback; both header relaunch actions');
} finally { await browser.close(); }
