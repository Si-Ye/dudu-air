import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v14/simplification/hud');
await mkdir(output, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
await server.listen();
const browser = await launchBrowser();
const results = [];
const rect = locator => locator.boundingBox();

async function checkRail(page, name, rotated = false) {
  // Wait for Vite's dependent CSS and the flight layout before measuring the canvas.
  await page.waitForFunction(rotated => {
    const compass = document.querySelector('#compass');
    const box = compass.getBoundingClientRect();
    const length = rotated ? box.height : box.width;
    return getComputedStyle(compass).position === 'absolute' && length >= 180 && length <= 265;
  }, rotated);
  const stage = await rect(page.locator('.stage'));
  const compass = await rect(page.locator('#compass'));
  const along = rotated ? 'y' : 'x', extent = rotated ? 'height' : 'width';
  const center = box => box[along] + box[extent] / 2;
  const error = Math.abs(center(compass) - center(stage));
  assert.ok(error < .75, JSON.stringify({ name, error, compass, stage }));
  for (const selector of ['.hudRail .info', '.hudRail .viewTools', '.hudRail .utilityTools', '#foldHeader']) {
    const neighbor = await rect(page.locator(selector));
    if (!neighbor) continue;
    const overlap = Math.min(compass.x + compass.width, neighbor.x + neighbor.width) - Math.max(compass.x, neighbor.x);
    const vertical = Math.min(compass.y + compass.height, neighbor.y + neighbor.height) - Math.max(compass.y, neighbor.y);
    assert.ok(overlap <= .75 || vertical <= .75, JSON.stringify({ name, selector, compass, neighbor }));
  }
  results.push({ name, centerError: error, compassLength: compass[extent] });
  await page.screenshot({ path: resolve(output, name + '.png') });
}

try {
  for (const [width, height, touch] of [[320, 740, true], [550, 1094, false], [550, 1094, true], [800, 390, true], [844, 390, true],
    [1024, 768, false], [1440, 900, false]]) {
    const name = `${width}x${height}-${touch ? 'touch' : 'pointer'}`;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('#clubHome [data-route=solo]').click();
    await checkRail(page, name);
    const fold = page.locator('#foldHeader');
    await fold.click();
    await page.waitForFunction(() => document.body.matches('.barFolded') &&
      document.querySelector('#flightHeader').getBoundingClientRect().bottom < 2);
    await checkRail(page, name + '-folded');
    await fold.click();
    if (width === 550 && !touch) {
      const hints = page.locator('#controlHints');
      await page.locator('#dismissHints').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'controlHints');
      const focusStyle = await hints.evaluate(element => {
        const style = getComputedStyle(element);
        return { outline: style.outlineStyle, underline: style.boxShadow };
      });
      assert.equal(focusStyle.outline, 'none');
      assert.notEqual(focusStyle.underline, 'none');
      const scroll = () => hints.evaluate(element => element.scrollLeft);
      await page.keyboard.press('Home');
      assert.equal(await scroll(), 0);
      await page.keyboard.press('ArrowRight');
      assert.ok(await scroll() > 0);
      await page.evaluate(async () => {
        const { assignBinding, inputBindings, saveBindings } = await import('/src/ui/input-bindings.js');
        const draft = inputBindings();
        assignBinding(draft, 'keyboard', 'KeyD', 'ArrowRight');
        saveBindings(draft);
      });
      await page.keyboard.down('ArrowRight');
      try {
        assert.equal(await page.evaluate(async () => (await import('/src/simulation/flight-context.js')).keys.has('KeyD')), false);
      } finally {
        await page.keyboard.up('ArrowRight');
      }
      await page.keyboard.press('End');
      assert.equal(await scroll(), await hints.evaluate(element => element.scrollWidth - element.clientWidth));
      await page.keyboard.down('w');
      try {
        assert.equal(await page.evaluate(async () => (await import('/src/simulation/flight-context.js')).keys.has('KeyW')), true);
      } finally {
        await page.keyboard.up('w');
      }
      assert.equal(await hints.evaluate(element => getComputedStyle(element, '::-webkit-scrollbar').height), '4px');
      await page.screenshot({ path: resolve(output, name + '-hints.png') });
    }
    if (width === 550 && touch) {
      await page.locator('#wide').tap();
      await page.locator('body.simLandscape').waitFor({ state: 'attached' });
      await checkRail(page, name + '-rotated', true);
      await page.evaluate(() => document.body.style.setProperty('--stage-safe-right', '38px'));
      await checkRail(page, name + '-rotated-safe', true);
      for (const mode of ['chute', 'crashed']) {
        await page.evaluate(async mode => {
          const { flightState } = await import('/src/state/session.js');
          const { refresh } = await import('/src/ui/instruments.js');
          flightState.mode = mode;
          refresh();
        }, mode);
        await checkRail(page, name + '-rotated-' + mode, true);
      }
    }
    assert.deepEqual(errors, []);
    await page.close();
  }
  const offline = await browser.newPage({ offline:true, viewport:{width:550,height:1094}, deviceScaleFactor:1, reducedMotion:'reduce' });
  await offline.goto(pathToFileURL(resolve('dist/dudu-flight-v14.html')).href);
  await offline.locator('#clubHome [data-route=solo]').click();
  await checkRail(offline, 'final-550');
  await offline.locator('#dismissHints').focus();
  await offline.keyboard.press('Tab');
  assert.equal(await offline.locator(':focus').getAttribute('id'), 'controlHints');
  await offline.keyboard.press('End');
  assert.ok(await offline.locator('#controlHints').evaluate(element => element.scrollLeft > 0));
  await offline.locator('.flightHint').screenshot({path:resolve(output, 'final-hints.png')});
  await offline.close();
  console.log('PASS HUD alignment, tool clearance, keyboard hint scrolling, simulated rotation and offline artifact');
} finally {
  await writeFile(resolve(output, 'geometry.json'), JSON.stringify(results, null, 2));
  await browser.close();
  await server.close();
}
