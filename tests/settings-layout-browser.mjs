import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const output = resolve(process.env.DUDU_TEST_EVIDENCE || 'test-results/v14/flight-polish/settings');
await mkdir(output, { recursive: true });
const host = '127.0.0.1';
const vite = await createServer({ server: { host, port: 0 }, logLevel: 'error' });
await vite.listen();
const url = `http://${host}:${vite.httpServer.address().port}/`;
const browser = await launchBrowser();
const errors = [];

try {
  for (const [name, width, height, mobile] of [
    ['desktop', 1440, 900, false], ['portrait-550', 550, 1094, true],
    ['portrait-390', 390, 844, true], ['landscape-844', 844, 390, true], ['portrait-320', 320, 680, true],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: mobile,
      isMobile: mobile, reducedMotion: 'reduce' });
    page.on('pageerror', error => errors.push(error.message));
    if (!mobile) await page.addInitScript(() => {
      window.settingsPad = { index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
      Object.defineProperty(navigator, 'getGamepads', { value: () => [window.settingsPad] });
    });
    await page.goto(url);
    await page.locator('#launchScreen').waitFor({ state: 'detached' });
    const pick = locator => mobile ? locator.tap() : locator.click();
    await pick(page.locator('#clubHome [data-route=settings]'));
    const settings = page.locator('#clubSettings');
    await settings.waitFor();
    const rail = settings.getByRole('tablist', { name: '设置分类' });
    const selector = title => rail.getByRole('tab', { name: title, exact: true });
    const screenshot = section => page.screenshot({ path: resolve(output, `${name}-${section}.png`) });
    const groups = await rail.getByRole('tab').allTextContents();
    assert.deepEqual(groups, ['外观','画面','操控','音量', ...(mobile ? ['触控布局'] : [])]);
    let optionSize;
    for (const group of [...['外观', '画面', '操控', '音量'], ...(mobile ? ['触控布局'] : [])]) {
      await pick(selector(group));
      const sizing = await settings.locator('.settingsGroups').evaluate(pane => {
        const center = node => {
          const r = node.getBoundingClientRect();
          return r.top + r.height / 2;
        };
        const active = pane.querySelector(':scope > :not([hidden])');
        const rows = [...active.querySelectorAll('.settingRow')].map(row => ({
          key: row.querySelector('input,select').id,
          gaps: [...row.children].map(child => Math.abs(center(child) - center(row))),
        }));
        const fonts = [...active.querySelectorAll('.settingRowTitle,.settingRowValue,.bindingRow>span,.bindingRow>button')]
          .map(node=>getComputedStyle(node).fontSize);
        const reference = active.querySelector('label[for=lightingSelect]');
        return { widths: [pane.clientWidth, pane.scrollWidth], rows, fonts,
          reference:reference && getComputedStyle(reference).fontSize };
      });
      assert.equal(sizing.widths[0], sizing.widths[1], `${name} ${group}`);
      for (const row of sizing.rows) assert.ok(row.gaps.every(gap => gap <= 1), JSON.stringify({ name, group, row }));
      if (sizing.reference) optionSize = sizing.reference;
      if (group === '操控' || group === '音量') assert.deepEqual([...new Set(sizing.fonts)], [optionSize], group);
      if (group === '操控') await screenshot('controls');
      if (group === '音量') await screenshot('audio');
    }

    await pick(selector('外观'));
    const sample = settings.locator('#typePreview strong');
    const readStyle = node => {
      const style=getComputedStyle(node);
      return {size:parseFloat(style.fontSize),family:style.fontFamily,spacing:style.letterSpacing};
    };
    const original = await sample.evaluate(readStyle);
    await settings.getByLabel('字体',{exact:true}).selectOption('serif');
    await settings.getByLabel('字号',{exact:true}).press('End');
    await settings.getByLabel('字间距',{exact:true}).press('End');
    const enlarged = await sample.evaluate(readStyle);
    assert.ok(Math.abs(enlarged.size - original.size*1.3)<.05);
    assert.match(enlarged.family,/SimSun/);
    assert.equal(enlarged.spacing,'2px');
    assert.ok(await settings.locator('#prefs-appearance').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
    await screenshot('typography');
    await page.reload();
    await page.locator('#launchScreen').waitFor({state:'detached'});
    const homeStyle = await page.locator('#clubHome [data-route=solo]').evaluate(readStyle);
    assert.equal(homeStyle.spacing,'2px');
    assert.match(homeStyle.family,/SimSun/);
    await pick(page.locator('#clubHome [data-route=settings]'));
    assert.deepEqual(await sample.evaluate(readStyle),enlarged);
    await settings.getByLabel('字体',{exact:true}).selectOption('mono');
    assert.match((await sample.evaluate(readStyle)).family,/Consolas/);
    await pick(settings.locator('#settingsReset'));
    assert.deepEqual(await sample.evaluate(readStyle),original);
    if (mobile) await pick(selector('操控'));
    else {
      await selector('画面').focus();
      await page.keyboard.press('ArrowDown');
    }
    assert.equal(await selector('操控').getAttribute('aria-selected'), 'true');
    const mapping = settings.locator('#inputBindingSettings');
    assert.equal(await mapping.locator('.bindingCard [role=tab]').count(), 2);
    assert.equal(await page.locator('dialog[open]').count(), 2, 'settings remains on top of the home dialog without a third dialog');
    const tab = device => mapping.getByRole('tab', { name: device, exact: true });
    const key = mapping.locator('[data-binding=KeyG]');
    await tab('键盘').scrollIntoViewIfNeeded();
    const checkActionBar = () => settings.locator('.bindingActions').evaluate(bar => {
      const area = bar.closest('#clubSettings').getBoundingClientRect();
      const rectangle = bar.getBoundingClientRect();
      return rectangle.bottom <= area.bottom + 1 && rectangle.top >= area.top - 1;
    });
    assert.equal(await checkActionBar(), true, name);
    await screenshot('keyboard');
    if (mobile) await pick(tab('手柄'));
    else {
      await tab('键盘').focus();
      await page.keyboard.press('ArrowRight');
    }
    assert.equal(await tab('手柄').getAttribute('aria-selected'), 'true');
    await mapping.getByRole('heading', { name: '手柄摇杆' }).waitFor({ state: 'attached' });
    await screenshot('gamepad');

    if (!mobile) {
      await tab('键盘').click();
      await key.click();
      await page.keyboard.press('u');
      assert.equal(await key.textContent(), 'U');
      await screenshot('unsaved');
      await settings.getByRole('button', { name: '取消更改' }).click();
      assert.equal(await key.textContent(), 'G');
      await key.click();
      await page.keyboard.press('u');
      await selector('音量').click();
      await settings.getByText('未保存的键位更改已取消。').waitFor();
      await selector('操控').click();
      assert.equal(await key.textContent(), 'G');
      await key.click();
      await page.keyboard.press('Escape');
      await settings.getByText('已取消捕获。').waitFor();
      await key.click();
      await page.keyboard.press('u');
      await settings.getByRole('button', { name: '关闭设置' }).click();
      await page.locator('#clubHome [data-route=settings]').click();
      await settings.getByText('未保存的键位更改已取消。').waitFor();
      await selector('操控').click();
      assert.equal(await key.textContent(), 'G');
      await tab('键盘').focus();
      const pressPad = async (index, complete) => {
        await page.evaluate(index => { settingsPad.buttons[index] = { pressed: true, value: 1 }; }, index);
        await complete();
        await page.evaluate(index => { settingsPad.buttons[index] = { pressed: false, value: 0 }; }, index);
      };
      await pressPad(15, () => page.waitForFunction(() => document.activeElement.id === 'bind-tab-gamepad'));
      await pressPad(0, () => mapping.locator('#bind-tab-gamepad[aria-selected=true]').waitFor());
      await pressPad(1, () => settings.waitFor({ state: 'hidden' }));
    }
    await page.close();
  }
  assert.deepEqual(errors, []);
  console.log('PASS settings layout, control alignment, inline input mappings and draft discard at five sizes.');
} finally {
  await browser.close();
  await vite.close();
}
