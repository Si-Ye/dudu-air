import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v15/导航-改后');
await mkdir(output, { recursive: true });
const server = createClubServer({ staticDir: resolve('dist/pages-v15') });
const { port } = await server.listen(0);
const origin = `http://127.0.0.1:${port}/`;

async function corner(page, panel, selector, side, inset = 48) {
  const button = page.locator(selector);
  await button.waitFor({ timeout: 6500 });
  const frame = await page.locator(panel).boundingBox();
  const box = await button.boundingBox();
  assert.ok(frame && box, `${selector} and ${panel} have visible bounds`);
  const horizontal = side === 'left' ? box.x - frame.x : frame.x + frame.width - box.x - box.width;
  const vertical = box.y - frame.y;
  assert.ok(horizontal >= -1 && horizontal <= inset && vertical >= -1 && vertical <= inset,
    `${selector} stays at the top ${side} of ${panel} (${horizontal}, ${vertical})`);
  assert.ok(await button.evaluate(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  }), `${selector} can receive input`);
}

const screenshot = (page, name) => page.screenshot({ path: resolve(output, name + '.png'), animations: 'disabled' });
let browser;
try {
  browser = await launchBrowser();
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  const errors = [];
  for (const page of [desktop, phone]) page.on('pageerror', error => errors.push(error.message));
  const choose = (page, route) => page.locator(`#clubHome [data-route="${route}"]`).click();
  const useTools = async (page, selector) => {
    await page.locator('#toolsMenu summary').click();
    await page.locator(selector).click();
  };

  await desktop.bringToFront();
  await desktop.goto(origin + '?play=tutorial');
  await desktop.locator('#tutorialDialog [data-exercise="duel"]').click();
  await corner(desktop, '#tutorialDialog', '#duelLevelBack', 'left');
  await corner(desktop, '#tutorialDialog', '#tutorialDialog .guideClose', 'right');
  await desktop.locator('#duelLevelBack').click();
  assert.ok(await desktop.locator('#tutorialDialog [data-exercise="duel"]').evaluate(node => node === document.activeElement));
  await desktop.locator('#tutorialDialog .guideClose').click();
  await desktop.locator('#clubHome .homeInfo').click();
  await corner(desktop, '#clubAbout', '#clubAbout form button', 'right');
  await desktop.locator('#clubAbout form button').click();
  await choose(desktop, 'multi');
  await corner(desktop, '#clubPanel', '#clubPanelBack', 'left', 55);
  await desktop.locator('#clubCreate summary').click();
  await desktop.getByRole('button', { name: '返回房间列表' }).waitFor();
  await corner(desktop, '#clubPanel', '#clubPanelBack', 'left', 55);
  await screenshot(desktop, '创建房间');
  await desktop.keyboard.press('Escape');
  assert.equal(await desktop.locator('#clubCreate').getAttribute('open'), null);
  assert.ok(await desktop.locator('#clubCreate summary').evaluate(node => node === document.activeElement));
  await desktop.locator('#clubPanelBack').click();
  await choose(desktop, 'settings');
  await corner(desktop, '#clubSettings', '.settingsBack', 'left', 90);
  await desktop.locator('.settingsBack').click();
  await choose(desktop, 'closet');
  await corner(desktop, '#modelBar', '#backModel', 'left');
  await screenshot(desktop, '机库');
  await desktop.locator('#backModel').click();

  await desktop.goto(origin);
  await choose(desktop, 'solo');
  await corner(desktop, '.flightHint', '#dismissHints', 'right');
  await desktop.locator('#dismissHints').click();
  await desktop.locator('#hintChoices').waitFor();
  await desktop.keyboard.press('Escape');
  await useTools(desktop, '#help');
  await corner(desktop, '#guide', '#guide .guideClose', 'right');
  await desktop.locator('#guide .guideClose').click();

  await phone.bringToFront();
  await phone.goto(origin + '?play=race');
  await corner(phone, '#navDialog', '#navBack', 'left');
  await corner(phone, '#navDialog', '#navDialog form button', 'right');
  await screenshot(phone, '竞速航线');
  await phone.locator('#navBack').tap();
  await phone.locator('#navMap').waitFor();
  await phone.locator('#navDialog form button').tap();
  await phone.goto(origin);
  await choose(phone, 'settings');
  await corner(phone, '#clubSettings', '.settingsBack', 'left');
  await phone.getByRole('tab', { name: '触控布局', exact: true }).tap();
  await phone.locator('#openTouchEditor').tap();
  await corner(phone, '#touchEditor', '#touchEditor [data-edit=cancel]', 'right');
  await screenshot(phone, '触控布局');
  await phone.locator('#touchEditor [data-edit=cancel]').tap();
  assert.ok(await phone.locator('#openTouchEditor').evaluate(node => node === document.activeElement));
  await phone.locator('.settingsBack').tap();

  await phone.setViewportSize({ width: 844, height: 390 });
  await phone.goto(origin + '?play=race');
  await phone.locator('#lighthouseOptions [data-level="novice"]').tap();
  await phone.locator('#challengeExit').tap();
  await useTools(phone, '[data-touch-command=stuntToggle]');
  await corner(phone, '#stuntWheel', '#wheelClose', 'right');
  await screenshot(phone, '特技轮盘');
  await phone.locator('#wheelClose').tap();
  await phone.locator('#stuntWheel').waitFor({ state: 'hidden' });
  await useTools(phone, '[data-touch-command=stuntToggle]');
  await phone.locator('#stuntWheel:modal').waitFor();
  await phone.touchscreen.tap(12, 20);
  await phone.locator('#stuntWheel').waitFor({ state: 'hidden' });
  await useTools(phone, '[data-touch-command=photoButton]');
  await corner(phone, '#photoUI', '#photoBack', 'right');
  await phone.locator('#photoAngleLibrary').tap();
  await phone.locator('#photoAngleEditor').waitFor();
  await phone.locator('#photoAngleLibrary').tap();
  await screenshot(phone, '拍照');
  await phone.locator('#photoBack').tap();

  await phone.goto(origin + '?play=tutorial');
  await phone.locator('#tutorialDialog [data-exercise="cross"]').tap();
  await corner(phone, '#lockDrillRead', '#lockDrillExit', 'right');
  await phone.locator('#lockDrillExit').tap();
  await phone.locator('#lockDrillRead').waitFor({ state: 'hidden' });
  await phone.goto(origin + '?play=race');
  await phone.locator('#lighthouseOptions [data-level="novice"]').tap();
  await corner(phone, '#challengeRead', '#challengeExit', 'right');
  await phone.locator('#challengeExit').tap();
  await phone.locator('#challengeRead').waitFor({ state: 'hidden' });

  await phone.goto(origin + '?play=tutorial');
  await phone.locator('#tutorialDialog [data-exercise="duel"]').tap();
  await phone.locator('#duelLevelOptions [data-duel-level="beginner"]').tap();
  await useTools(phone, '#clubLobby');
  await corner(phone, '#clubPanel', '#clubPanelBack', 'left');
  await corner(phone, '#clubPanel', '#clubPanelClose', 'right');
  await screenshot(phone, '练习赛暂停');
  await phone.locator('#clubPanelClose').tap();
  await phone.locator('#clubPanel').waitFor({ state: 'hidden' });

  await desktop.bringToFront();
  await desktop.addInitScript(() => {
    let frames = [];
    window.requestAnimationFrame = callback => frames.push(callback);
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isWebGLRenderer) detail.render = () => {};
    });
    window.advanceBenchmark = () => {
      for (let now = 100; now <= 24000; now += 100) {
        const pending = frames;
        frames = [];
        pending.forEach(callback => callback(now));
      }
    };
  });
  await desktop.goto(origin + '?test=navigation#flight-check');
  await desktop.locator('#perfDisplay').waitFor();
  await desktop.evaluate(() => window.advanceBenchmark());
  await corner(desktop, '#perfDisplay', '#perfDisplay button:first-of-type', 'left');
  assert.equal(await desktop.locator('#perfDisplay button:first-of-type').textContent(), '返回飞行');
  assert.deepEqual(errors, []);
  console.log('PASS desktop, portrait and landscape navigation corners, focus return and active controls');
} finally {
  await browser?.close();
  await server.close();
}
