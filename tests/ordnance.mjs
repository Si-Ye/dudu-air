import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const server = await createServer({ root, server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => {
    let queue = [], time = performance.now();
    window.requestAnimationFrame = fn => queue.push(fn);
    window.framesAt60 = count => {
      for (let i = 0; i < count; i++) {
        time += 1000 / 60;
        const batch = queue;
        queue = [];
        for (const fn of batch) fn(time);
      }
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.evaluate(() => window.framesAt60(2));
  if (await page.locator('#pilotNameDialog[open]').count()) await page.locator('#pilotNameSkip').click();
  await page.locator('#clubHome:modal [data-route="solo"]').tap();
  const result = await page.evaluate(async () => {
    const { scene } = await import('/src/core/renderer.js');
    const { rig, weaponStations } = await import('/src/models/aircraft.js');
    const { fireWeapon, stepOrdnance, clearOrdnance } = await import('/src/simulation/ordnance.js');
    const { flightState } = await import('/src/state/session.js');
    const { forward } = await import('/src/simulation/flight-context.js');
    const { placeMap } = await import('/src/world/harbors.js');
    const { rock, landforms, stoneGeo } = await import('/src/world/terrain.js');
    const { mapWidth } = await import('/src/world/regions.js');
    const { projectileContact } = await import('/src/world/projectile-contact.js');
    placeMap(rock.position.clone(), 0);
    scene.updateMatrixWorld(true);
    const roots = scene.getObjectsByProperty('name', '岸边船屋');
    const kinds = [
      roots,
      landforms.flatMap(island => island.children.filter(o => o.userData.treeSpecies)),
      landforms.flatMap(island => island.children.filter(o => o.geometry === stoneGeo)),
    ];
    const evidence = [];
    flightState.mode = 'manual';
    const down = forward.clone().set(0, -1, 0);
    for (const candidates of kinds) {
      let target;
      for (const object of candidates) {
        const mat = object.matrixWorld.clone();
        const geometry = object.geometry;
        geometry.computeBoundingSphere();
        for (let index = 0; index < (object.count ?? 1); index++) {
          if (object.isInstancedMesh) {
            object.getMatrixAt(index, mat);
            mat.premultiply(object.matrixWorld);
          }
          const aim = geometry.boundingSphere.center.clone().applyMatrix4(mat);
          const high = aim.clone(); high.y += 15;
          // Walk the test ray using the same short sweeps as a fired round.
          let p = high.clone();
          for (let k = 0; k < 28; k++) {
            const end = p.clone().addScaledVector(down, .75);
            const hit = projectileContact(p, end);
            if (hit) {
              if (hit.object === object && (!object.isInstancedMesh || hit.instanceId === index))
                target = { object, high, point: hit.point };
              break;
            }
            p = end;
          }
          if (target) break;
        }
        if (target) break;
      }
      if (!target) throw Error('找不到可见目标');
      clearOrdnance();
      rig.quaternion.setFromUnitVectors(forward, down);
      const muzzle = weaponStations[0].missileMount.getWorldPosition(forward.clone()).sub(rig.position);
      rig.position.copy(target.high).sub(muzzle);
      const previous = target.object.count;
      fireWeapon(true);
      stepOrdnance(1 / 60);
      const missile = scene.getObjectByName('航展导弹');
      const flame = missile.getObjectByName('尾焰');
      const flameBefore = flame.scale.x;
      stepOrdnance(1 / 60);
      const flameAnimated = flameBefore !== flame.scale.x;
      const trail = scene.getObjectByName('弹迹烟火');
      const exhaust = trail.visible && trail.geometry.instanceCount > 0;
      for (let i = 0; i < 30; i++) stepOrdnance(1 / 60);
      const away = target.high.clone();
      away.x += mapWidth;
      placeMap(away, 1);
      placeMap(target.high, 2);
      const again = projectileContact(target.point.clone().addScaledVector(down, -.02),
        target.point.clone().addScaledVector(down, .02));
      evidence.push({ removed: target.object.isInstancedMesh ? target.object.count === previous - 1 : !target.object.parent,
        clearedAfterReturn: !again || again.object !== target.object,
        impact: !missile.visible && trail.geometry.instanceCount > 3, exhaust, flameAnimated });
    }
    clearOrdnance();
    rig.position.set(0, 60, 0); rig.quaternion.identity();
    placeMap(rig.position, 0);
    return evidence;
  });
  assert.equal(result.length, 3);
  for (const r of result) assert.deepEqual(r, { removed: true, clearedAfterReturn: true, impact: true, exhaust: true, flameAnimated: true });
  const rackSequence = await page.evaluate(async () => {
    const { rig, weaponStations } = await import('/src/models/aircraft.js');
    const { fireWeapon, stepOrdnance, clearOrdnance } = await import('/src/simulation/ordnance.js');
    const { projectileContact } = await import('/src/world/projectile-contact.js');
    const { forward } = await import('/src/simulation/flight-context.js');
    clearOrdnance();
    rig.position.set(0, 90, 24);
    rig.quaternion.identity();
    const mounts = () => weaponStations.map(({ missileMount }) => missileMount.visible);
    fireWeapon(true);
    const first = mounts();
    for (let i = 0; i < 40; i++) stepOrdnance(1 / 60);
    fireWeapon(true);
    const second = mounts();
    for (let i = 0; i < 35; i++) stepOrdnance(1 / 60);
    const refill = mounts();
    clearOrdnance();
    const origin = forward.clone().set(-57, 14.5, -60), beyond = forward.clone().set(-15, 14.5, -60);
    const blocked = projectileContact(origin, beyond);
    origin.y = beyond.y = 35;
    const open = projectileContact(origin, beyond);
    return { first, second, refill, reset: mounts(), blockedX: blocked?.point.x, open: Boolean(open) };
  });
  assert.deepEqual(rackSequence.first, [false, true]);
  assert.deepEqual(rackSequence.second, [false, false]);
  assert.deepEqual(rackSequence.refill, [true, false]);
  assert.deepEqual(rackSequence.reset, [true, true]);
  assert.ok(rackSequence.blockedX > -38 && rackSequence.blockedX < -37);
  assert.equal(rackSequence.open, false);
  const live = name => page.evaluate(async name => {
    const { scene } = await import('/src/core/renderer.js');
    return scene.getObjectsByProperty('name', name).filter(o => o.visible).length;
  }, name);
  await page.keyboard.down('j');
  await page.evaluate(() => window.framesAt60(21));
  assert.ok(await live('黄色曳光') >= 3);
  await page.keyboard.up('j');
  await page.keyboard.press('k');
  assert.equal(await live('航展导弹'), 1);
  await page.keyboard.press('Space');
  const pausedMissile = await page.evaluate(async () => {
    const { scene } = await import('/src/core/renderer.js');
    const m = scene.getObjectByName('航展导弹'), p = m.position.clone();
    window.framesAt60(4);
    return m.position.equals(p);
  });
  assert.ok(pausedMissile);
  await page.keyboard.press('Space');
  await page.evaluate(() => window.framesAt60(4));
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  for (const viewport of [{width:844,height:390}, {width:390,height:844}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(async () => {
      const { clearOrdnance } = await import('/src/simulation/ordnance.js');
      clearOrdnance(); window.framesAt60(2);
    });
    const point = async (selector, id, shift = 0) => {
      const box = await page.locator(selector).boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, selector + ' 触控区');
      const p = {x: box.x + box.width * (.5 + shift), y: box.y + box.height / 2, id};
      assert.ok(await page.evaluate(({selector,p}) => Boolean(document.elementFromPoint(p.x,p.y)?.closest(selector)),
        {selector,p}), selector + ' 被遮挡');
      return p;
    };
    const stick = await point('#joystick', 1, .18);
    const gun = await point('#gunFire', 2);
    const missile = await point('#missileFire', 2);
    await touch('touchStart', [stick]);
    await touch('touchStart', [stick, gun]);
    await page.evaluate(() => window.framesAt60(20));
    assert.ok(await live('黄色曳光') >= 3);
    assert.ok(await page.locator('#joystick').evaluate(e => e.classList.contains('engaged')));
    await touch('touchEnd', [gun]);
    await touch('touchStart', [stick, missile]);
    await touch('touchEnd', [missile]);
    assert.equal(await live('航展导弹'), 1);
    await touch('touchEnd', []);
    assert.equal(await page.evaluate(async () => (await import('/src/simulation/flight-context.js')).keys.has('TouchGun')), false);
  }
  assert.deepEqual(errors, []);
  console.log('通过：J/K、暂停冻结、横竖屏双指摇杆与开火、三类场景命中移除、导弹喷焰、独立尾迹和爆炸。');
} finally {
  await browser?.close();
  await server.close();
}
