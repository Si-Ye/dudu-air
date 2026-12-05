import { artifactPath, evidenceDir } from './release-target.mjs';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const output = resolve(root, evidenceDir + '/photo');
const artifact = new URL('../' + artifactPath,import.meta.url).href;
const filters = ['original', 'gold', 'marine', 'dusk', 'film', 'mono', 'teal', 'pastel', 'clear'];
const angles = ['front', 'side', 'rear', 'top'];
const saved = '海边的机翼';

function driver() {
  let pending = [], time = 0, draw = true, world, photoCamera;
  const toBlob = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = function (...args) {
    window.exportReference = this.toDataURL('image/png').split(',')[1];
    return toBlob.apply(this, args);
  };
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.photoSceneDraws = 0;
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isScene && !world) world = detail;
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (scene, camera) => {
      if (scene === world && document.body.classList.contains('photoMode')) {
        photoCamera = camera;
        if (draw) window.photoSceneDraws++;
      }
      if (draw) return render(scene, camera);
    };
  });
  window.requestAnimationFrame = fn => pending.push(fn);
  window.advance = (count = 1) => {
    for (let i = 0; i < count; i++) {
      draw = i === count - 1;
      time += 100;
      const callbacks = pending;
      pending = [];
      callbacks.forEach(fn => fn(time));
    }
  };
  window.findSceneObject = name => world?.getObjectByName(name);
  window.sceneSnapshot = () => {
    const state = [];
    world.traverse(node => state.push([
      node.uuid, node.position.toArray(), node.quaternion.toArray(), node.visible, node.material?.uniforms?.t?.value,
    ]));
    return JSON.stringify(state);
  };
  window.orbit = (character = false) => {
    const plane = findSceneObject('航展飞机'), pilot = findSceneObject('肥嘟嘟');
    const subject = character ? pilot : plane;
    const facing = subject.position.clone().set(character ? 0 : 1, 0, character ? 1 : 0)
      .applyQuaternion(subject.getWorldQuaternion(subject.quaternion.clone()));
    const anchor = character ? findSceneObject('跳伞飞行员') : plane;
    const offset = photoCamera.position.clone().sub(anchor.position);
    const azimuth = Math.atan2(offset.x, offset.z) - Math.atan2(facing.x, facing.z);
    return { angle: Math.atan2(Math.sin(azimuth), Math.cos(azimuth)), offset: offset.toArray(), fov: photoCamera.fov };
  };
}

async function enterPhoto(page) {
  await page.locator('#photoButton').click();
  await page.evaluate(() => { advance(); document.activeElement.blur(); });
}

async function selectAngle(page, angle) {
  const button = page.locator(`button[data-angle="${angle}"]`);
  await button.click();
  assert.equal(await button.getAttribute('aria-pressed'), 'true');
  await page.evaluate(() => advance());
}

// Chromium may encode the same opaque drawing buffer as either RGB or RGBA PNG.
// Normalize the pixel representation without allowing a per-pixel tolerance.
async function decodePixels(page, png) {
  const rgba = await page.evaluate(async encoded => {
    const bytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
    const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d');
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    const pixels = context.getImageData(0, 0, context.canvas.width, context.canvas.height).data;
    return new Uint8Array(pixels.buffer).toBase64();
  }, png.toString('base64'));
  return Buffer.from(rgba, 'base64');
}

async function downloadPhoto(page, name) {
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.locator('#photoShutter').click(),
  ]);
  const path = resolve(output, `${name}.png`);
  await download.saveAs(path);
  const png = await readFile(path);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10], 'download is a PNG');
  const pixels = await decodePixels(page, png);
  const reference = await page.evaluate(() => window.exportReference);
  assert.ok(pixels.equals(await decodePixels(page, Buffer.from(reference, 'base64'))), `${name} exactly matches the WebGL buffer`);
  const redLevels = new Set();
  for (let index = 0; index < pixels.length && redLevels.size <= 20; index += 4) redLevels.add(pixels[index]);
  assert.ok(redLevels.size > 20, `${name} frame has scene detail`);
  return { pixels, width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function meanDelta(first, second) {
  let total = 0;
  for (let i = 0; i < first.length; i += 4) {
    total += Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) + Math.abs(first[i + 2] - second[i + 2]);
  }
  return total * 4 / (3 * first.length);
}

async function openPage(context, errors) {
  await context.setOffline(true);
  await context.addInitScript(driver);
  const page = await context.newPage();
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
  await page.goto(artifact);
  await page.waitForFunction(() => findSceneObject('航展飞机'), null, { polling: 50 });
  if (await page.locator('#clubHome[open]').count()) await page.locator('#clubHome [data-route=solo]').click();
  await page.evaluate(() => advance(8));
  return page;
}

async function visibleControls(page, selector) {
  return page.locator(selector).evaluateAll(nodes => nodes.filter(node => node.getClientRects().length).map(node => {
    const { left, top, right, bottom, width, height } = node.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return { name: node.id || node.textContent, left, top, right, bottom, width, height, reachable: node.contains(hit) };
  }));
}

async function checkTouchLayout(page, width, height, selector) {
  const controls = await visibleControls(page, selector);
  for (const a of controls) {
    assert.ok(a.width >= 43.9 && a.height >= 43.9, `${a.name} touch target smaller than 44 CSS px`);
    assert.ok(a.left >= -0.1 && a.top >= -0.1 && a.right <= width + 0.1 && a.bottom <= height + 0.1, `${a.name} outside viewport`);
    assert.ok(a.reachable, `${a.name} obscured by another element`);
  }
  for (let i = 0; i < controls.length; i++) {
    for (const b of controls.slice(i + 1)) {
      const a = controls[i];
      const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.1 &&
        Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.1;
      assert.ok(!overlap, `${a.name} overlaps ${b.name}`);
    }
  }
  return controls.length;
}

async function checkDesktop(browser, errors) {
  const context = await browser.newContext({ viewport: { width: 960, height: 620 }, acceptDownloads: true });
  try {
    const page = await openPage(context, errors);
    await enterPhoto(page);
    await page.screenshot({ path: resolve(output, 'desktop-photo-ui.png') });
    assert.deepEqual(await page.locator('#photoFilters button').evaluateAll(nodes => nodes.map(node => node.dataset.filter)), filters);
    assert.deepEqual(await page.locator('#photoAngles button[data-angle]').evaluateAll(nodes => nodes.map(node => node.dataset.angle)), angles);
    const initialTiles = await page.locator('#photoFilters button').evaluateAll(nodes => nodes.slice(0, 2).map(node => ({
      pressed: node.getAttribute('aria-pressed'), color: getComputedStyle(node).backgroundColor,
    })));
    assert.deepEqual(initialTiles.map(tile => tile.pressed), ['true', 'false']);
    assert.notEqual(initialTiles[0].color, initialTiles[1].color, 'the current filter is visually highlighted');
    assert.equal(await page.locator('canvas').count(), 1, 'photo preview uses the game canvas');

    const frozen = await page.evaluate(() => sceneSnapshot());
    for (const key of ['w', 'e', 'm', '1', 'Space']) await page.keyboard.press(key);
    await page.evaluate(() => advance(25));
    assert.equal(await page.evaluate(() => sceneSnapshot()), frozen, 'the scene stays frozen even with flight keyboard input');

    const fixedViews = [];
    for (const angle of angles) {
      await selectAngle(page, angle);
      fixedViews.push(await page.evaluate(() => orbit()));
      await downloadPhoto(page, `angle-${angle}`);
    }
    assert.ok(Math.abs(fixedViews[0].angle) < 0.05, 'front uses aircraft heading');
    assert.ok(Math.abs(Math.cos(fixedViews[1].angle)) < 0.05, 'side is perpendicular to the nose');
    assert.ok(Math.abs(fixedViews[2].angle) > 2.9, 'rear opposes the aircraft heading');
    assert.ok(fixedViews[3].offset[1] / Math.hypot(...fixedViews[3].offset) > 0.8, 'top is a steep overhead view');
    assert.equal(new Set(fixedViews.map(view => view.offset.join(','))).size, 4);

    await selectAngle(page, 'side');
    const draws = await page.evaluate(() => photoSceneDraws);
    const grades = [];
    for (const filter of filters) {
      const tile = page.locator(`button[data-filter="${filter}"]`);
      await tile.click();
      assert.equal(await tile.getAttribute('aria-pressed'), 'true');
      const preview = await page.evaluate(() => {
        advance();
        return document.getElementById('view').toDataURL('image/png').split(',')[1];
      });
      const photo = await downloadPhoto(page, `filter-${filter}`);
      const previewPng = Buffer.from(preview, 'base64');
      const previewPixels = await decodePixels(page, previewPng);
      if (!photo.pixels.equals(previewPixels)) await writeFile(resolve(output, `preview-mismatch-${filter}.png`), previewPng);
      assert.ok(photo.pixels.equals(previewPixels), `${filter} preview matches downloaded pixels (mean RGB delta ${meanDelta(photo.pixels, previewPixels)})`);
      if (filter === 'dusk') await page.screenshot({ path: resolve(output, 'desktop-dusk-ui.png') });
      grades.push(photo);
    }
    assert.equal(await page.evaluate(() => photoSceneDraws), draws, 'filters and downloads reuse one frozen scene render');
    const pairDifferences = [];
    for (let i = 0; i < grades.length; i++) {
      for (let j = i + 1; j < grades.length; j++) {
        const delta = meanDelta(grades[i].pixels, grades[j].pixels);
        assert.ok(delta >= 8, `${filters[i]} and ${filters[j]} differ by just ${delta.toFixed(2)} RGB levels`);
        pairDifferences.push({ first: filters[i], second: filters[j], meanRgbDelta: Number(delta.toFixed(2)) });
      }
    }

    await page.mouse.move(330, 260);
    await page.mouse.down();
    await page.mouse.move(446, 300, { steps: 4 });
    await page.mouse.up();
    await page.locator('#photoCloser').click();
    await page.evaluate(() => advance());
    const custom = await page.evaluate(() => orbit());
    assert.notDeepEqual(custom, fixedViews[1]);
    assert.equal(await page.locator('#photoAngles [aria-pressed="true"]').count(), 0);

    await page.locator('#photoAngleLibrary').click();
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'photoAngleName');
    await page.locator('#photoAngleName').fill(saved);
    await page.locator('#photoAngleSave').click();
    await page.screenshot({ path: resolve(output, 'desktop-saved-angle-ui.png') });
    await selectAngle(page, 'front');
    await page.locator('#photoAngleList').selectOption({ label: saved });
    await page.evaluate(() => advance());
    assert.deepEqual(await page.evaluate(() => orbit()), custom, 'saved angle restores exact pose and zoom');
    assert.equal(await page.evaluate(() => sceneSnapshot()), frozen, 'camera changes and exports leave simulation frozen');

    await page.locator('#photoBack').click();
    await page.evaluate(() => advance(8));
    assert.notEqual(await page.evaluate(() => sceneSnapshot()), frozen, 'flight resumes after leaving photo mode');
    await page.locator('#play').click();
    await page.evaluate(() => findSceneObject('航展飞机').rotation.set(0.2, 1.3, 0.04, 'YZX'));
    await enterPhoto(page);
    await selectAngle(page, 'front');
    assert.ok(Math.abs((await page.evaluate(() => orbit())).angle) < 0.05, 'front follows an aircraft that turned since last entry');
    await page.locator('#photoAngleLibrary').click();
    await page.locator('#photoAngleList').selectOption({ label: saved });
    await page.evaluate(() => advance());
    assert.ok(Math.abs((await page.evaluate(() => orbit())).angle - custom.angle) < 1e-9, 'custom angle follows the new heading');
    await page.locator('#photoBack').click();
    assert.equal(await page.locator('#status').textContent(), '已暂停');

    await page.evaluate(() => localStorage.setItem('dudu-photo-angle:损坏数据', '{broken'));
    await page.reload();
    await page.waitForFunction(() => findSceneObject('航展飞机'), null, { polling: 50 });
    if (await page.locator('#clubHome[open]').count()) await page.locator('#clubHome [data-route=solo]').click();
    await page.evaluate(() => advance(8));
    await enterPhoto(page);
    await page.locator('#photoAngleLibrary').click();
    await page.locator('#photoAngleList').selectOption({ label: saved });
    await page.evaluate(() => advance());
    const reloaded = await page.evaluate(() => orbit());
    assert.ok(Math.abs(reloaded.angle - custom.angle) < 1e-9, 'saved angle survives page reload');
    assert.equal(await page.locator('#photoAngleList option').allTextContents().then(list => list.includes('损坏数据')), false);
    await page.locator('#photoBack').click();

    await page.keyboard.press('f');
    await page.evaluate(() => advance());
    assert.equal(await page.evaluate(() => findSceneObject('肥嘟嘟').visible), false);
    await page.keyboard.press('p');
    await page.evaluate(() => advance());
    assert.equal(await page.evaluate(() => findSceneObject('肥嘟嘟').visible), true, 'a cockpit photo shows the pilot externally');
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => findSceneObject('肥嘟嘟').visible), false, 'keyboard exit restores cockpit visibility');
    await page.keyboard.press('f');
    await page.keyboard.press('e');
    await page.evaluate(() => advance(8));
    await enterPhoto(page);
    await selectAngle(page, 'front');
    assert.ok(Math.abs((await page.evaluate(() => orbit(true))).angle) < 0.05, 'front follows the ejected character');
    await downloadPhoto(page, 'character-front');
    await page.locator('#photoBack').click();
    await page.evaluate(() => {
      advance(24);
      const rescue = findSceneObject('跳伞飞行员'), pier = findSceneObject('木栈码头');
      // Touch down on the open end platform, above the deck and clear of its crates.
      rescue.position.copy(pier.localToWorld(rescue.position.clone().set(-1.5, 2.05, 13.1)));
      advance(12);
      rescue.rotation.y = -1.3;
    });
    assert.equal(await page.locator('#status').textContent(), '陆地行走');
    await enterPhoto(page);
    await selectAngle(page, 'front');
    assert.ok(Math.abs((await page.evaluate(() => orbit(true))).angle) < 0.05, 'front follows the landed character');
    await downloadPhoto(page, 'landed-front');

    await page.locator('#photoBack').click();
    await page.evaluate(() => {
      Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('Access blocked', 'SecurityError'); } });
    });
    await enterPhoto(page);
    await page.locator('#photoAngleLibrary').click();
    await page.locator('#photoAngleName').fill('此会话');
    await page.locator('#photoAngleSave').click();
    assert.match(await page.locator('#photoStatus').textContent(), /本次会话/);
    await page.locator('#photoBack').click();
    await enterPhoto(page);
    await page.locator('#photoAngleLibrary').click();
    await page.locator('#photoAngleList').selectOption({ label: '此会话' });
    console.log('PASS desktop: nine PNG grades, four aircraft-relative views, frozen scene and persistent angles');
    return pairDifferences;
  } finally {
    await context.close();
  }
}

async function checkMobile(browser, errors, width, height, rotated) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true,
  });
  const name = `${width}x${height}${rotated ? '-rotated' : ''}`;
  try {
    const page = await openPage(context, errors);
    if (rotated) {
      await page.locator('#wide').click();
      await page.evaluate(() => advance());
    }
    await enterPhoto(page);
    assert.equal(await checkTouchLayout(page, width, height, '#photoUI button'), 18, name);
    assert.equal(await page.evaluate(() => document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.id), 'view');
    await page.screenshot({ path: resolve(output, `${name}-photo-ui.png`) });
    await page.locator('#photoAngleLibrary').tap();
    assert.equal(await checkTouchLayout(page, width, height, '#photoUI :is(button,input,select)'), 21, name);
    await page.screenshot({ path: resolve(output, `${name}-saved-angle-ui.png`) });
    await page.locator('#photoAngleLibrary').tap();

    const before = await page.evaluate(() => orbit());
    const cdp = await context.newCDPSession(page);
    const x = width / 2, y = height / 2;
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await touch('touchStart', { x, y, id: 1 });
    await touch('touchMove', { x: x + 32, y: y + 14, id: 1 });
    await touch('touchEnd');
    await page.evaluate(() => advance());
    const afterDrag = await page.evaluate(() => orbit());
    assert.notDeepEqual(afterDrag, before, `${name} touch drag rotates camera`);
    await touch('touchStart', { x: x - 15, y, id: 1 }, { x: x + 15, y, id: 2 });
    await touch('touchMove', { x: x - 37, y, id: 1 }, { x: x + 37, y, id: 2 });
    await touch('touchEnd');
    await page.evaluate(() => advance());
    const afterPinch = await page.evaluate(() => orbit());
    assert.ok(Math.hypot(...afterPinch.offset) < Math.hypot(...afterDrag.offset) * 0.8, `${name} touch pinch moves closer`);
    if (width === 320 && !rotated) {
      await page.locator('button[data-filter="dusk"]').tap();
      const portraitPhoto = await downloadPhoto(page, 'before-viewport-rotate');
      await page.setViewportSize({ width: height, height: width });
      await page.evaluate(() => advance());
      await checkTouchLayout(page, height, width, '#photoUI button');
      assert.equal(await page.locator('button[data-filter="dusk"]').getAttribute('aria-pressed'), 'true');
      const landscapePhoto = await downloadPhoto(page, 'after-viewport-rotate');
      assert.deepEqual([portraitPhoto.width, portraitPhoto.height], [landscapePhoto.height, landscapePhoto.width]);
    }
    console.log(`PASS ${name}: touch targets, clear viewfinder, drag and pinch zoom`);
    return name;
  } finally {
    await context.close();
  }
}

let browser;
try {
  await mkdir(output, { recursive: true });
  browser = await launchBrowser();
  const errors = [];
  const pairDifferences = await checkDesktop(browser, errors);
  const mobile = [];
  for (const viewport of [[320, 568, false], [568, 320, false], [390, 844, true], [844, 390, true]]) {
    mobile.push(await checkMobile(browser, errors, ...viewport));
  }
  assert.deepEqual(errors, [], 'the browser console stays clear');
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ pairDifferences, mobile }, null, 2));
} finally {
  await browser?.close();
}
