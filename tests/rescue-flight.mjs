import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';
import { MAP_WIDTH } from '../src/club/shared/world.js';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
await server.listen();
const browser = await launchBrowser();
const context = await browser.newContext({ viewport: { width: 1152, height: 800 }, hasTouch: true });
const page = await context.newPage();
const errors = [];
page.on('pageerror', error => errors.push(error.message));
await page.addInitScript(() => {
  let next = [], now = 0;
  window.requestAnimationFrame = callback => next.push(callback);
  window.advance = (frames, draw = false) => {
    window.drawRescueTest = draw;
    for (let i = 0; i < frames; i++) {
      window.drawRescueTest = draw && i === frames - 1;
      const batch = next;
      next = [];
      now += 1000 / 60;
      for (const frame of batch) frame(now);
    }
  };
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (...args) => { if (window.drawRescueTest) return render(...args); };
  });
});

const evidence = new URL('../test-results/v12-rescue/', import.meta.url);
async function snap(name) {
  if (process.env.TEST_SCREENSHOTS !== '1') return;
  await mkdir(evidence, { recursive: true });
  await page.evaluate(() => advance(1, true));
  await page.screenshot({ path: fileURLToPath(new URL(name + '.png', evidence)) });
}

async function start(x, y, z, showJet = false) {
  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(async ({ x, y, z, showJet }) => {
    const [{ rig }, { rescue, canopy }, { eject }, { freeVel }, { flightState, viewState, rescueState },
      { impact }, { placeMap, piers }, { mapWidth }, { breakScenery }, { groundAt }, { takeControl }] =
      await Promise.all([
        import('/src/models/aircraft.js'), import('/src/models/parachutist.js'), import('/src/simulation/rescue.js'),
        import('/src/simulation/flight-context.js'), import('/src/state/session.js'), import('/src/state/impact.js'),
        import('/src/world/harbors.js'), import('/src/world/regions.js'), import('/src/world/projectile-contact.js'),
        import('/src/world/collision.js'), import('/src/simulation/flight.js'),
      ]);
    takeControl();
    rig.position.set(x, y, z);
    rig.rotation.set(0, 0, 0);
    advance(1);
    eject();
    impact.locked = true;
    rig.visible = showJet;
    rescue.position.set(x, y, z);
    viewState.orbit = -.54;
    placeMap(rescue.position, flightState.clock);
    window.r = { rescue, canopy, freeVel, flightState, viewState, rescueState, piers, mapWidth, breakScenery, groundAt };
    window.state = () => ({
      position: rescue.position.toArray(), velocity: freeVel.toArray(), yaw: rescue.rotation.y,
      mode: flightState.mode, water: rescueState.landWater, canopy: canopy.visible, scale: canopy.scale.x,
      forward: rescue.position.clone().set(0, 0, 1).applyQuaternion(rescue.quaternion).toArray(),
      up: rescue.position.clone().set(0, 1, 0).applyQuaternion(rescue.quaternion).toArray(),
    });
  }, { x, y, z, showJet });
}

try {
  await test('自由落体响应键盘，自动开伞并跟随实际移动方向', async () => {
    await start(98, 96, -26, true);
    await page.evaluate(() => r.freeVel.set(0, -5, 0));
    await page.keyboard.down('d');
    const fall = await page.evaluate(() => { advance(42); return state(); });
    assert.equal(fall.mode, 'jump');
    assert.ok(fall.position[0] > 99 && fall.velocity[0] > 2, JSON.stringify(fall));
    assert.ok(fall.velocity[1] < -7 && fall.forward[0] > .42, JSON.stringify(fall));
    await snap('freefall-keyboard');
    await page.keyboard.up('d');
    const deploying = await page.evaluate(() => { advance(40); return state(); });
    assert.equal(deploying.mode, 'chute');
    assert.ok(deploying.canopy && deploying.scale < .9, JSON.stringify(deploying));
    await snap('opening-canopy');
    const glide = await page.evaluate(() => { advance(115); return state(); });
    assert.ok(glide.scale > .99 && glide.velocity[1] > deploying.velocity[1], JSON.stringify(glide));
    await page.keyboard.down('w');
    const turn = await page.evaluate(() => { advance(65); return state(); });
    await page.keyboard.up('w');
    assert.ok(turn.position[2] < glide.position[2] - 2 && turn.forward[2] < -.65, JSON.stringify(turn));
    assert.ok(Math.abs(turn.up[0]) + Math.abs(turn.up[2]) > .06, JSON.stringify(turn));
    await snap('steering-under-canopy');
  });

  await test('触屏摇杆在开伞后改变滑翔方向', async () => {
    await start(70, 90, -30);
    const initial = await page.evaluate(() => { advance(125); return state(); });
    assert.equal(initial.mode, 'chute');
    const { x, y, width, height } = await page.locator('#joystick').boundingBox();
    const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
    const session = await context.newCDPSession(page);
    const center = { x: x + width / 2, y: y + height / 2 };
    await send('touchStart', [center]);
    await send('touchMove', [{ x: center.x - width * .33, y: center.y }]);
    const turned = await page.evaluate(() => { advance(86); return state(); });
    assert.ok(turned.position[0] < initial.position[0] - 1.8 && turned.forward[0] < -.75, JSON.stringify(turned));
    await snap('touch-glide');
    await send('touchEnd', []);
    await session.detach();
  });

  await test('海风港仓库阻挡身体并允许斜向滑墙', async () => {
    await start(-25.65, 4.1, -49.2);
    const contact = await page.evaluate(() => {
      r.flightState.mode = 'landed';
      r.rescueState.landWater = false;
      r.rescue.position.y = r.groundAt(r.rescue.position.x, r.rescue.position.z) + .97;
      return state().position;
    });
    await page.keyboard.down('a');
    await page.keyboard.down('s');
    const slide = await page.evaluate(() => { advance(70); return state(); });
    await page.keyboard.up('a');
    await page.keyboard.up('s');
    assert.ok(slide.position[0] > -26.14 && slide.position[0] < -25.85, JSON.stringify(slide));
    assert.ok(slide.position[2] > contact[2] + 1.55, JSON.stringify(slide));
    assert.equal(slide.mode, 'landed');
    await page.evaluate(() => {
      r.viewState.orbit = .36;
      r.viewState.elevation = .50;
      r.viewState.first = true;
    });
    await snap('warehouse-wall-slide');
  });

  await test('垂直高速扫掠从重复地图上方降落到真实屋顶', async () => {
    await start(MAP_WIDTH - 31.1, 27, -48.32);
    const roof = await page.evaluate(() => {
      r.rescueState.jumpTime = .1;
      r.freeVel.set(0, -520, 0);
      advance(4);
      return state();
    });
    assert.equal(roof.mode, 'landed', JSON.stringify(roof));
    assert.ok(roof.position[1] > 7 && roof.position[1] < 9, JSON.stringify(roof));
    assert.ok(!roof.canopy && !roof.water);
    await page.evaluate(() => {
      r.viewState.orbit = -.15;
      r.viewState.elevation = .56;
      r.viewState.first = true;
    });
    await snap('roof-landing-repeated-tile');
    const settled = await page.evaluate(() => { advance(45); return state(); });
    assert.ok(Math.abs(settled.position[1] - roof.position[1]) < .25, JSON.stringify(settled));
    await page.evaluate(() => { r.viewState.orbit = -.54; });
    await page.keyboard.down('d');
    const leaving = await page.evaluate(() => {
      for (let i = 0; i < 190 && r.flightState.mode === 'landed'; i++) advance(1);
      return state();
    });
    await page.keyboard.up('d');
    assert.equal(leaving.mode, 'jump', JSON.stringify(leaving));
    const lower = await page.evaluate(() => { advance(85); return state(); });
    assert.equal(lower.mode, 'landed', JSON.stringify(lower));
    assert.ok(!lower.canopy && lower.position[1] < roof.position[1] - 2, JSON.stringify(lower));
  });

  await test('高速侧向扫掠能撞到擦过的树干，击毁实例后能通过', async () => {
    await start(97, 94, -25);
    const trials = await page.evaluate(async () => {
      const [{ landforms }, { terrainAt }] = await Promise.all([
        import('/src/world/terrain.js'), import('/src/world/collision.js'),
      ]);
      const island = landforms[0], position = r.rescue.position;
      const batches = island.children.filter(object => object.userData.treeSpecies);
      for (const mesh of batches) {
        const matrix = mesh.matrixWorld.clone();
        for (let instanceId = 0; instanceId < mesh.count; instanceId++) {
          mesh.getMatrixAt(instanceId, matrix);
          const center = mesh.localToWorld(position.clone().setFromMatrixPosition(matrix));
          const x = center.x - 3, y = center.y + 1.4, z = center.z + .47;
          if ([0, 1, 2, 3, 4, 5, 6].some(i => terrainAt(x + i, z) > y - 1.04)) continue;
          const trial = () => {
            position.set(x, y, z);
            r.flightState.mode = 'jump';
            r.rescueState.jumpTime = 0;
            r.freeVel.set(365, 0, 0);
            advance(1);
            return state();
          };
          const intact = trial();
          if (intact.position[0] > center.x + .4) continue;
          r.breakScenery({ object: mesh, instanceId });
          return { center: center.toArray(), intact, cut: trial() };
        }
      }
      return null;
    });
    assert.ok(trials, '选中一棵可以沿斜擦边缘高速接近的树');
    assert.ok(trials.intact.position[0] < trials.center[0] + .4 && trials.cut.position[0] > trials.center[0] + 1.9,
      JSON.stringify(trials));
  });

  await test('岸边船屋拆除前阻挡，拆除后从同一路径通过', async () => {
    await start(0, 56, 0);
    const result = await page.evaluate(() => {
      const object = r.piers[1].d.getObjectByName('岸边船屋');
      const top = r.rescue.position.clone();
      object.updateWorldMatrix(true, false);
      object.geometry.computeBoundingBox();
      object.geometry.boundingBox.getCenter(top).applyMatrix4(object.matrixWorld);
      top.y += 9;
      const fall = () => {
        r.rescue.position.copy(top);
        r.rescueState.jumpTime = 0;
        r.flightState.mode = 'jump';
        r.freeVel.set(0, -24, 0);
        for (let i = 0; i < 45; i++) {
          advance(1);
          if (r.flightState.mode === 'landed') break;
        }
        return state();
      };
      const intact = fall();
      r.breakScenery({ object });
      return { intact, removed: fall() };
    });
    assert.equal(result.intact.mode, 'landed', JSON.stringify(result));
    assert.ok(result.intact.position[1] > result.removed.position[1] + 1, JSON.stringify(result));
  });

  await test('散布岩石支撑着陆，移除后落在下面的地形上', async () => {
    await start(97, 94, -25);
    const result = await page.evaluate(async () => {
      const [{ landforms, stoneGeo }, { terrainAt }] = await Promise.all([
        import('/src/world/terrain.js'), import('/src/world/collision.js'),
      ]);
      const rock = landforms[0].children.find(object => object.geometry === stoneGeo);
      const matrix = rock.matrixWorld.clone(), position = r.rescue.position;
      for (let instanceId = 0; instanceId < rock.count; instanceId++) {
        rock.getMatrixAt(instanceId, matrix);
        const center = rock.localToWorld(position.clone().setFromMatrixPosition(matrix));
        const base = terrainAt(center.x, center.z);
        const fall = () => {
          position.set(center.x, center.y + 3.2, center.z);
          r.rescueState.jumpTime = 0;
          r.flightState.mode = 'jump';
          r.freeVel.set(0, -32, 0);
          for (let i = 0; i < 12 && r.flightState.mode === 'jump'; i++) advance(1);
          return state();
        };
        const intact = fall();
        if (intact.mode !== 'landed' || intact.position[1] < base + 1.26) continue;
        r.breakScenery({ object: rock, instanceId });
        const removed = fall();
        return { intact, removed, ground: terrainAt(removed.position[0], removed.position[2]) };
      }
      return null;
    });
    assert.ok(result, '选中一块高于地面的散布岩石');
    assert.equal(result.removed.mode, 'landed');
    assert.ok(result.intact.position[1] - result.removed.position[1] > .25 &&
      Math.abs(result.removed.position[1] - result.ground - .88) < .18, JSON.stringify(result));
  });

  await test('水面着陆后能用同一套输入游上岸', async () => {
    await start(97, 4, 12);
    const water = await page.evaluate(() => {
      let shore = 16;
      while (r.groundAt(97, shore) <= .001 && shore > -25) shore -= .15;
      r.rescue.position.set(97, 2.3, shore + .9);
      r.freeVel.set(0, -8, 0);
      advance(22);
      return state();
    });
    assert.equal(water.mode, 'landed', JSON.stringify(water));
    assert.ok(water.water);
    await page.keyboard.down('w');
    const land = await page.evaluate(() => { advance(100); return state(); });
    await page.keyboard.up('w');
    assert.equal(land.mode, 'landed', JSON.stringify(land));
    assert.ok(!land.water && land.position[2] < water.position[2] - 1.0, JSON.stringify(land));
  });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
  await server.close();
}
