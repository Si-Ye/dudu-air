import { artifactPath } from './release-target.mjs';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launchBrowser } from './browser.mjs';

const artifact = fileURLToPath(new URL('../' + artifactPath, import.meta.url));
if (!process.env.TEST_URL) await access(artifact);
const url = process.env.TEST_URL || pathToFileURL(artifact).href;
const browser = await launchBrowser();
try {
  const offline = url.startsWith('file:');
  const context = await browser.newContext({ viewport: { width: 1000, height: 700 }, offline });
  const page = await context.newPage();
  const errors = [], remote = [];
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message); });
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('request', request => { if (/^https?:/.test(request.url())) remote.push(request.url()); });
  await page.goto(url);
  await page.waitForFunction(() => !document.querySelector('#launchScreen:not([hidden])'));
  if (await page.locator('#pilotNameDialog[open]').count()) await page.locator('#pilotNameSkip').click();
  const release = process.env.DUDU_TEST_RELEASE || 'v14';
  if (release === 'v14') {
    await page.locator('#clubHome [data-route=solo]').click();
    assert.equal(await page.locator('#modeBtn').getAttribute('data-mode'), 'manual');
    await page.locator('#modeBtn').click();
    await page.locator('#modeBtn').click();
  } else if (await page.locator('#clubHome[open]').count()) await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#alt').textContent !== '—', undefined, { timeout: 20000 });
  assert.equal(await page.locator('canvas').count(), 1);
  assert.equal(await page.locator('#error').isVisible(), false);
  assert.equal(await page.locator('#status').textContent(), '自动航展');
  await page.keyboard.press('f');
  assert.equal(await page.locator('body.cockpit #fp').getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('f');
  for (let i = 0; i < 6; i++) {
    const button = page.locator('.act').nth(i);
    await page.keyboard.press(String(i + 1));
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
  }
  await page.locator('#regionShortcut').click();
  assert.equal(await page.locator('#regionChoices option').count(), release === 'v14' ? 5 : 4);
  await page.locator('.chartPin').nth(2).click();
  assert.equal(await page.locator('#regionChoices').inputValue(), '2');
  assert.equal(await page.locator('#navDialog').isVisible(), true);
  await page.locator('#setRoute').click();
  await page.waitForFunction(() => document.querySelector('#routeText').textContent.includes('霜杉峡湾'));
  await page.keyboard.press('e');
  await page.waitForFunction(() => ['离机中', '降落伞滑翔'].includes(document.querySelector('#status').textContent));
  await page.keyboard.press('r');
  assert.equal(await page.locator('#status').textContent(), '手动驾驶');
  await page.keyboard.press('m');
  await page.locator('#poseSelect').selectOption('1');
  assert.equal(await page.locator('#modelBar').isVisible(), true);
  await page.locator('#backModel').click();
  await page.locator('#play').click();
  assert.equal(await page.locator('#status').textContent(), '已暂停');
  assert.deepEqual(errors, [], '浏览器运行错误');
  if (offline) assert.deepEqual(remote, [], '离线成品发起了网络请求');
  console.log('通过：三维启动、座舱、六种特技、航区指引、跳伞重飞、模型检视和暂停。' + (offline ? ' 文件离线运行且无网络请求。' : ' 开发入口通过。'));
} finally {
  await browser.close();
}
