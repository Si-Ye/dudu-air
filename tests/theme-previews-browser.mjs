import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const out = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/flight-polish/themes');
await mkdir(out, { recursive: true });
const host = '127.0.0.1';
const vite = await createServer({ server: { host, port: 0 }, logLevel: 'error' });
await vite.listen();
const url = `http://${host}:${vite.httpServer.address().port}/`;
const browser = await launchBrowser();
const errors = [];

const palette = {
  air: ['#f7fafc', '#234b65', '#ae402c'],
  night: ['#182635', '#a7c8f0', '#87dfc4'],
  berry: ['#fff9f4', '#624455', '#843e60'],
};
const themeId = page => page.locator('html').getAttribute('data-theme');
const selection = page => page.locator('#themeChoices input:checked').inputValue();
const themes = page => page.getByRole('group', { name: '界面主题' });
const picture = (page, name) => page.screenshot({ path: resolve(out, name + '.png') });

async function launch(width, height, hasTouch, { future = false, rotate = false } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch,
    isMobile: hasTouch, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  if (future) await page.addInitScript(() => {
    if (!localStorage.getItem('dudu-air-pilot')) localStorage.setItem('dudu-air-pilot', '{"schemaVersion":42,"name":"未来飞行员"}');
  });
  await page.goto(url);
  await page.locator('#launchScreen').waitFor({ state: 'detached' });
  if (rotate) {
    await page.locator('#clubHome [data-route=solo]').tap();
    await page.locator('#wide').tap();
    await page.locator('body.simLandscape').waitFor({ state: 'attached' });
    await page.locator('#toolsMenu summary').tap();
    await page.locator('#clubOptions').tap();
  } else {
    await page.locator('#clubHome [data-route=settings]').click();
  }
  await page.locator('#themeChoices input:checked').waitFor();
  return page;
}

async function previews(page) {
  const measured = await page.locator('#themeChoices .themePreview').evaluateAll(nodes => nodes.map(node => {
    const css = getComputedStyle(node);
    return [node.dataset.theme, ['--theme-surface', '--theme-selected', '--theme-primary'].map(name => css.getPropertyValue(name).trim())];
  }));
  assert.deepEqual(Object.fromEntries(measured), palette);
}

try {
  const desktop = await launch(1440, 900, false);
  await previews(desktop);
  assert.equal(await selection(desktop), 'air');
  await picture(desktop, 'desktop-air');
  const air = themes(desktop).getByRole('radio', { name: '晴空航邮', exact: true });
  const night = themes(desktop).getByRole('radio', { name: '午夜机库', exact: true });
  await air.focus();
  await desktop.keyboard.press('ArrowRight');
  assert.equal(await night.evaluate(node => node === document.activeElement), true);
  assert.equal(await themeId(desktop), 'night');
  assert.equal(await selection(desktop), 'night');
  await previews(desktop);
  await picture(desktop, 'desktop-night');
  await desktop.reload();
  await desktop.locator('#clubHome [data-route=settings]').click();
  assert.equal(await selection(desktop), 'night');
  await desktop.locator('#settingsReset').click();
  assert.equal(await selection(desktop), 'air');
  assert.equal(await themeId(desktop), 'air');
  await desktop.close();

  for (const [name, width, height, rotate] of [
    ['portrait-390', 390, 844, false], ['portrait-320', 320, 680, false],
    ['landscape-844', 844, 390, false], ['sim-landscape', 390, 844, true],
  ]) {
    const page = await launch(width, height, true, { rotate });
    await previews(page);
    const option = themes(page).getByRole('radio', { name: '落日莓果', exact: true });
    await option.tap();
    assert.equal(await selection(page), 'berry');
    assert.equal(await themeId(page), 'berry');
    await previews(page);
    const bounds = await page.locator('#themeChoices').evaluate(grid => {
      const pane = grid.closest('.settingsGroups');
      const cards = [...grid.querySelectorAll('label')].map(label => {
        const preview = label.querySelector('.themePreview');
        return { cardWidth: label.clientWidth, cardScroll: label.scrollWidth,
          previewHeight: preview.clientHeight, previewScroll: preview.scrollHeight };
      });
      return { pane: [pane.clientWidth, pane.scrollWidth], grid: [grid.clientWidth, grid.scrollWidth], cards };
    });
    await picture(page, `mobile-${name}`);
    assert.equal(bounds.pane[0], bounds.pane[1], name);
    assert.equal(bounds.grid[0], bounds.grid[1], name);
    for (const card of bounds.cards) {
      assert.ok(card.cardScroll <= card.cardWidth + 1, JSON.stringify({ name, card }));
      assert.ok(card.previewScroll <= card.previewHeight + 1, JSON.stringify({ name, card }));
    }
    await page.close();
  }

  const future = await launch(390, 844, true, { future: true });
  const raw = () => future.evaluate(() => localStorage.getItem('dudu-air-pilot'));
  const earlier = await raw();
  await themes(future).getByRole('radio', { name: '午夜机库', exact: true }).tap();
  assert.equal(await selection(future), 'night');
  assert.equal(await themeId(future), 'night');
  assert.equal(await raw(), earlier);
  await future.locator('#settingsReset').tap();
  assert.equal(await selection(future), 'air');
  assert.equal(await themeId(future), 'air');
  assert.equal(await raw(), earlier);
  assert.deepEqual(errors, []);
  console.log('PASS independent theme palettes, keyboard selection, storage, reset, and five responsive sizes.');
} finally {
  await browser.close();
  await vite.close();
}
