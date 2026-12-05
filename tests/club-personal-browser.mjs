import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const results = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/wardrobe');
await mkdir(results, { recursive: true });
const cacheDir = await mkdtemp(resolve(results, 'vite-'));
const renderOnly = process.argv.includes('--render-only');
const fixture = `<script type="module">
      import '/src/styles/index.css';
      import { renderer, canvas } from '/src/core/renderer.js';
      import { bindGallery, renderStudio } from '/src/ui/gallery.js';
      import { mountFirstRunNaming } from '/src/club/personal/naming.js';
      import { viewState } from '/src/state/session.js';
      bindGallery();
      void mountFirstRunNaming();
      requestAnimationFrame(function frame() {
        requestAnimationFrame(frame);
        if (viewState.width !== canvas.clientWidth || viewState.height !== canvas.clientHeight) {
          viewState.width = canvas.clientWidth;
          viewState.height = canvas.clientHeight;
          renderer.setSize(viewState.width, viewState.height, false);
        }
        renderStudio();
      });
      </script>`;
const server = await createServer({
  cacheDir, server: { host: '127.0.0.1', port: 0, hmr: false },
  plugins: renderOnly ? [{
    name: 'wardrobe-render-fixture',
    transformIndexHtml: { order: 'pre', handler: html => html.replace('<script type="module" src="/src/main.js"></script>', fixture) },
  }] : [],
});
await server.listen();
const browser = await launchBrowser();
const errors = [];

function instrument() {
  const queue = [];
  let seconds = 0, shouldDraw = false;
  window.personalScenes = [];
  window.requestAnimationFrame = fn => queue.push(fn);
  window.drawPersonalFrame = (draw = true, count = 1) => {
    for (let i = 0; i < count; i++) {
      shouldDraw = draw && i === count - 1;
      seconds += 1000 / 60;
      for (const callback of queue.splice(0)) callback(seconds);
    }
  };
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isScene) window.personalScenes.push(detail);
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (scene, camera) => {
      if (!shouldDraw) return;
      const closeup = window.personalCloseup;
      const model = closeup && scene.getObjectByName(closeup.name);
      if (model) {
        const closeCamera = camera.clone();
        closeCamera.position.copy(model.localToWorld(camera.position.clone().fromArray(closeup.offset)));
        closeCamera.lookAt(model.localToWorld(camera.position.clone().fromArray(closeup.focus)));
        camera = closeCamera;
      }
      render(scene, camera);
    };
  });
}

function watch(page) {
  page.on('pageerror', error => errors.push(error.stack ?? error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
}

try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  watch(page);
  await page.addInitScript(instrument);
  const url = server.resolvedUrls.local[0];
  await page.goto(url);
  if (!renderOnly) {
    await page.locator('#clubHome [data-route=closet]').waitFor();
    assert.equal(await page.locator('#pilotNameDialog[open]').count(), 0);
    await page.evaluate(async () => { void (await import('/src/club/personal/naming.js')).mountFirstRunNaming(); });
  }
  await page.locator('#pilotNameDialog[open]').waitFor();
  await page.locator('#pilotNameSkip').click();
  await page.reload();
  await page.locator('#modelBar[data-wardrobe]').waitFor({ state: 'attached' });
  const skip = await page.evaluate(async () => {
    const { mountFirstRunNaming } = await import('/src/club/personal/naming.js');
    await mountFirstRunNaming();
    return !document.querySelector('#pilotNameDialog[open]');
  });
  assert.ok(skip, 'skipped onboarding stays dismissed after browsing again');

  if (renderOnly) await page.evaluate(async () => { (await import('/src/ui/gallery.js')).modelView(true); });
  else {
    if (!await page.locator('#clubHome').isVisible()) await page.locator('#clubEntry').click();
    await page.locator('#clubHome [data-route=closet]').click();
  }
  await page.locator('#renamePilot').click();
  await page.locator('#pilotName').fill('<pilot>');
  await page.locator('#pilotNameConfirm').click();
  assert.equal(await page.locator('#pilotName').getAttribute('aria-invalid'), 'true');
  await page.locator('#pilotNameRandom').click();
  const randomName = await page.locator('#pilotName').inputValue();
  assert.ok(randomName);
  await page.locator('#pilotNameConfirm').click();
  assert.equal(await page.locator('#closetName').textContent(), randomName);
  await page.locator('#renamePilot').click();
  await page.locator('#pilotName').fill('海风机长');
  await page.locator('#pilotNameConfirm').click();
  assert.equal(await page.locator('#closetName').textContent(), '海风机长');

  await page.evaluate(() => drawPersonalFrame());
  await page.screenshot({ path: resolve(results, 'classic-0.png') });
  for (const theme of ['aviation', 'island', 'snow', 'workshop', 'home', 'stunt']) {
    await page.locator('#closetCards [data-item=' + theme + ']').click();
    for (let pose = 0; pose < 3; pose++) {
      await page.locator('#poseSelect').selectOption(String(pose));
      await page.evaluate(() => drawPersonalFrame());
      await page.screenshot({ path: resolve(results, `${theme}-${pose}.png`) });
    }
  }
  const options = await page.evaluate(async () => {
    const { WARDROBE } = await import('/src/club/personal/catalog.js');
    return Object.fromEntries(Object.entries(WARDROBE).map(([slot, items]) => [slot, items.map(({ id }) => id)]));
  });
  for (const [slot, ids] of Object.entries(options)) {
    await page.locator('#closetCategories [data-category=' + slot + ']').click();
    for (const id of ids) {
      await page.locator('#closetCards [data-item=' + id + ']').click();
      await page.evaluate(() => drawPersonalFrame());
    }
  }
  await page.locator('[data-category=theme]').click();
  await page.locator('#closetCards [data-item=home]').click();
  await page.locator('#closetCards [data-item=stunt]').click();
  await page.locator('[data-category=hat]').click();
  await page.locator('#closetCards [data-item=sunhat]').click();
  await page.locator('#closetPlaneMode').click();
  for (const id of ['classic', 'seabreeze', 'sunrise', 'mint', 'night', 'display']) {
    await page.locator('#liverySelect').selectOption(id);
    await page.evaluate(() => drawPersonalFrame());
    await page.screenshot({ path: resolve(results, `airframe-${id}.png`) });
  }
  await page.locator('#saveWardrobe').click();
  await page.reload();
  await page.locator('#modelBar[data-wardrobe]').waitFor({ state: 'attached' });
  const appearance = await page.evaluate(async () => {
    const { getPilotProfile } = await import('/src/club/personal/profile.js');
    return getPilotProfile();
  });
  assert.equal(appearance.name, '海风机长');
  assert.equal(appearance.appearance.hat, 'sunhat');
  assert.equal(appearance.liveryId, 'display');
  if (!renderOnly) {
    const colors = await page.evaluate(async () => {
      const { jet } = await import('/src/models/aircraft.js');
      const wing = jet.getObjectByName('可分离翼面');
      const vertexColors = wing.geometry.getAttribute('color');
      if (!vertexColors) return wing.material.map(material => material.color.getHex());
      const colors = new Set(), sample = wing.material.color.clone();
      for (let i = 0; i < vertexColors.count; i++) colors.add(sample.fromBufferAttribute(vertexColors, i).getHex());
      return [...colors];
    });
    assert.ok(colors.includes(0x9a4778) && !colors.includes(0xe14d2d), 'the saved paint reaches the optimized aircraft in actual flight');
  }

  const isolation = await page.evaluate(async () => {
    const { createPersonalAircraft } = await import('/src/models/personal-aircraft.js');
    const { THEMES } = await import('/src/club/personal/catalog.js');
    function find(root, predicate) {
      let item;
      root.traverse(node => { if (!item && predicate(node)) item = node; });
      return item;
    }
    const first = createPersonalAircraft(), second = createPersonalAircraft();
    first.setLivery('seabreeze');
    first.setTeamMark('red');
    first.setPilotAppearance(THEMES[1].appearance);
    second.setLivery('mint');
    second.setTeamMark('blue');
    second.setPilotAppearance(THEMES[2].appearance);
    second.animate({ boost: true });
    const engine = find(second.rig, node => node.userData.engineFlame);
    const boosting = engine?.visible === true;
    second.animate({ boost: false });
    const engineToggle = boosting && engine?.visible === false;
    const paint = rig => find(rig, node => node.userData.livery === true && Array.isArray(node.material));
    const skin = rig => find(rig, node => node.userData.clothing === 'body');
    const firstPaint = paint(first.rig), secondPaint = paint(second.rig);
    const firstSkin = skin(first.rig), secondSkin = skin(second.rig);
    const sharedGeometry = firstPaint.geometry === secondPaint.geometry && firstSkin.geometry === secondSkin.geometry;
    const distinctPaint = firstPaint.material[1].color.getHex() !== secondPaint.material[1].color.getHex();
    const distinctSkin = firstSkin.material !== secondSkin.material;
    const teamMark = second.rig.getObjectByName('队伍识别标记');
    first.dispose();
    second.setLivery('night');
    const teamMarkerSurvivedPaint = teamMark === second.rig.getObjectByName('队伍识别标记');
    const secondAssetSurvivedDisposal = Boolean(second.rig.getObjectByName('雪线毛线帽'));
    second.dispose();
    return { sharedGeometry, distinctPaint, distinctSkin, teamMarkerSurvivedPaint, secondAssetSurvivedDisposal, engineToggle };
  });
  for (const [key, good] of Object.entries(isolation)) assert.ok(good, key);

  const motion = [];
  if (!renderOnly) {
    async function captureMotion(name, model, offset, focus) {
      const frame = await page.evaluate(async ({ model, offset, focus }) => {
        const { flightState, rescueState } = await import('/src/state/session.js');
        window.personalCloseup = { name: model, offset, focus };
        drawPersonalFrame();
        const character = personalScenes[0].getObjectByName('肥嘟嘟');
        return { mode: flightState.mode, water: rescueState.landWater,
          sunhatAttached: Boolean(character.getObjectByName('海草遮阳帽')), brimFolded: character.getObjectByName('伞降收折帽檐')?.visible };
      }, { model, offset, focus });
      assert.ok(frame.sunhatAttached, `${name} has the saved customized gear`);
      motion.push({ name, ...frame });
      await page.screenshot({ path: resolve(results, `motion-${name}.png`) });
    }
    await page.evaluate(async () => {
      const { rig } = await import('/src/models/aircraft.js');
      const { takeControl } = await import('/src/simulation/flight.js');
      takeControl();
      rig.position.set(14, 112, 80);
      rig.rotation.set(0, 0, 0);
      drawPersonalFrame(false, 2);
    });
    await captureMotion('yoke', '肥嘟嘟', [2.35, 2.3, 3.65], [0, 0.88, 0.1]);
    await page.keyboard.press('e');
    await page.evaluate(() => drawPersonalFrame(false, 12));
    await captureMotion('freefall', '跳伞飞行员', [2.65, 2.2, 4.4], [0, 0.69, 0]);
    await page.evaluate(() => drawPersonalFrame(false, 55));
    await captureMotion('parachute', '跳伞飞行员', [3.6, 2.5, 5.5], [0, 1.42, 0]);
    await page.evaluate(() => {
      const rescue = personalScenes[0].getObjectByName('跳伞飞行员');
      rescue.position.set(14, 0.85, 80);
      drawPersonalFrame(false, 130);
    });
    await page.keyboard.down('s');
    await page.evaluate(() => drawPersonalFrame(false, 147));
    await captureMotion('swim', '跳伞飞行员', [2.73, 2.07, 4.0], [0, 0.58, 0]);
    await page.keyboard.up('s');
    await page.keyboard.press('r');
    const deck = await page.evaluate(() => {
      const game = personalScenes[0], rig = game.getObjectByName('航展飞机');
      const pier = game.getObjectByName('木栈码头');
      const start = pier.localToWorld(rig.position.clone().set(0, 0.83, 9.3));
      rig.position.set(start.x, 100, start.z);
      drawPersonalFrame(false, 2);
      return start.toArray();
    });
    await page.keyboard.press('e');
    await page.evaluate(([x, y, z]) => {
      const rescue = personalScenes[0].getObjectByName('跳伞飞行员');
      rescue.position.set(x - 0.24, y + 0.33, z);
      drawPersonalFrame(false, 4);
      rescue.position.set(x, y + 0.92, z);
      rescue.rotation.set(0, 0, 0);
      drawPersonalFrame(false, 36);
    }, deck);
    await page.keyboard.down('s');
    await page.evaluate(() => drawPersonalFrame(false, 19));
    await captureMotion('walk', '跳伞飞行员', [3.4, 2.25, 5.3], [0, 0.7, 0]);
    await page.keyboard.up('s');
    assert.deepEqual(motion.map(({ mode, water }) => water ? 'swim' : mode), ['manual', 'jump', 'chute', 'swim', 'landed']);
    assert.deepEqual(motion.map(({ brimFolded }) => brimFolded), [false, true, true, false, false], 'canopy rig clears the sunhat brim in both descent phases');
    await page.evaluate(() => { window.personalCloseup = null; });
  }

  const angles = [['portrait', 390, 844], ['landscape', 844, 390]];
  for (const [name, width, height] of angles) {
    await page.setViewportSize({ width, height });
    await page.evaluate(async () => {
      const gallery = await import('/src/ui/gallery.js');
      gallery.modelView(false);
      gallery.modelView(true);
      drawPersonalFrame();
    });
    const bar = await page.locator('#modelBar').boundingBox();
    assert.ok(bar && bar.x >= 0 && bar.x + bar.width <= width + 1 && bar.y + bar.height <= height + 1, name);
    const stage = await page.locator('#closetStage').boundingBox();
    const cards = await page.locator('#closetCards').boundingBox();
    assert.ok(stage && cards && (name === 'portrait' ? stage.y + stage.height <= cards.y : stage.x + stage.width <= cards.x), name + ' keeps preview and cards separate');
    await page.screenshot({ path: resolve(results, `${name}.png`) });
  }

  await page.locator('#resetPilot').click();
  await page.locator('#resetPilotDialog button[value=cancel]').click();
  assert.equal(await page.locator('#closetName').textContent(), '海风机长');
  await page.locator('#resetPilot').click();
  await page.locator('#resetPilotDialog button[value=reset]').click();
  await page.waitForFunction(() => document.getElementById('closetName').textContent === '肥嘟嘟', null, { polling: 20 });

  const blocked = await page.evaluate(async () => {
    const { setClubActive } = await import('/src/club/client/mode.js');
    const gallery = await import('/src/ui/gallery.js');
    gallery.modelView(false);
    setClubActive(true);
    gallery.modelView(true);
    const hidden = document.getElementById('modelBar').hidden;
    setClubActive(false);
    return hidden;
  });
  assert.ok(blocked, 'online flight disallows wardrobe behavior');
  await page.evaluate(() => localStorage.setItem('dudu-air-pilot', '{invalid'));
  await page.reload();
  if (!renderOnly) await page.evaluate(async () => { void (await import('/src/club/personal/naming.js')).mountFirstRunNaming(); });
  assert.match(await page.locator('#pilotNameError').textContent(), /读取失败/);
  await page.locator('#pilotNameSkip').click();

  await writeFile(resolve(results, 'browser-results.json'), JSON.stringify({ errors, isolation, angles, appearance, motion }, null, 2));
  assert.deepEqual(errors, []);
  console.log(`Verified naming, skip/rename/recovery, every wardrobe item, six themes × three poses, six liveries, reload, reset/cancel, model independence, online guard, two mobile viewports${renderOnly ? '' : ' and five equipped character motion states'}.`);
} catch (error) {
  if (errors.length) console.error(errors.join('\n'));
  throw error;
} finally {
  await browser.close();
  await server.close();
  if (dirname(resolve(cacheDir)) === results) await rm(cacheDir, { recursive: true, force: true });
}
