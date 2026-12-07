import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const port = Number(process.env.DUDU_TEST_PORT) || 8818;
const server = await createServer({ server: { host: '127.0.0.1', port, hmr: false, watch: null } });
await server.listen();
let browser;

try {
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 913, height: 713 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', entry => { if (entry.type() === 'error') errors.push(entry.text()); });
  await page.addInitScript(() => {
    window.requestAnimationFrame = () => 0;
    localStorage.setItem('dudu-quality', '2');
    localStorage.setItem('dudu-air-pilot', JSON.stringify({ schemaVersion: 1, lighting: 'ultra', onboarded: true }));
  });
  await page.goto(server.resolvedUrls.local[0] + '#flight-check');
  await page.waitForFunction(() => performance.getEntriesByName('dudu-flight-ready').length, null, { polling: 50 });

  const result = await page.evaluate(async () => {
    const [{ renderer, camera, scene }, { rig }, { sea, sky }, { scenery }, { paintAtmosphere }, { renderFlight },
      { flightState, viewState }, { applyGraphicsSettings, getGraphicsSettings }, { trackCamera },
      { createClubAircraft }, { DataUtils }, { emitFlares, updateFlares }] = await Promise.all([
      import('/src/core/renderer.js'), import('/src/models/aircraft.js'), import('/src/world/terrain.js'),
      import('/src/world/scenery.js'), import('/src/world/atmosphere.js'), import('/src/world/flight-lighting.js'),
      import('/src/state/session.js'), import('/src/ui/quality.js'), import('/src/ui/camera.js'),
      import('/src/club/client/visuals.js'), import('/node_modules/.vite/deps/three.js'), import('/src/club/flares.js'),
    ]);

    // Two team aircraft in view during a banked cockpit turn over open water.
    const aircraft = [
      ['red', 'classic', [112.13, 10, 183.61]],
      ['blue', 'seabreeze', [126.04, 12, 190.57]],
    ].map(([team, livery, position], index) => {
      const model = createClubAircraft();
      model.setTeamMark(team);
      model.setLivery(livery);
      model.rig.position.set(...position);
      model.rig.rotation.set(index ? -.35 : .8, .65 + index * Math.PI * .86, -.18 + index * .17, 'YZX');
      scene.add(model.rig);
      return model.rig;
    });
    applyGraphicsSettings({ ...getGraphicsSettings(), water: 'detailed', reflections: 'on' });
    renderer.setPixelRatio(1);
    renderer.setSize(913, 713, false);
    Object.assign(flightState, { mode: 'manual', playing: true, clock: 21 });
    Object.assign(viewState, { camMode: 4, first: true, width: 913, height: 713, orbit: 0, elevation: 0 });
    rig.position.set(80, 15, 235);
    rig.rotation.set(.75, .7, -.22, 'YZX');
    camera.aspect = 913 / 713;
    camera.updateProjectionMatrix();
    trackCamera(1 / 60);
    scenery(rig.position, 0);
    paintAtmosphere(rig.position, 21.63);
    sky.position.copy(camera.position);

    const target = sea.getRenderTarget();
    function capture() {
      renderFlight(camera.clone(), rig.position);
      const pixels = new Uint16Array(target.width * target.height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, target.width, target.height, pixels);
      return pixels;
    }

    const withAircraft = capture();
    const mirrorReady = sea.material.uniforms.mirrorReady.value;
    for (const plane of aircraft) plane.visible = false;
    const withoutAircraft = capture();
    const random = Math.random;
    Math.random = () => .5;
    try {
      for (const plane of aircraft) {
        plane.visible = true;
        emitFlares(plane, 1);
      }
      for (let step = 0; step < 5; step++) updateFlares(.21);
    } finally {
      Math.random = random;
    }
    const withFlares = capture();
    let changed = 0, invalid = 0, minimum = 0;
    for (let index = 0; index < withAircraft.length; index++) {
      const value = DataUtils.fromHalfFloat(withAircraft[index]);
      if (withAircraft[index] !== withoutAircraft[index]) changed++;
      if (!Number.isFinite(value) || value < 0) invalid++;
      minimum = Math.min(minimum, value);
    }
    let flareColorChanges = 0, flareCoverageChanges = 0;
    for (let pixel = 0; pixel < withFlares.length; pixel += 4) {
      if (withFlares[pixel] !== withAircraft[pixel]) flareColorChanges++;
      if (withFlares[pixel + 3] !== withAircraft[pixel + 3]) flareCoverageChanges++;
    }
    const gl = renderer.getContext();
    return { mirrorReady, changed, invalid, minimum, flareColorChanges, flareCoverageChanges,
      glError: gl.getError(), mainAntialias: gl.getContextAttributes().antialias };
  });

  const details = JSON.stringify(result);
  assert.deepEqual(errors, []);
  assert.equal(result.glError, 0, details);
  assert.equal(result.mirrorReady, 1, details);
  assert.ok(result.changed > 100, details);
  assert.equal(result.invalid, 0, details);
  assert.ok(result.flareColorChanges > 100, details);
  assert.equal(result.flareCoverageChanges, 0, details);
  console.log('PASS banked team cockpit water reflection', details);
} finally {
  await browser?.close();
  await server.close();
}
