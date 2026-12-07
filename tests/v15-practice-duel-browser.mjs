import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { launchBrowser } from './browser.mjs';

const output = resolve('test-results/v15');
await mkdir(output, { recursive: true });
const server = createClubServer({ staticDir: resolve('dist/pages-v15') });
const { port } = await server.listen(0);
const origin = `http://127.0.0.1:${port}/`;
const errors = [], sockets = [];

function installClock() {
  let callbacks = [], now = 0, paint = false;
  window.requestAnimationFrame = callback => callbacks.push(callback);
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
    if (!detail.isWebGLRenderer) return;
    const render = detail.render.bind(detail);
    detail.render = (...args) => { if (paint) render(...args); };
  });
  window.advancePractice = (count, render) => {
    for (let i = 0; i < count; i++) {
      paint = render && i === count - 1;
      now += 100;
      const frame = callbacks;
      callbacks = [];
      frame.forEach(callback => callback(now));
    }
  };
}

let browser;
try {
  browser = await launchBrowser();
  async function load(viewport, mobile = false) {
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile });
    page.on('pageerror', error => errors.push(error.message));
    page.on('websocket', socket => sockets.push(socket.url()));
    await page.addInitScript(installClock);
    await page.goto(origin + '?play=tutorial');
    return page;
  }
  const advance = (page, count, paint = false) => page.evaluate(([n, frame]) => window.advancePractice(n, frame), [count, paint]);
  const lesson = page => page.locator('#tutorialDialog:modal button[data-exercise="duel"]');
  const level = (page, id) => page.locator(`#duelLevelOptions button[data-duel-level="${id}"]`);
  const difficultyRead = page => page.locator('#clubSquad').textContent();
  const focused = locator => locator.evaluate(button => document.activeElement === button);
  const expectAmmo = async (page, missiles, flares) => {
    assert.equal(await page.locator('#clubMissileCount').textContent(), missiles + '/2');
    assert.equal(await page.locator('#clubFlareCount').textContent(), flares + '/3');
  };
  const page = await load({ width: 1280, height: 800 });
  const menu = page.locator('#clubPanel:modal[data-view="match"]');
  const picker = page.locator('#clubPanel:modal[data-view="duel-difficulty"]');
  const changeDifficulty = panel => panel.getByRole('button', { name: '切换难度' });
  await lesson(page).click();
  await level(page, 'standard').waitFor();
  assert.deepEqual(await page.locator('#duelLevelOptions button strong').allTextContents(), ['入门', '标准', '王牌']);
  assert.ok(await focused(level(page, 'standard')));
  assert.equal(await lesson(page).isVisible(), false, 'difficulty has the tutorial dialog to itself');
  await advance(page, 2, true);
  await page.screenshot({ path: resolve(output, '一对一-难度.png') });
  await page.keyboard.press('Escape');
  await lesson(page).waitFor();
  assert.ok(await focused(lesson(page)));
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Tab');
  assert.ok(await focused(level(page, 'beginner')));
  await page.keyboard.press('Enter');
  await page.locator('body.club-practice').waitFor({ state: 'attached' });
  await advance(page, 3);
  assert.match(await difficultyRead(page), /入门/);
  await expectAmmo(page, 2, 3);
  const cruise = Number(await page.locator('#spd').textContent());
  await page.keyboard.down('b');
  await advance(page, 10);
  await page.keyboard.up('b');
  assert.ok(Number(await page.locator('#spd').textContent()) < cruise - 10, 'the same B input reduces practice speed');
  await page.keyboard.press('r');
  await advance(page, 3);
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  for (let i = 0; i < 3; i++) await page.keyboard.press('n');
  await advance(page, 1, true);
  await expectAmmo(page, 0, 0);
  assert.match(await page.locator('#clubMissileState').textContent(), /装填 3s/);
  await page.screenshot({ path: resolve(output, '一对一-逐枚补弹.png') });
  await advance(page, 29);
  await expectAmmo(page, 0, 0);
  await advance(page, 1);
  await expectAmmo(page, 1, 0);
  await advance(page, 30);
  await expectAmmo(page, 2, 0);
  await page.keyboard.press('r');
  await advance(page, 3);
  assert.match(await difficultyRead(page), /入门/);
  await expectAmmo(page, 2, 3);
  await page.keyboard.press('Escape');
  assert.match(await menu.locator('#clubMatchInfo').textContent(), /入门/);
  await changeDifficulty(menu).click();
  const pickerBeginner = picker.locator('[data-duel-level="beginner"]');
  assert.equal(await pickerBeginner.getAttribute('aria-current'), 'true');
  assert.ok(await focused(pickerBeginner));
  await page.keyboard.press('Escape');
  assert.ok(await focused(changeDifficulty(menu)), 'cancel returns to the pause menu');
  await changeDifficulty(menu).click();
  await picker.locator('[data-duel-level="standard"]').click();
  assert.equal(await picker.isVisible(), false);
  assert.equal(await lesson(page).isVisible(), false);
  await advance(page, 3, true);
  assert.ok(await page.locator('body.club-practice[data-club-phase=playing]').count());
  assert.match(await page.locator('#clubScore').textContent(), /你 0.*先到 3 分.*0 教练机/);
  assert.match(await difficultyRead(page), /标准/);
  assert.equal(await page.locator('#clubCombatControls [data-hud="nextTarget"]').isVisible(), false);

  await page.keyboard.down('Tab');
  await page.locator('#clubScoreboard').waitFor();
  await advance(page, 1);
  assert.equal(await page.locator('#scoreRoster tbody tr').count(), 2);
  assert.deepEqual(await page.locator('#scoreRoster th').allTextContents(), ['飞行员', '击落', '阵亡']);
  await page.keyboard.up('Tab');
  await page.keyboard.down('l');
  const locked = page.locator('#airLockMarker[data-phase="locked"][data-target="practice-instructor"]');
  for (let i = 0; i < 40 && !await locked.isVisible(); i++) await advance(page, 1);
  await locked.waitFor();
  await advance(page, 1, true);
  await page.screenshot({ path: resolve(output, '一对一-交战.png') });
  await page.keyboard.press('k');
  await advance(page, 2);
  assert.match(await page.locator('#clubCombatNotice').textContent(), /跟踪目标/);
  assert.match(await page.locator('#clubMissileState').textContent(), /冷却|装填/);
  await page.keyboard.up('l');

  await page.keyboard.press('Escape');
  await menu.waitFor();
  const frozenScore = await page.locator('#clubScore').textContent();
  const frozenAltitude = await page.locator('#alt').textContent();
  await advance(page, 150);
  assert.equal(await page.locator('#clubScore').textContent(), frozenScore);
  assert.equal(await page.locator('#alt').textContent(), frozenAltitude);
  await menu.getByRole('button', { name: '重开练习' }).click();
  await advance(page, 2);
  assert.equal(await page.locator('#clubHp').textContent(), '100');
  await expectAmmo(page, 2, 3);
  await page.keyboard.press('n');
  await advance(page, 1);
  await expectAmmo(page, 2, 2);

  await page.evaluate(() => {
    for (let i = 0; i < 360 && !document.body.classList.contains('club-dead'); i++) window.advancePractice(1);
  });
  assert.ok(await page.locator('body.club-dead').count(), 'the pilot reaches the respawn countdown');
  await advance(page, 54);
  assert.equal(await page.locator('body.club-dead').count(), 0, 'the pilot returns automatically');
  await expectAmmo(page, 2, 3);

  for (let i = 0; i < 20 && !await page.locator('#clubPanel:modal[data-view="results"]').count(); i++) {
    await advance(page, 110);
  }
  const results = page.locator('#clubPanel:modal[data-view="results"]');
  assert.ok(await results.count(), `1v1 did not finish. Score ${await page.locator('#clubScore').textContent()}`);
  assert.match(await results.locator('.club-result-score').textContent(), /^\d : 3$/);
  assert.match(await results.locator('#clubPanelStatus').textContent(), /标准/);
  const resultBack = results.locator('.club-panel-head #clubPanelBack');
  assert.equal(await resultBack.textContent(), '返回教程');
  const resultBounds = await results.boundingBox();
  const resultBackBounds = await resultBack.boundingBox();
  assert.ok(resultBackBounds.x - resultBounds.x < 40 && resultBackBounds.y - resultBounds.y < 40);
  assert.deepEqual(await results.locator('th').allTextContents(), ['飞行员', '击落', '阵亡']);
  const replay = results.getByRole('button', { name: '再练一局' });
  assert.ok(await replay.evaluate(button => document.activeElement === button));
  await advance(page, 1, true);
  await page.screenshot({ path: resolve(output, '一对一-结算.png') });
  await changeDifficulty(results).click();
  assert.equal(await picker.locator('[data-duel-level="standard"]').getAttribute('aria-current'), 'true');
  await picker.getByRole('button', { name: '返回', exact: true }).click();
  assert.ok(await focused(changeDifficulty(results)), 'cancel restores the exact result');
  assert.match(await results.locator('.club-result-score').textContent(), /^\d : 3$/);
  await changeDifficulty(results).click();
  await picker.locator('[data-duel-level="ace"]').click();
  await advance(page, 2);
  assert.match(await page.locator('#clubScore').textContent(), /你 0.*0 教练机/);
  assert.match(await difficultyRead(page), /王牌/);
  await page.keyboard.press('k');
  await advance(page, 1);
  assert.equal(await page.locator('#clubMissileCount').textContent(), '1/2');
  await page.keyboard.press('r');
  await advance(page, 2);
  assert.equal(await page.locator('#clubMissileCount').textContent(), '2/2');
  assert.match(await difficultyRead(page), /王牌/);
  await page.keyboard.press('Escape');
  await menu.getByRole('button', { name: '返回教程' }).click();
  await lesson(page).waitFor();
  assert.ok(await focused(lesson(page)));
  assert.equal(await page.locator('body.club-practice').count(), 0);
  assert.equal(await page.locator('#clubHud').isVisible(), false);

  await page.evaluate(() => {
    window.testPad = { index: 0, id: 'V15 test pad', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [window.testPad] });
  });
  await advance(page, 2);
  async function pressPad(index) {
    for (const pressed of [true, false]) {
      await page.evaluate(([i, active]) => { window.testPad.buttons[i] = { pressed: active, value: Number(active) }; }, [index, pressed]);
      await advance(page, 1);
    }
  }
  await pressPad(0);
  assert.ok(await focused(level(page, 'standard')));
  await pressPad(13);
  assert.ok(await focused(level(page, 'ace')));
  await pressPad(1);
  assert.ok(await focused(lesson(page)));
  await pressPad(0);
  await pressPad(13);
  await pressPad(0);
  await advance(page, 2);
  assert.match(await difficultyRead(page), /王牌/);

  for (const [mode, size] of [['team-two', 2], ['team-five', 5]]) {
    await page.keyboard.press('Escape');
    await menu.getByRole('button', { name: '返回教程' }).click();
    const card = page.locator(`#tutorialDialog [data-exercise="${mode}"]`);
    await card.click();
    await level(page, 'standard').click();
    await advance(page, 2);
    assert.match(await difficultyRead(page), new RegExp(size + ' 对 ' + size));
    await expectAmmo(page, 2, 3);
    assert.equal(await page.locator('#clubCombatControls [data-hud="nextTarget"]').getAttribute('hidden'), null);
    await page.keyboard.down('Tab');
    await advance(page, 1, true);
    const roster = page.locator('#scoreRoster');
    assert.equal(await roster.locator('tbody tr').count(), size * 2);
    assert.equal(await roster.locator('td.club-team-red').count(), size);
    assert.equal(await roster.locator('td.club-team-blue').count(), size);
    if (size === 5) assert.ok(await page.locator('#clubMarkers').evaluate(root => {
      const tags = [...root.children].filter(el => getComputedStyle(el).visibility !== 'hidden');
      const boxes = tags.map(el => el.getBoundingClientRect());
      return boxes.length >= 5 && boxes.every((a, i) => boxes.slice(i + 1).every(b =>
        a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom));
    }), 'visible aircraft labels do not cover one another');
    await page.screenshot({ path: resolve(output, `人机-${size}对${size}-战绩.png`) });
    await page.keyboard.up('Tab');
    if (size === 2) {
      await page.keyboard.down('l');
      // Both enemies cross the forward selection cone before the merge.
      await advance(page, 22);
      const selected = page.locator('#airLockMarker[data-target]');
      const first = await selected.getAttribute('data-target');
      assert.ok(first?.startsWith('practice-blue-'));
      await page.keyboard.press('t');
      await advance(page, 1);
      const next = await selected.getAttribute('data-target');
      assert.ok(next?.startsWith('practice-blue-') && next !== first, 'active switch selects the other enemy');
      await page.keyboard.up('l');
    }
    await page.keyboard.press('Escape');
    await changeDifficulty(menu).click();
    await picker.locator('[data-duel-level="ace"]').click();
    await advance(page, 2);
    assert.match(await difficultyRead(page), new RegExp(size + ' 对 ' + size + '.*王牌'));
    for (let i = 0; i < 36 && !await results.count(); i++) await advance(page, 110);
    assert.ok(await results.count(), `${size}v${size} did not finish. Score ${await page.locator('#clubScore').textContent()}`);
    assert.equal(await results.locator('tbody tr').count(), size * 2);
    assert.match(await results.locator('#clubPanelStatus').textContent(), new RegExp(size + ' 对 ' + size + '.*王牌'));
    await page.screenshot({ path: resolve(output, `人机-${size}对${size}-结算.png`) });
    await replay.click();
    await advance(page, 3);
    assert.match(await difficultyRead(page), new RegExp(size + ' 对 ' + size + '.*王牌'));
  }

  const phone = await load({ width: 320, height: 568 }, true);
  await lesson(phone).tap();
  for (const option of await phone.locator('#duelLevelOptions button').all()) {
    assert.ok(await option.evaluate(button => {
      const { x, y, width, height } = button.getBoundingClientRect();
      return width >= 44 && height >= 44 && x >= 0 && x + width <= innerWidth &&
        button.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    }), 'difficulty choices fit the 320px touch layout');
  }
  await advance(phone, 2, true);
  await phone.screenshot({ path: resolve(output, '一对一-难度-小屏.png') });
  await phone.setViewportSize({ width: 844, height: 390 });
  await level(phone, 'ace').tap();
  await phone.locator('body.club-practice').waitFor({ state: 'attached' });
  await advance(phone, 2, true);
  assert.match(await difficultyRead(phone), /王牌/);
  await assertTouchControls(phone);
  const lock = phone.locator('#clubCombatControls [data-hud="lock"]');
  await lock.tap();
  const fire = phone.locator('#missileFire');
  await fire.tap();
  await fire.tap();
  await phone.locator('#clubCombatControls [data-hud="flare"]').tap();
  await advance(phone, 1);
  await expectAmmo(phone, 0, 2);
  await advance(phone, 29);
  assert.equal(await lock.getAttribute('aria-pressed'), 'true');
  await phone.locator('#toolsMenu summary').tap();
  await phone.locator('#clubLobby').tap();
  await phone.locator('#clubPanel:modal').getByRole('button', { name: '重开练习' }).tap();
  await advance(phone, 2, true);
  assert.match(await phone.locator('#clubScore').textContent(), /你 0.*0 教练机/);
  assert.match(await difficultyRead(phone), /王牌/);
  await phone.screenshot({ path: resolve(output, '一对一-触屏.png') });
  await phone.locator('#toolsMenu summary').tap();
  await phone.locator('#clubLobby').tap();
  await changeDifficulty(phone.locator('#clubPanel:modal')).tap();
  const phonePicker = phone.locator('#clubPanel:modal[data-view="duel-difficulty"]');
  assert.ok(await focused(phonePicker.locator('[data-duel-level="ace"]')));
  await phone.screenshot({ path: resolve(output, '一对一-暂停换难度.png'), animations: 'disabled' });
  await phonePicker.locator('[data-duel-level="beginner"]').tap();
  await advance(phone, 2);
  assert.match(await difficultyRead(phone), /入门/);
  assert.deepEqual(sockets, [], 'solo practice makes no room connection');
  assert.deepEqual(errors, []);
  console.log('PASS 1v1, 2v2 and 5v5 formation, team scoring, active lock switching, results, restart, touch, gamepad and ammunition');
} finally {
  await browser?.close();
  await server.close();
}

async function assertTouchControls(phone) {
  const brake = phone.locator('#runwayBrake');
  assert.equal(await phone.locator('#bail').isVisible(), false);
  assert.equal(await phone.locator('#stuntToggle').isVisible(), false);
  assert.equal(await brake.isVisible(), false);
  await phone.locator('#toolsMenu summary').tap();
  await phone.locator('#clubLobby').tap();
  await phone.locator('[data-action="match-stunts"]').tap();
  await phone.locator('#stuntWheel:modal').waitFor();
  await phone.locator('#wheelClose').tap();
  await phone.locator('#toolsMenu summary').tap();
  await phone.locator('#clubLobby').tap();
  await phone.locator('[data-action="match-brake"]').tap();
  await phone.locator('#clubPanelClose').tap();
  await phone.evaluate(() => window.advancePractice(2, true));
  const box = await brake.boundingBox();
  assert.ok(box && box.width >= 44 && box.height >= 44);
  assert.ok(await brake.evaluate(button => {
    const box = button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }));
}
