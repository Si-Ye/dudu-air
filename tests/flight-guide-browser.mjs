import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const output = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/flight-polish/guide');
await mkdir(output, { recursive: true });
const host = '127.0.0.1';
const vite = await createServer({ server: { host, port: 0 }, logLevel: 'error' });
await vite.listen();
const url = `http://${host}:${vite.httpServer.address().port}/`;
const browser = await launchBrowser();
const errors = [];

async function openGuide(width, height, hasTouch, options = {}) {
  const { init, rotate = false } = options;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1,
    isMobile: hasTouch, hasTouch, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  if (init) await page.addInitScript(init);
  await page.goto(url);
  const click = locator => hasTouch ? locator.tap() : locator.click();
  await click(page.locator('#clubHome [data-route="solo"]'));
  if (rotate) {
    await click(page.locator('#wide'));
    await page.locator('body.simLandscape').waitFor({ state: 'attached' });
  }
  await click(page.locator('#toolsMenu summary'));
  await click(page.locator('#help'));
  const dialog = page.locator('#guide[open]');
  await dialog.waitFor();
  const box = await dialog.boundingBox();
  assert.ok(box.x >= -.1 && box.y >= -.1 && box.x + box.width <= width + .1 &&
    box.y + box.height <= height + .1, JSON.stringify(box));
  assert.equal(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true);
  return { page, dialog };
}
const tab = (dialog, name) => dialog.getByRole('tab', { name, exact: true });
const selected = async (dialog, name) => assert.equal(await tab(dialog, name).getAttribute('aria-selected'), 'true');
const shot = (page, name) => page.screenshot({ path: resolve(output, name + '.png') });

try {
  const { page, dialog } = await openGuide(1440, 900, false, { init: () => {
    localStorage.setItem('dudu-air-input-bindings', JSON.stringify({
      schemaVersion: 1, keyboard: { KeyG: 'KeyU' }, buttons: { 4: 33 },
    }));
    window.guidePad = { index: 0, mapping: 'standard', connected: true, axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 34 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [window.guidePad] });
  }});
  await selected(dialog, '键盘与鼠标');
  assert.equal(await dialog.locator('[data-bind-key="KeyG"]').textContent(), 'U');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), '关闭说明');
  await shot(page, 'desktop-keyboard');
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  await selected(dialog, '手柄');
  assert.equal(await dialog.locator('#guide-gamepad [data-bind-pad="4"]').textContent(), '按钮 34');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'guide-gamepad-tab');
  await shot(page, 'desktop-gamepad');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement === document.querySelector('#toolsMenu summary'));
  await page.keyboard.press('h');
  await selected(dialog, '键盘与鼠标');
  const next = async (index, goal) => {
    await page.evaluate(index => { guidePad.buttons[index] = { pressed: true, value: 1 }; }, index);
    await goal();
    await page.evaluate(index => { guidePad.buttons[index] = { pressed: false, value: 0 }; }, index);
  };
  await next(13, () => page.waitForFunction(() => document.activeElement.id === 'guide-keyboard-tab'));
  await next(15, () => page.waitForFunction(() => document.activeElement.id === 'guide-gamepad-tab'));
  await next(0, () => page.locator('#guide-gamepad-tab[aria-selected=true]').waitFor());
  await next(1, () => page.locator('#guide[open]').waitFor({ state: 'hidden' }));
  await page.close();

  for (const [label, width, height, rotate] of [
    ['portrait', 390, 844, false], ['landscape', 844, 390, false], ['sim-landscape', 390, 844, true],
  ]) {
    const mobile = await openGuide(width, height, true, { rotate });
    await selected(mobile.dialog, '触屏');
    await mobile.dialog.getByText('摇杆前推 / 后拉', { exact: true }).waitFor();
    await mobile.dialog.getByText('设置 › 触控布局', { exact: true }).waitFor({ state: 'attached' });
    const scroll = mobile.dialog.locator('.guidePages');
    const down = mobile.dialog.getByRole('button', { name: '向下翻阅' });
    await down.waitFor();
    await shot(mobile.page, `mobile-${label}`);
    await down.tap();
    await scroll.evaluate(node => {
      if (node.scrollTop <= 0) throw new Error('The overflow control did not scroll the guide.');
    });
    await mobile.dialog.getByRole('button', { name: '关闭说明' }).tap();
    await mobile.dialog.waitFor({ state: 'hidden' });
    await mobile.page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS flight guide layouts, live remapping, keyboard/gamepad focus, touch scrolling and simulated rotation.');
} finally {
  await browser.close();
  await vite.close();
}
