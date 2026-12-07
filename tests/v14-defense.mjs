import assert from 'node:assert/strict';
import test from 'node:test';
import { Rooms } from '../server/rooms.mjs';
import { validateProfile, validateRequest, validateSettings } from '../server/validation.mjs';
import { PROTOCOL_VERSION } from '../src/club/shared/protocol.js';
import { createPilotProfileStore, PILOT_PROFILE_KEY } from '../src/club/personal/profile.js';
import { clubRequest } from './helpers/club-wire.mjs';

test('room validators bound ordinary inputs and an invited member cannot edit room rules', () => {
  assert.throws(() => validateRequest({ v: PROTOCOL_VERSION, type: 'input', seq: 1, pitch: 1.01 }), { code: 'invalid-message' });
  assert.throws(() => validateRequest(clubRequest('input', { seq: 1, nextTarget: 'yes' })), { code: 'invalid-message' });
  assert.equal(validateRequest(clubRequest('input', { seq: 1, nextTarget: true })).input.nextTarget, true);
  assert.equal(validateSettings({ capacity: 10 }).settings.capacity, 10);
  assert.throws(() => validateSettings({ capacity: 11 }), { code: 'invalid-settings' });
  assert.throws(() => validateProfile({ name: '' }), { code: 'invalid-profile' });
  const messages = [];
  const rooms = new Rooms({ countdownMs: 500, maxRooms: 2, reconnectMs: 30_000, send: (to, message) => {
    messages.push({ to, message: typeof message === 'string' ? JSON.parse(message) : message });
  } });
  const host = {}, guest = {};
  let sequence = 0;
  function request(peer, type, fields = {}) {
    const requestId = String(++sequence);
    rooms.handle(peer, clubRequest(type, { requestId, ...fields }), 1000);
    return messages.findLast(entry => entry.to === peer && entry.message.requestId === requestId).message;
  }
  const created = request(host, 'create', { name: '本机房间', profile: { name: '虚构房主' }, settings: { capacity: 2 } });
  assert.equal(request(guest, 'join', { roomId: created.roomId, profile: { name: '虚构访客' } }).room.settings.capacity, 2);
  assert.equal(request(guest, 'update', { settings: { capacity: 3 } }).code, 'host-only');
  assert.equal(request(guest, 'start').code, 'host-only');
  assert.equal(request(host, 'update', { settings: { capacity: 3 } }).room.settings.capacity, 3);
});

test('preference reset preserves identity and storage failures allow in-memory flight preferences', () => {
  const profile = { schemaVersion: 1, name: '旧飞行员', liveryId: 'mint', controls: { deadzone: null, invertY: true }, audio: { master: 3 } };
  const storage = new Map([[PILOT_PROFILE_KEY, JSON.stringify(profile)]]);
  const store = createPilotProfileStore({ getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) });
  assert.deepEqual(store.get().controls, { invertY: true });
  assert.equal(store.get().audio.master, 1);
  const reset = store.resetSettings();
  assert.equal(reset.name, profile.name);
  assert.equal(reset.liveryId, profile.liveryId);
  assert.deepEqual(reset.controls, {});
  assert.deepEqual(reset.audio, {});

  const blocked = createPilotProfileStore({ getItem() { throw Error('disabled'); }, setItem() { throw Error('disabled'); } });
  assert.equal(blocked.update({ controls: { flightHints: false } }).controls.flightHints, false);
  assert.equal(blocked.status(), 'unavailable');
});

test('future record stays byte-identical on onboarding, settings, livery and reset, including a newer writer', () => {
  const raw = '{ "schemaVersion": 42, "unrecognized": ["unknown",32] }';
  let profile = raw, writes = 0;
  const storage = { getItem: () => profile, setItem: (_, value) => { writes++; profile = value; } };
  const future = createPilotProfileStore(storage);
  assert.equal(future.status(), 'future');
  future.update({ onboarded: true });
  assert.ok(future.setName('单次飞行'));
  assert.equal(future.update({ audio: { master: .25 }, liveryId: 'night' }).audio.master, .25);
  future.resetSettings();
  future.reset();
  assert.equal(writes, 0);
  assert.equal(profile, raw);

  profile = '{"schemaVersion":1,"name":"可继续使用"}';
  const v13 = createPilotProfileStore(storage);
  v13.update({ audio: { master: .45 } });
  assert.equal(JSON.parse(profile).audio.master, .45);
  assert.equal(JSON.parse(profile).name, '可继续使用');
  assert.equal(writes, 1);
  profile = raw;
  v13.setName('另一个标签页');
  assert.equal(v13.status(), 'future');
  assert.equal(writes, 1);
  assert.equal(profile, raw);
});

