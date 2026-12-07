import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const screenshots = resolve('test-results/v15/mobile-layout');
await mkdir(screenshots, { recursive: true });
const origin = process.env.DUDU_PREVIEW_ORIGIN;
const server = origin ? null : createClubServer({ staticDir: resolve('dist/pages-v15') });
const base = origin ?? 'http://127.0.0.1:' + (await server.listen(0)).port + '/';
const sizes = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 568, height: 320 }, { width: 844, height: 390 }];
const targets = '#flightHeader button,#toolsMenu summary,#joystick,#clubCombatControls button,#clubScore,#clubFreeBadge,#runwayHud button,#lockDrillRead button,#challengeRead :is(button,summary)';
const modes = {
  solo: async page => {
    await page.goto(base);
    await page.locator('#clubHome [data-route=solo]').tap();
    await page.locator('body.onWheels').waitFor({ state: 'attached' });
  },
  team: async page => {
    await page.goto(base + '?play=tutorial');
    await page.locator('#tutorialDialog [data-exercise=team-two]').tap();
    await page.locator('#duelLevelOptions [data-duel-level=standard]').tap();
    await page.locator('body.club-combat').waitFor({ state: 'attached' });
  },
  runway: async page => {
    await page.goto(base + '?play=tutorial');
    await page.locator('#tutorialDialog [data-exercise=runway]').tap();
    await page.locator('#tutorialDialog [data-runway-lesson=takeoff]').tap();
    await page.locator('#runwayHud').waitFor();
  },
  race: async page => {
    await page.goto(base + '?play=race');
    await page.locator('#lighthouseOptions [data-level=novice]').tap();
    await page.locator('#challengeRead').waitFor();
  },
  lock: async page => {
    await page.goto(base + '?play=tutorial');
    await page.locator('#tutorialDialog [data-exercise=cross]').tap();
    await page.locator('#lockDrillRead').waitFor();
  },
};

function installClock() {
  let queue = [], time = 0, paint = false;
  window.requestAnimationFrame = callback => queue.push(callback);
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (!detail.isWebGLRenderer) return;
    const draw = detail.render.bind(detail);
    detail.render = (...args) => { if (paint) draw(...args); };
  });
  window.advanceMobile = (frames = 1, show = false) => {
    for (let i = 0; i < frames; i++) {
      const callbacks = queue;
      queue = [];
      time += 100;
      paint = show && i === frames - 1;
      callbacks.forEach(frame => frame(time));
    }
  };
}

const advance = (page, frames = 3, paint = false) => page.evaluate(([frames, paint]) => window.advanceMobile(frames, paint), [frames, paint]);

async function layout(page, description) {
  const result = await page.evaluate(selectors => {
    const stage = document.querySelector('.stage').getBoundingClientRect();
    const hit = (x, y) => document.elementFromPoint(x, y);
    const rect = node => node?.getBoundingClientRect().toJSON();
    const controls = [...document.querySelectorAll(selectors)].filter(node => {
      const style = getComputedStyle(node);
      return !node.closest('[inert]') && node.getBoundingClientRect().width && style.visibility === 'visible';
    }).map(node => {
      const box = rect(node);
      return {
        id: node.id || node.dataset.hud || node.getAttribute('aria-label'),
        center: [box.left + box.width / 2, box.top + box.height / 2],
        coverage: [[.5, .5], [.27, .5], [.73, .5], [.5, .27], [.5, .73]].map(([x, y]) =>
          node.contains(hit(box.left + box.width * x, box.top + box.height * y))),
        width: box.width, height: box.height,
      };
    });
    const clear = [[.38, .46], [.5, .46], [.62, .46], [.38, .58], [.5, .58], [.62, .58]].map(([x, y]) => {
      const target = hit(stage.left + stage.width * x, stage.top + stage.height * y);
      return target?.id || target?.className?.toString();
    });
    return { controls, clear };
  }, targets);
  for (const control of result.controls) {
    assert.ok(control.width >= 43.95 && control.height >= 43.95,
      description + ': target below 44px ' + control.id + ' ' + control.width + '×' + control.height);
    assert.ok(control.coverage.every(Boolean), description + ': obscured ' + control.id + ' ' + control.coverage);
  }
  assert.ok(result.clear.every(target => target === 'view'), description + ': center hit ' + result.clear.join(', '));
  return result;
}

async function combinedTouch(page) {
  const cdp = await page.context().newCDPSession(page);
  const point = async (selector, id) => {
    const { x, y, width, height } = await page.locator(selector).boundingBox();
    return { id, x: x + width / 2, y: y + height / 2 };
  };
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const stick = await point('#joystick', 1);
  const speed = async () => Number(await page.locator('#spd').textContent());
  const startingSpeed = await speed();
  await send('touchStart', [stick]);
  const movingStick = { ...stick, x: stick.x + 15 };
  await send('touchMove', [movingStick]);
  assert.equal(await page.locator('#joystick.engaged').count(), 1);
  assert.notEqual(await page.locator('#knob').evaluate(node => node.style.transform), 'translate(-50%, -50%)');
  await send('touchStart', [movingStick, await point('#boost', 2)]);
  await advance(page, 12);
  assert.ok(await speed() > startingSpeed + 12, 'right trigger increases airspeed during a steering touch');
  assert.equal(await page.locator('#joystick.engaged').count(), 1);
  await send('touchEnd', []);
  assert.equal(await page.locator('#joystick.engaged').count(), 0);
  assert.equal(await page.locator('#boost.down').count(), 0);
  await send('touchStart', [stick]);
  await send('touchMove', [movingStick]);
  await send('touchStart', [movingStick, await point('#gunFire', 3)]);
  await advance(page, 5);
  assert.equal(await page.locator('#joystick.engaged').count(), 1);
  assert.ok(parseInt(await page.locator('#clubHeat').textContent(), 10) > 0, 'second finger fires during steering');
  await send('touchCancel', []);
  assert.equal(await page.locator('#joystick.engaged').count(), 0);
  await advance(page, 16);
  assert.equal(await page.locator('#clubHeat').textContent(), '0%');
  await cdp.detach();
}

async function savedPositions(page) {
  const layouts = { portrait: { boost: { x: .79, y: .87, scale: 1.2, opacity: .52 } },
    landscape: { boost: { x: .81, y: .82, scale: 1.1, opacity: .63 } } };
  await page.evaluate(touchLayouts => {
    const profile = JSON.parse(localStorage.getItem('dudu-air-pilot') ?? '{}');
    localStorage.setItem('dudu-air-pilot', JSON.stringify({ ...profile, schemaVersion: 1, touchLayouts }));
  }, layouts);
  await modes.solo(page);
  for (const orientation of ['portrait', 'landscape']) {
    await page.setViewportSize(orientation === 'portrait' ? sizes[1] : sizes[3]);
    const button = page.locator('#boost[data-touch-custom]');
    await button.waitFor();
    const expected = layouts[orientation].boost;
    await page.waitForFunction(({ x, y, opacity }) => {
      const { left, top, width, height } = document.querySelector('.stage').getBoundingClientRect();
      const safe = getComputedStyle(document.querySelector('.touchInsets'));
      const px = edge => parseFloat(safe['padding' + edge]);
      const button = document.querySelector('#boost');
      const rect = button.getBoundingClientRect();
      return Math.abs(rect.left + rect.width / 2 - (left + px('Left') + x * (width - px('Left') - px('Right')))) < 1 &&
        Math.abs(rect.top + rect.height / 2 - (top + px('Top') + y * (height - px('Top') - px('Bottom')))) < 1 &&
        Math.abs(Number(getComputedStyle(button).opacity) - opacity) < .01;
    }, expected, { polling: 40, timeout: 2500 });
  }
}

let browser;
try {
  browser = await launchBrowser();
  const context = await browser.newContext({ isMobile: true, hasTouch: true, viewport: sizes[1], reducedMotion: 'reduce' });
  await context.addInitScript(installClock);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const [mode, open] of Object.entries(modes)) {
    await page.setViewportSize(sizes[1]);
    await open(page);
    await advance(page);
    for (const viewport of sizes) {
      await page.setViewportSize(viewport);
      await page.waitForTimeout(40);
      await advance(page);
      const { width, height } = viewport;
      const { controls } = await layout(page, mode + ' ' + width + '×' + height);
      if (mode === 'team') {
        const right = ['boost', 'gunFire', 'missileFire', 'flare', 'lock', 'nextTarget'];
        assert.ok(controls.filter(control => right.includes(control.id)).every(control => control.center[0] > width * .44));
        assert.ok(controls.find(control => control.id === 'joystick').center[0] < width / 2);
      }
      if (mode === 'runway' || mode === 'race') {
        assert.equal(await page.locator('#gunFire').isVisible(), false);
        assert.ok(await page.locator('#boost').isVisible());
        assert.ok(await page.locator('#runwayBrake').isVisible());
      }
      if (width === 390 || width === 844) {
        await advance(page, 1, true);
        const aspect = width > height ? 'landscape' : 'portrait';
        await page.screenshot({ path: resolve(screenshots, 'after-' + aspect + '-' + mode + '.png') });
      }
    }
    if (mode === 'team') {
      await combinedTouch(page);
      await page.setViewportSize(sizes[1]);
      await modes.team(page);
      await advance(page);
      await combinedTouch(page);
      await page.locator('#toolsMenu summary').tap();
      await page.locator('[data-touch-command=fp]').tap();
      assert.ok(await page.locator('body.cockpit').count(), 'view switches from the compact flight menu');
      await page.locator('#toolsMenu summary').tap();
      await page.locator('#clubLobby').tap();
      await page.locator('#clubPanel:modal[data-view=match]').waitFor();
      await page.locator('#clubPanelClose').tap();
      await page.locator('#wide').tap();
      assert.ok(await page.locator('body.simLandscape').count());
      await page.evaluate(() => {
        for (const [edge, value] of [['left','28px'], ['right','18px'], ['top','15px'], ['bottom','16px']]) {
          document.body.style.setProperty('--stage-safe-' + edge, value);
        }
      });
      await page.waitForTimeout(40);
      await advance(page, 3);
      await layout(page, 'touch rotation with insets');
    }
  }
  await savedPositions(page);
  assert.deepEqual(errors, []);
  console.log('PASS four viewport sizes, menu and safe-area rotation, saved layouts, and simultaneous stick/boost/gun in both orientations');
} finally {
  await browser?.close();
  await server?.close();
}
