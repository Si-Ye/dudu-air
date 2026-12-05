import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const baseline = process.argv.includes('--baseline');
const output = resolve('test-results/v14/flight-polish/autopilot');
await mkdir(output, { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0, watch: null, hmr: false } });
await server.listen();
const browser = await launchBrowser();
const results = {};
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    let queue = [], time = performance.now();
    window.requestAnimationFrame = callback => queue.push(callback);
    window.advance = count => {
      for (let frame = 0; frame < count; frame++) {
        const callbacks = queue;
        queue = [];
        time += 1000 / 60;
        callbacks.forEach(callback => callback(time));
      }
    };
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator('#clubHome [data-route=solo]').click();
  for (const name of ['level', 'waypoint', 'seam', 'ridge', 'vessel', 'reentry']) {
    const trace = await page.evaluate(async name => {
      const [{ rig }, { flightState, navigationState }, { updateFlight, engageAutopilot }, { groundAt, contact },
        { fleet, placeMap }, { keys }, { actionKey }, { CRUISE }, { mapWidth, regions, worldDelta }, { autopilotElevation }] =
        await Promise.all(['/src/models/aircraft.js', '/src/state/session.js', '/src/simulation/flight.js',
          '/src/world/collision.js', '/src/world/harbors.js', '/src/simulation/flight-context.js', '/src/ui/controls.js',
          '/src/club/shared/flight.js', '/src/world/regions.js', '/src/simulation/autopilot-world.js'].map(path => import(path)));
      const dt = 1 / 60;
      const harbor = fleet.find(boat => boat.x === -621);
      const inputs = {
        level: { p: [0, 135, 350], heading: 0, seconds: 12 },
        waypoint: { p: [0, 75, 75], heading: -.95, destination: regions[0], seconds: 12 },
        seam: { p: [mapWidth / 2 - 25, 27, regions[4].z + 4], heading: 0, destination: regions[4], seconds: 31 },
        ridge: { p: [648, 37, -104], heading: Math.PI / 2, seconds: 18 },
        vessel: { p: [harbor.x - 38, 8, harbor.z], heading: 0, seconds: 8 },
        reentry: { p: [0, 135, 350], heading: 0, seconds: 9 },
      }[name];
      Object.assign(flightState, { mode: 'manual', playing: true, clock: 0, mult: 1, airspeed: CRUISE, rollRate: 0, pitchRate: 0 });
      rig.position.set(...inputs.p);
      rig.rotation.set(0, inputs.heading, 0, 'YZX');
      keys.clear();
      navigationState.destination = inputs.destination ?? null;
      placeMap(rig.position, 0);
      engageAutopilot();
      const rows = [];
      const old = rig.position.clone(), previous = rig.quaternion.clone();
      const angle = value => Math.atan2(Math.sin(value), Math.cos(value));
      let collision = null, arrival = null, seam = false, takeover = false;
      for (let frame = 0; frame < inputs.seconds * 60; frame++) {
        if (name === 'reentry' && frame === 120) { actionKey('KeyA'); takeover = flightState.mode === 'manual'; }
        if (name === 'reentry' && frame === 156) { keys.delete('KeyA'); engageAutopilot(); }
        old.copy(rig.position);
        previous.copy(rig.quaternion);
        flightState.clock += dt;
        updateFlight(dt);
        placeMap(rig.position, flightState.clock);
        const { x, y, z } = rig.position;
        const hit = contact(old, previous);
        if (hit) { collision = hit.label ?? (hit.water ? 'water' : 'terrain'); break; }
        if (arrival === null && navigationState.arrived) arrival = frame;
        seam ||= Math.abs(worldDelta(x, mapWidth) - worldDelta(old.x, mapWidth)) > mapWidth / 2;
        rows.push({ frame, x, y, z, heading: rig.rotation.y, pitch: rig.rotation.z, bank: rig.rotation.x,
          direction: angle(Math.atan2(old.z - z, x - old.x)), verticalRate: (y - old.y) / dt,
          clearance: y - groundAt(x, z), hazardClearance: y - autopilotElevation(x, z, 0), mode: flightState.mode });
      }
      return { rows, collision, arrival, seam, takeover };
    }, name);
    results[name] = trace;
  }
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(Object.fromEntries(Object.entries(results).map(([name, trace]) => {
    const auto = trace.rows.filter(row => row.mode === 'autopilot');
    const maxima = ['heading', 'pitch', 'bank', 'direction', 'verticalRate'].map(key => {
      const delta = (a, b) => key === 'verticalRate' ? a - b : Math.atan2(Math.sin(a - b), Math.cos(a - b));
      const rates = trace.rows.slice(1).map((row, i) => delta(row[key], trace.rows[i][key]) * 60);
      const acceleration = Math.max(...rates.slice(1).map((rate, i) =>
        trace.rows[i + 2].mode === 'autopilot' && (trace.rows[i + 1].mode === 'autopilot' || name === 'reentry')
          ? Math.abs(rate - rates[i]) * 60 : 0));
      return [key, acceleration];
    });
    trace.summary = { frames: trace.rows.length, collision: trace.collision, arrival: trace.arrival, seam: trace.seam, takeover: trace.takeover,
      minimumClearance: Math.min(...auto.map(row => row.clearance)), hazardClearance: Math.min(...auto.map(row => row.hazardClearance)),
      obstacleClearance: Math.min(...auto.filter(row => row.clearance - row.hazardClearance > 1).map(row => row.hazardClearance)),
      peakAltitude: Math.max(...auto.map(row => row.y)), acceleration: Object.fromEntries(maxima) };
    return [name, trace.summary];
  })), null, 2));
  if (!baseline) {
    for (const [name, trace] of Object.entries(results)) {
      assert.equal(trace.collision, null, name);
      assert.ok(trace.summary.acceleration.bank < 3.3, name);
      assert.ok(trace.summary.acceleration.pitch < 3.3, name);
    }
    assert.ok(results.ridge.summary.minimumClearance > 10);
    assert.ok(Number.isFinite(results.vessel.summary.obstacleClearance) && results.vessel.summary.obstacleClearance > 10);
    assert.ok(results.waypoint.arrival !== null && results.waypoint.arrival <= 600);
    assert.ok(results.seam.arrival !== null && results.seam.arrival <= 1700 && results.seam.seam);
    assert.ok(results.reentry.takeover && results.reentry.rows.at(-1).mode === 'autopilot');
    await page.close();

    // Use Chrome's real animation clock for the normal player path.
    const live = await browser.newPage({ viewport: { width: 1200, height: 720 }, deviceScaleFactor: 1 });
    live.on('pageerror', error => errors.push(error.message));
    await live.goto(server.resolvedUrls.local[0]);
    await live.locator('#clubHome [data-route=solo]').click();
    await live.locator('#modeBtn').click();
    await live.locator('#modeBtn[data-mode=autopilot]').waitFor();
    await live.screenshot({ path: resolve(output, 'live-autopilot.png') });
    await live.keyboard.down('a');
    await live.locator('#modeBtn[data-mode=manual]').waitFor();
    await live.evaluate(() => new Promise(done => {
      let frames = 8;
      const next = () => --frames ? requestAnimationFrame(next) : done();
      requestAnimationFrame(next);
    }));
    await live.keyboard.up('a');
    await live.locator('#modeBtn').click();
    const renderedFrames = await live.evaluate(async () => {
      const { rig } = await import('/src/models/aircraft.js');
      const { renderer } = await import('/src/core/renderer.js');
      const { flightState } = await import('/src/state/session.js');
      const samples = [];
      await new Promise((done, reject) => {
        const next = timestamp => {
          samples.push({ timestamp, clock: flightState.clock, mode: flightState.mode, position: rig.position.toArray(),
            attitude: [rig.rotation.y, rig.rotation.z, rig.rotation.x], draws: renderer.info.render.calls,
            triangles: renderer.info.render.triangles });
          if (samples.length >= 90 && flightState.clock - samples[0].clock >= 1.5) done();
          else if (timestamp - samples[0].timestamp > 15_000) reject(new Error('The live simulation did not reach the sampling interval.'));
          else requestAnimationFrame(next);
        };
        requestAnimationFrame(next);
      });
      return samples;
    });
    await writeFile(resolve(output, 'rendered.json'), JSON.stringify(renderedFrames));
    assert.ok(renderedFrames.every(sample => sample.mode === 'autopilot' && sample.draws > 0));
    // The display can refresh faster than the fixed 60 Hz simulation.
    const first = renderedFrames[0], last = renderedFrames.at(-1);
    assert.ok(last.clock - first.clock >= 1.5 && new Set(renderedFrames.map(sample => sample.position.join(','))).size >= 30,
      JSON.stringify({ first, last }));
    assert.deepEqual(errors, []);
    await live.screenshot({ path: resolve(output, 'live-reengaged.png') });
  }
} finally {
  if (Object.keys(results).length) await writeFile(resolve(output, baseline ? 'before.json' : 'after.json'), JSON.stringify(results));
  await browser.close();
  await server.close();
}
