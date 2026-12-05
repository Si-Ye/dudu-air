import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_APPEARANCE, LIVERIES, THEMES, WARDROBE, normalizeAppearance, normalizeLiveryId, normalizePilotName } from '../src/club/personal/catalog.js';
import { createPilotProfileStore, PILOT_PROFILE_KEY } from '../src/club/personal/profile.js';

function browserStorage(entries = []) {
  const records = new Map(entries);
  return { getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value) };
}

test('both endpoints accept safe visible Unicode names and reject invalid input', () => {
  assert.equal(normalizePilotName('  Ｄｕｄｕ 小鸭 🐣  '), 'Dudu 小鸭 🐣');
  assert.equal(normalizePilotName('e\u0301'), 'é');
  assert.equal(normalizePilotName('鸭'.repeat(20)), '鸭'.repeat(20));
  for (const name of ['   ', '<img src=x>', '鸭\u202e', 'a\nb', '\ud800', '\u0301', '鸭'.repeat(21)]) {
    assert.equal(normalizePilotName(name), '', JSON.stringify(name));
  }
});

test('appearance falls back per slot and all six complete themes use catalog IDs', () => {
  assert.deepEqual(normalizeAppearance({ skin: 'wrong', hat: 'https://invalid', shoes: 'trail' }), { ...DEFAULT_APPEARANCE, shoes: 'trail' });
  assert.equal(normalizeLiveryId('https://invalid'), 'classic');
  const counts = { skin: 8, hat: 7, accessory: 9, top: 7, pants: 6, shoes: 6, socks: 6 };
  for (const [slot, count] of Object.entries(counts)) assert.equal(WARDROBE[slot].length, count, slot);
  assert.equal(LIVERIES.length, 6);
  for (const theme of THEMES) assert.deepEqual(normalizeAppearance(theme.appearance), theme.appearance);
  assert.equal(THEMES.length, 6);
});

test('skip, rename and saved equipment survive reload and preserve legacy data', () => {
  const storage = browserStorage([['dudu-v12-photo-back', 'example'], ['dudu-quality', 'high']]);
  const first = createPilotProfileStore(storage);
  assert.equal(first.get().onboarded, false);
  first.update({ onboarded: true });
  const returning = createPilotProfileStore(storage);
  assert.equal(returning.get().onboarded, true);
  assert.equal(returning.get().name, '');
  assert.equal(returning.setName(' '), false);
  assert.equal(returning.setName('  小嘟  '), true);
  returning.update({ appearance: { hat: 'aviator' }, liveryId: 'seabreeze', controls: { deadzone: 0.2 }, audio: { master: 0.6 }, password: 'never' });
  returning.update({ audio: { ui: 0.5 } });
  const reloaded = createPilotProfileStore(storage).get();
  assert.equal(reloaded.name, '小嘟');
  assert.equal(reloaded.liveryId, 'seabreeze');
  assert.equal(reloaded.appearance.hat, 'aviator');
  assert.deepEqual(reloaded.audio, { master: 0.6, ui: 0.5 });
  assert.deepEqual(reloaded.controls, { deadzone: 0.2 });
  assert.equal(reloaded.schemaVersion, 1);
  assert.equal(JSON.parse(storage.getItem(PILOT_PROFILE_KEY)).password, undefined);
  assert.equal(storage.getItem('dudu-v12-photo-back'), 'example');
  assert.equal(storage.getItem('dudu-quality'), 'high');
});

test('malformed and inaccessible storage fall back to a usable profile', () => {
  const broken = createPilotProfileStore(browserStorage([[PILOT_PROFILE_KEY, 'invalid']]));
  assert.equal(broken.status(), 'invalid');
  assert.equal(broken.get().name, '');
  assert.equal(broken.setName('新飞行员'), true);
  assert.equal(broken.status(), 'saved');
  const privateMode = createPilotProfileStore({
    getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); },
  });
  assert.equal(privateMode.setName('小嘟'), true);
  assert.equal(privateMode.get().name, '小嘟');
  assert.equal(privateMode.status(), 'unavailable');
});

test('saving from a stale tab merges current storage and resetting settings preserves the latest identity', () => {
  const storage = browserStorage();
  const first = createPilotProfileStore(storage);
  const second = createPilotProfileStore(storage);
  first.setName('小嘟');
  first.update({ audio: { master: 0.6 }, appearance: { hat: 'aviator' } });
  second.update({ audio: { ui: 0.5 }, controls: { deadzone: 0.2 } });
  assert.deepEqual(second.get().audio, { master: 0.6, ui: 0.5 });
  first.setName('领航员');
  second.resetSettings();
  assert.equal(second.get().name, '领航员');
  assert.equal(second.get().appearance.hat, 'aviator');
  assert.deepEqual(second.get().audio, {});
  assert.deepEqual(second.get().controls, {});
});

test('saving in an open tab preserves a profile upgraded in another tab', () => {
  const storage = browserStorage();
  const old = createPilotProfileStore(storage);
  const next = JSON.stringify({ schemaVersion: 2, name: '未来飞行员', extra: 'keep' });
  storage.setItem(PILOT_PROFILE_KEY, next);
  old.update({ audio: { master: 0.6 } });
  assert.equal(old.status(), 'future');
  assert.equal(old.get().audio.master, 0.6);
  assert.equal(storage.getItem(PILOT_PROFILE_KEY), next);
});

test('profile reads, update results and each listener get independent nested snapshots', () => {
  const storage = browserStorage();
  const store = createPilotProfileStore(storage);
  const patch = {
    appearance: { hat: 'aviator' }, controls: { deadzone: .2 }, audio: { master: .6 },
    touchLayouts: { portrait: { joystick: { x: .2, opacity: .8 } }, landscape: { boost: { scale: 1.2 } } },
  };
  function mutate(record) {
    record.appearance.hat = 'none';
    record.controls.deadzone = .4;
    record.audio.master = .1;
    record.touchLayouts.portrait.joystick.x = .9;
    delete record.touchLayouts.landscape.boost;
  }
  store.subscribe(mutate);
  let observed;
  store.subscribe((record, status) => { observed = { record, status }; });
  const result = store.update(patch);
  const fromStorage = createPilotProfileStore(storage).get();
  assert.equal(observed.status, 'saved');
  assert.deepEqual(observed.record, fromStorage);
  assert.deepEqual(result, fromStorage);
  assert.equal(fromStorage.touchLayouts.portrait.joystick.x, .2);
  mutate(patch);
  mutate(result);
  mutate(observed.record);
  mutate(store.get());
  assert.deepEqual(store.get(), fromStorage);
});
