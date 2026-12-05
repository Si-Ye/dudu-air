import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const host = '127.0.0.1';
const vite = await createServer({ server: { host, port: 0 }, logLevel: 'error' });
await vite.listen();
const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 620 }, reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(`http://${host}:${vite.httpServer.address().port}/`);
  await page.locator('#clubHome [data-route="settings"]').click();
  await page.locator('#tab-graphics').click();
  await page.locator('#qualitySelect').selectOption('0');
  await page.locator('#graphics-target').selectOption('30');
  await page.locator('#lightingSelect').selectOption('cinema');

  async function captureQualityUpdates(action) {
    await page.evaluate(() => {
      const label = document.querySelector('#qualityRead');
      window.qualityUpdates = 0;
      const changes = new MutationObserver(events => { window.qualityUpdates += events.length; });
      changes.observe(label, { childList: true });
      window.stopQualityUpdates = () => {
        const count = window.qualityUpdates + changes.takeRecords().length;
        changes.disconnect();
        return count;
      };
    });
    await action();
    return page.evaluate(() => window.stopQualityUpdates());
  }

  const calibrated = await captureQualityUpdates(async () => {
    await page.locator('#tuneGraphics').click();
    await page.locator('#graphicsResult').getByText(/首帧.*已保存/).waitFor();
  });
  assert.equal(await page.locator('#qualitySelect').inputValue(), 'auto');
  assert.equal(await page.locator('#lightingSelect').inputValue(), 'auto');
  const state = () => page.evaluate(() => ({
    graphics: JSON.parse(localStorage.getItem('dudu-air-graphics')), preset: localStorage.getItem('dudu-quality'),
  }));
  const tuned = await state();
  assert.equal(tuned.preset, 'auto');
  assert.equal(tuned.graphics.calibratedTarget, 30);
  assert.ok([0, 1, 2].includes(tuned.graphics.calibratedLevel));

  await page.locator('#qualitySelect').selectOption('2');
  await page.locator('#lightingSelect').selectOption('cinema');
  const reset = await captureQualityUpdates(async () => {
    await page.locator('#resetGraphics').click();
    await page.locator('#graphicsResult').getByText(/画质已恢复默认/).waitFor();
  });
  assert.equal(await page.locator('#qualitySelect').inputValue(), 'auto');
  assert.equal(await page.locator('#lightingSelect').inputValue(), 'auto');
  assert.equal((await state()).preset, 'auto');
  const defaults = (await state()).graphics;
  assert.equal(defaults.calibratedLevel, null);
  assert.equal(defaults.target, 'auto');
  assert.deepEqual({ calibrated, reset }, { calibrated: 1, reset: 1 }, 'each completed operation applies its resulting quality once');

  await page.locator('#qualitySelect').selectOption('2');
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'dudu-air-graphics') throw new DOMException('Graphics record write unavailable', 'QuotaExceededError');
      setItem.call(this, key, value);
    };
  });
  await page.locator('#resetGraphics').click();
  await page.locator('#graphicsResult').getByText(/仅本次生效/).waitFor();
  assert.equal((await state()).preset, 'auto', 'the legacy preset is still written when the graphics record write fails');
  assert.deepEqual(errors, []);
  console.log('PASS real calibration and reset apply once, update lighting and save both quality records.');
} finally {
  await browser.close();
  await vite.close();
}
