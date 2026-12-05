import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { launchBrowser } from './browser.mjs';

const target = resolve('dist/dudu-flight-v14.html');
const out = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/home-refresh');
const viewport = {width:487, height:1094};
const ready = page => page.waitForFunction(() => !document.documentElement.hasAttribute('data-home-boot'));
const visual = page => page.evaluate(() => {
  const home = document.getElementById('clubHome');
  const buttons = [...home.querySelectorAll('[data-route]')];
  const style = selector => getComputedStyle(document.querySelector(selector));
  return {
    home:home.open,
    scene:home.dataset.scene,
    hud:style('#flightHeader').visibility,
    menu:buttons.map(button => ({
      shape:getComputedStyle(button).clipPath,
      width:button.offsetWidth,
      height:button.offsetHeight,
    })),
    title:document.getElementById('departuresTitle').getBoundingClientRect().toJSON(),
    titleEnd:document.querySelector('#departuresTitle span').getBoundingClientRect().right,
    pageWidth:document.documentElement.scrollWidth,
  };
});

test('the first paint is the actual home and early input survives a delayed flight bundle', async t => {
  const html = await readFile(target, 'utf8');
  const split = html.indexOf('<script>\n/* Three.js');
  assert.ok(split > 0);
  let resume;
  // Stream the actual built HTML up to the game script, holding that script until after the first screenshot.
  const server = createServer((req, res) => {
    res.writeHead(200, {'Content-Type':'text/html;charset=utf-8', 'Cache-Control':'no-store'});
    res.write(html.slice(0,split));
    resume = () => res.end(html.slice(split));
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const browser = await launchBrowser();
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); });
  const page = await browser.newPage({viewport, reducedMotion:'reduce', isMobile:true, hasTouch:true});
  const url = 'http://127.0.0.1:' + server.address().port;
  await mkdir(out,{recursive:true});
  const records = [];
  for (const scene of ['sunset','hangar']) {
    if (scene === 'hangar') await page.evaluate(() =>
      localStorage.setItem('dudu-air-pilot',JSON.stringify({schemaVersion:1,homeScene:'hangar',onboarded:true})));
    await page.goto(url,{waitUntil:'commit'});
    const home = page.locator('#clubHome[open]');
    await home.waitFor();
    const start = await visual(page);
    assert.equal(start.scene, scene);
    assert.equal(start.hud,'hidden');
    assert.equal(start.pageWidth,viewport.width);
    assert.ok(start.titleEnd <= viewport.width,'the full wordmark fits at first paint');
    assert.equal(start.menu.length,5);
    assert.ok(start.menu.every(item => item.shape === start.menu[0].shape && item.shape.startsWith('polygon') && item.height >= 44));
    await page.screenshot({path:resolve(out,scene+'-first.png')});
    if (scene === 'hangar') await home.locator('[data-route=settings]').tap();
    resume();
    await page.waitForLoadState('load');
    if (scene === 'hangar') {
      await page.locator('#clubSettings[open]').waitFor();
      await page.locator('#clubSettings .settingsBack').click();
    }
    await ready(page);
    const live = await visual(page);
    assert.equal(live.home,true);
    assert.equal(live.hud,'hidden');
    assert.equal(live.scene,scene);
    assert.ok(live.titleEnd <= viewport.width,'the full wordmark fits after rendering');
    assert.deepEqual(live.menu,start.menu);
    assert.ok(Math.abs(live.title.y-start.title.y)<2,'title position persists across the handoff');
    await page.screenshot({path:resolve(out,scene+'-live.png')});
    records.push({scene,start,live});
  }
  await writeFile(resolve(out,'first-paint.json'),JSON.stringify(records,null,2));
});

test('file refresh never paints flight instruments and keyboard focus has no rectangular frame', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport, offline:true, reducedMotion:'reduce'});
  await page.addInitScript(() => {
    window.hudFrames = 0;
    const sample = () => {
      const header = document.getElementById('flightHeader');
      if (header && getComputedStyle(header).visibility==='visible' && header.getClientRects().length) window.hudFrames++;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  await page.goto(pathToFileURL(target).href);
  for (let n = 0; n < 2; n++) {
    if (n) await page.reload();
    await ready(page);
    assert.equal(await page.locator('#clubHome:modal').count(),1);
    assert.equal(await page.evaluate(() => window.hudFrames),0);
  }
  const noFrame = element => element === document.activeElement && getComputedStyle(element).outlineStyle === 'none' &&
    getComputedStyle(element).boxShadow === 'none';
  const solo = page.locator('[data-route=solo]');
  await solo.focus();
  await page.keyboard.press('Tab');
  const multi = page.locator('[data-route=multi]');
  assert.ok(await multi.evaluate(noFrame));
  assert.equal(await multi.evaluate(element => getComputedStyle(element).textDecorationLine),'underline');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await solo.evaluate(noFrame));
  await page.keyboard.press('Enter');
  const brand = page.locator('#clubEntry');
  await brand.waitFor();
  assert.ok(await brand.evaluate(noFrame));
  assert.equal(await brand.locator('b').evaluate(element => getComputedStyle(element).textDecorationLine),'underline');
  await mkdir(out,{recursive:true});
  await page.screenshot({path:resolve(out,'flight-brand-focus.png')});
  await page.keyboard.press('Enter');
  await page.locator('#clubHome:modal').waitFor();
  assert.deepEqual(errors,[]);
});

test('the Pages build loads the selected portrait home before its game chunk', async t => {
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport, reducedMotion:'reduce'});
  const origin = 'https://si-ye.github.io/dudu-air/';
  const files = resolve('dist/pages-v14-public');
  let release;
  const held = new Promise(done => { release = done; });
  t.after(release);
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('dudu-air-pilot',JSON.stringify({schemaVersion:1,homeScene:'hangar'})));
  await page.route('**/*',async route => {
    const url = route.request().url();
    if (!url.startsWith(origin)) return route.abort();
    const name = url.slice(origin.length) || 'index.html';
    if (/^assets\/flight-runtime-.*\.js$/.test(name)) await held;
    return route.fulfill({path:resolve(files,name)});
  });
  await page.goto(origin,{waitUntil:'domcontentloaded'});
  await page.locator('#clubHome[open]').waitFor();
  const poster = await page.evaluate(async () => {
    const url = getComputedStyle(document.body,'::before').backgroundImage.match(/url\("(.+)"\)/)[1];
    const image = new Image(); image.src = url; await image.decode();
    return {url,width:image.naturalWidth,height:image.naturalHeight};
  });
  assert.match(poster.url,/hangar-portrait-/);
  assert.equal(poster.width,viewport.width);
  assert.equal(poster.height,viewport.height);
  assert.equal((await visual(page)).hud,'hidden');
  await page.locator('[data-route=solo]').click();
  release();
  await ready(page);
  await page.locator('#flightHeader').waitFor();
  assert.equal(await page.locator('#clubHome[open]').count(),0);
  assert.deepEqual(errors,[]);
});
