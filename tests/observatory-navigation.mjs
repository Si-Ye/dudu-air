import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v14/observatory');
await mkdir(output, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const browser = await launchBrowser();
const results = [];
try {
  for (const [width, height] of [[1440, 900], [320, 568], [390, 844], [568, 320], [844, 390]]) {
    const touch = width < 900;
    const page = await browser.newPage({ viewport: { width, height }, isMobile: touch, hasTouch: touch, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      let frames = [], time = 0;
      window.requestAnimationFrame = callback => frames.push(callback);
      window.frameGame = (count = 1) => {
        while (count--) {
          const next = frames;
          frames = [];
          time += 1000 / 60;
          next.forEach(callback => callback(time));
        }
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('#clubHome [data-route=solo]').click();
    await page.evaluate(() => frameGame(3));
    if (!touch) await page.evaluate(async () => {
      const { rig } = await import('/src/models/aircraft.js');
      const { flightState } = await import('/src/state/session.js');
      const { velocity } = await import('/src/simulation/flight-context.js');
      const { mapWidth, regions } = await import('/src/world/regions.js');
      rig.position.set(mapWidth / 2 - 25, 27, regions.at(-1).z + 4);
      rig.rotation.set(0, 0, 0);
      flightState.heading = flightState.pitch = flightState.bank = 0;
      velocity.set(flightState.airspeed, 0, 0);
      frameGame(3);
    });
    await page.locator('#regionShortcut').click();
    await page.getByRole('button', { name: '选择星岬天文港' }).click();
    await page.waitForFunction(() => getComputedStyle(navDialog).opacity === '1', null, { polling: 40 });
    assert.equal(await page.locator('#regionChoices option').count(), 5);
    assert.equal(await page.locator('.chartPin').evaluateAll(pins => pins.every(pin => {
      const { x, y, width, height } = pin.getBoundingClientRect();
      return pin.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    })), true, 'all five map pins are reachable at their marked places');
    const chart = await page.locator('#chartField').boundingBox();
    const scale = await page.locator('#chartScale').boundingBox();
    const card = await page.locator('#navDialog').boundingBox();
    const challenge = await page.locator('#navChallenge').boundingBox();
    assert.ok(Math.abs(chart.width / chart.height - 1.5) < .012);
    assert.ok(Math.abs(scale.width / chart.width - 250 / 1920) < .001);
    assert.ok(challenge.y + challenge.height <= card.y + card.height,
      JSON.stringify({ width, height, card, challenge }));
    await page.screenshot({ path: resolve(output, `chart-${width}x${height}.png`) });
    await page.locator('#setRoute').click();
    await page.locator('#modeBtn').click();
    await page.evaluate(() => frameGame(4));
    assert.equal(await page.locator('#modeBtn').getAttribute('data-mode'), 'autopilot');
    assert.match(await page.locator('#routeText').textContent(), /星岬天文港/);
    if (!touch) {
      const result = await page.evaluate(async () => {
        const { rig } = await import('/src/models/aircraft.js');
        const { renderer } = await import('/src/core/renderer.js');
        const { flightState, navigationState } = await import('/src/state/session.js');
        const { terrainAt } = await import('/src/world/collision.js');
        const { mapWidth, worldDelta } = await import('/src/world/regions.js');
        const render = renderer.render;
        const start = rig.position.toArray();
        let crossed = false, minClearance = Infinity, steps = 0;
        renderer.render = () => {};
        try {
          while (!navigationState.arrived && flightState.mode === 'autopilot' && steps < 3600) {
            frameGame(8);
            steps += 8;
            crossed ||= worldDelta(rig.position.x, mapWidth) < 0;
            minClearance = Math.min(minClearance, rig.position.y - terrainAt(rig.position.x, rig.position.z, true));
          }
        } finally {
          renderer.render = render;
        }
        frameGame(12);
        return { start, crossed, minClearance, steps, arrived: Boolean(navigationState.arrived),
          mode: flightState.mode, route: routeText.textContent, end: rig.position.toArray() };
      });
      assert.equal(result.crossed, true, JSON.stringify(result));
      assert.equal(result.arrived, true, JSON.stringify(result));
      assert.ok(result.minClearance > 5, JSON.stringify(result));
      assert.equal(result.mode, 'autopilot');
      assert.match(result.route, /已抵达/);
      await page.screenshot({ path: resolve(output, 'voyage-arrived.png') });
      results.push(result);
    }
    assert.deepEqual(errors, []);
    results.push({ width, height, chart, scale });
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
  await writeFile(resolve(output, 'navigation.json'), JSON.stringify(results, null, 2));
}
console.log('PASS autopilot crosses the map seam to the observatory, with correct chart proportions and five usable pins at five viewports');
