import { artifactPath } from './release-target.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';
import { controlsAndEffects } from './scenarios/controls-and-effects.mjs';
import { coastAndMovement } from './scenarios/coast-and-movement.mjs';
import { flightEnergy } from './scenarios/flight-energy.mjs';

const url = new URL('../' + artifactPath, import.meta.url);
const screenshotDir = fileURLToPath(new URL('../test-results/', import.meta.url));
const browser = await launchBrowser();

// Fixed frame times make the same inputs comparable on fast and slow machines.
// Observe Three.js from the test context only. Render the last frame of each batch.
function installFrameDriver() {
  window.scenes = [];
  let pending = [], now = performance.now(), draw = false;
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (detail.isScene) window.scenes.push(detail);
    if (detail.isWebGLRenderer) {
      const render = detail.render.bind(detail);
      detail.render = (...args) => { if (draw) return render(...args); };
    }
  });
  window.requestAnimationFrame = fn => pending.push(fn);
  window.advance = count => {
    for (let i = 0; i < count; i++) {
      draw = i === count - 1;
      now += window.frameMs || 60;
      const scheduled = pending;
      pending = [];
      scheduled.forEach(fn => fn(now));
    }
  };
  window.r = () => window.scenes[0].getObjectByName('航展飞机');
  window.snapState = () => {
    const text = id => document.getElementById(id).textContent;
    return {
      mode: text('status'), phase: text('phase'), alt: Number(text('alt')), spd: Number(text('spd')),
      pos: window.r().position.toArray(), fp: document.body.classList.contains('cockpit'),
      fog: Number(document.getElementById('mist').style.opacity), model: !document.getElementById('modelBar').hidden,
      hit: window.scenes[0].getObjectByName('碰撞粒子').visible,
    };
  };
}

try {
  for (const scenario of [controlsAndEffects, coastAndMovement, flightEnergy]) {
    const context = await browser.newContext({ offline: true, viewport: { width: 1200, height: 800 } });
    try {
      await context.addInitScript(installFrameDriver);
      const page = await context.newPage();
      const errors = [], network = [];
      page.on('pageerror', e => errors.push(e.message));
      page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
      page.on('request', req => { if (req.url().startsWith('http')) network.push(req.url()); });
      const session = await context.newCDPSession(page);
      const send = (type, data) => session.send(type, data);
      await page.goto(url.href);
      if (await page.locator('#pilotNameDialog[open]').count()) await page.locator('#pilotNameSkip').click();
      if (await page.locator('#clubHome[open]').count()) await page.keyboard.press('Escape');
      assert.deepEqual(errors, []);
      const ev = expression => page.evaluate(expression);
      const step = count => page.evaluate(n => { window.advance(n); return window.snapState(); }, count);
      const key = (code, down = true) => send('Input.dispatchKeyEvent', {
        type: down ? 'keyDown' : 'keyUp', code, key: code === 'Space' ? ' ' : code.replace(/^(Key|Digit)/, ''),
      });
      const tap = async code => { await key(code); await key(code, false); };
      const check = (value, message) => { assert.ok(value, message); console.log('✓', message); };
      const snap = async name => {
        if (process.env.TEST_SCREENSHOTS !== '1') return;
        await mkdir(screenshotDir, { recursive: true });
        await page.screenshot({ path: screenshotDir + '/' + name });
      };
      await scenario({ ev, step, key, tap, send, check, snap });
      assert.deepEqual(errors, [], 'WebGL 或 JS 发生错误');
      assert.deepEqual(network, [], '离线试飞发起网络请求');
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
}
