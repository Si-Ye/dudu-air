import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { launchBrowser } from './browser.mjs';

const browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, offline: true });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto(pathToFileURL(resolve('dist/dudu-flight-v14.html')).href);
  const home = page.locator('#clubHome');
  const actions = home.locator('button[data-route]');
  assert.deepEqual(await actions.allTextContents().then(items => items.map(x => x.trim())), ['自由起飞', '多人联机', '机库与涂装', '穿环挑战', '设置']);
  const size = await home.boundingBox();
  assert.ok(size.width >= 1438 && size.height >= 808, 'home fills the viewport');
  const output = process.env.DUDU_HOME_EVIDENCE;
  if (output) await mkdir(output, { recursive: true });
  async function capture(name) {
    if (output) {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.screenshot({ path: resolve(output, name + '.png') });
    }
  }
  await capture('sunset');
  const about = home.getByRole('button', { name: '关于 Dudu Air' });
  await about.click();
  const info = page.locator('#clubAbout');
  assert.equal(await info.isVisible(), true);
  assert.equal(await home.evaluate(node => node.open), true);
  assert.equal(await info.getByRole('link', { name: 'GitHub · Si-Ye' }).getAttribute('href'), 'https://github.com/Si-Ye');
  assert.equal(await info.getByRole('link', { name: '项目仓库' }).getAttribute('href'), 'https://github.com/Si-Ye/dudu-air');
  await capture('about');
  await page.keyboard.press('Escape');
  assert.equal(await info.evaluate(dialog => dialog.open), false);
  assert.equal(await info.evaluate(dialog => getComputedStyle(dialog).pointerEvents), 'none');
  await info.waitFor({state:'hidden',timeout:1500});
  assert.equal(await about.evaluate(node => document.activeElement === node), true);
  for (const action of await actions.all()) {
    await action.hover();
    await action.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    assert.ok(await action.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).a > 1),
      'every hovered menu entry grows slightly');
  }
  await home.locator('[data-route="settings"]').click();
  await page.getByRole('group',{name:'首页场景'}).getByRole('radio',{name:'午夜机库'}).check();
  assert.equal(await home.getAttribute('data-scene'), 'hangar');
  await page.getByRole('button', { name: '关闭设置' }).click();
  await capture('hangar');
  await page.reload();
  assert.equal(await home.getAttribute('data-scene'), 'hangar');
  await home.locator('[data-route="settings"]').click();
  await page.getByRole('radio',{name:'落日航展'}).check();
  await page.getByRole('button', { name: '关闭设置' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const box = await actions.last().boundingBox();
  assert.ok(box.y + box.height <= 844, 'settings reachable in portrait');
  await capture('portrait');
  await about.click();
  const modalBox = await info.boundingBox();
  assert.ok(modalBox.x >= 0 && modalBox.x + modalBox.width <= 390);
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await actions.nth(1).hover();
  assert.equal(await actions.nth(1).evaluate(node => getComputedStyle(node).transform), 'none');
  await actions.first().click();
  assert.equal(await home.evaluate(node => node.open), false);
  assert.equal(await page.locator('#status').textContent(), '手动驾驶');
  assert.deepEqual(errors, []);
  console.log('PASS about dialog and GitHub links, hover motion, scene settings, portrait and free flight');
} finally {
  await browser.close();
}
