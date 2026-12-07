import { normalizeAppearance, normalizeLiveryId, normalizePilotName } from '../src/club/personal/catalog.js';
import { NEUTRAL_INPUT } from '../src/club/shared/flight.js';
import { MAX_ROOM_CAPACITY, PROTOCOL_VERSION, ROOM_CODE, WORLD_VERSION } from '../src/club/shared/protocol.js';
import { TEAM_WEAPON_CAPACITY } from '../src/club/shared/weapons.js';
import { ZONES } from '../src/club/shared/world.js';

export class RequestError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function requireValue(condition, code, message) {
  if (!condition) throw new RequestError(code, message);
}

const fieldsByType = Object.fromEntries(Object.entries({
  list: [], create: ['name', 'profile', 'settings', 'worldVersion'], join: ['roomId', 'profile', 'password', 'worldVersion'],
  resume: ['roomId', 'token', 'worldVersion'], ready: ['ready'], team: ['team'], update: ['settings'],
  kick: ['playerId'], transfer: ['playerId'], start: [], return: ['roundId'], leave: [],
  input: ['seq', 'nextTarget', ...Object.keys(NEUTRAL_INPUT)], ping: ['time', 'rtt'],
}).map(([type, fields]) => [type, new Set(['v', 'type', 'requestId', ...fields])]));

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const knownFields = (object, fields) => record(object) && Object.keys(object).every(key => fields.includes(key));
const inputDefaults = Object.entries(NEUTRAL_INPUT);
const boundedInteger = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
const boundedNumber = (value, min, max) => Number.isFinite(value) && value >= min && value <= max;
const safeText = (value, max) => typeof value === 'string' && value.length <= max && !/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value);

export function requestIdOf(data) {
  if (typeof data?.requestId === 'string' && /^[\w.-]{1,64}$/.test(data.requestId)) return data.requestId;
  if (boundedInteger(data?.requestId, 0, Number.MAX_SAFE_INTEGER)) return data.requestId;
}

export function validateRequest(data) {
  requireValue(record(data) && typeof data.type === 'string', 'invalid-message', 'Expected a request object.');
  requireValue(data.v === PROTOCOL_VERSION, 'version', 'This server uses Dudu Air V13.');
  const fields = Object.hasOwn(fieldsByType, data.type) && fieldsByType[data.type];
  requireValue(fields && Object.keys(data).every(key => fields.has(key)) &&
    (!Object.hasOwn(data, 'requestId') || requestIdOf(data) !== undefined), 'invalid-message', 'Unexpected request fields.');
  if (fields.has('worldVersion')) {
    requireValue(data.worldVersion === WORLD_VERSION, 'world-version', '服务器与当前游戏的地图版本不同。请从对应版本的游戏入口重新连接。');
  }
  if (data.type === 'input') return validateInput(data);
  if (data.type === 'ping') {
    requireValue(boundedNumber(data.time, 0, Number.MAX_SAFE_INTEGER) &&
      (data.rtt === undefined || boundedNumber(data.rtt, 0, 10_000)), 'invalid-message', 'Invalid heartbeat.');
  }
  if (data.type === 'join' || data.type === 'resume') {
    requireValue(typeof data.roomId === 'string' && ROOM_CODE.test(data.roomId.trim().toUpperCase()),
      'room-not-found', 'Room code is invalid.');
    data.roomId = data.roomId.trim().toUpperCase();
  }
  if (data.type === 'join') requireValue(data.password === undefined || safeText(data.password, 64), 'bad-password', 'Invalid password.');
  if (data.type === 'resume') {
    requireValue(typeof data.token === 'string' && /^[\w-]{43}$/.test(data.token), 'resume-invalid', 'Reconnection has expired.');
  }
  if (data.type === 'ready') requireValue(typeof data.ready === 'boolean', 'invalid-message', 'Invalid ready state.');
  if (data.type === 'return') requireValue(data.roundId === undefined || boundedInteger(data.roundId, 1, Number.MAX_SAFE_INTEGER),
    'invalid-message', 'Invalid round ID.');
  if (data.type === 'team') requireValue(['red', 'blue'].includes(data.team), 'invalid-message', 'Unknown team.');
  if (data.type === 'kick' || data.type === 'transfer') {
    requireValue(typeof data.playerId === 'string' && /^[a-f0-9-]{36}$/.test(data.playerId), 'invalid-message', 'Invalid player ID.');
  }
  return data;
}

function validateInput(data) {
  requireValue(boundedInteger(data.seq, 1, Number.MAX_SAFE_INTEGER), 'invalid-message', 'Invalid input sequence.');
  for (const axis of ['roll', 'pitch', 'yaw']) {
    requireValue(data[axis] === undefined || boundedNumber(data[axis], -1, 1), 'invalid-message', 'Input axis out of range.');
  }
  for (const action of ['boost', 'brake', 'gun', 'lock', 'nextTarget']) {
    requireValue(data[action] === undefined || typeof data[action] === 'boolean', 'invalid-message', 'Invalid action.');
  }
  for (const [action, max] of Object.entries(TEAM_WEAPON_CAPACITY)) {
    const value = data[action];
    requireValue(value === undefined || typeof value === 'boolean' || boundedInteger(value, 0, max),
      'invalid-message', 'Invalid weapon input.');
  }
  requireValue(data.stunt === undefined || data.stunt === null || boundedInteger(data.stunt, 0, 5), 'invalid-message', 'Unknown stunt.');
  const input = {};
  for (const [key, fallback] of inputDefaults) input[key] = data[key] ?? fallback;
  if (data.nextTarget) input.nextTarget = true;
  return { ...data, input };
}

export function validateProfile(value) {
  requireValue(knownFields(value, ['name', 'appearance', 'livery']) &&
    (value.appearance === undefined || knownFields(value.appearance, ['skin', 'hat', 'accessory', 'top', 'pants', 'shoes', 'socks'])) &&
    Object.values(value.appearance ?? {}).every(id => typeof id === 'string' && id.length <= 40) &&
    (value.livery === undefined || (typeof value.livery === 'string' && value.livery.length <= 40)),
  'invalid-profile', 'Invalid pilot profile.');
  const name = normalizePilotName(value.name);
  requireValue(name, 'invalid-profile', 'Enter a valid pilot name of 1–20 visible characters.');
  return { name, appearance: normalizeAppearance(value.appearance), livery: normalizeLiveryId(value.livery) };
}

export function roomName(value) {
  requireValue(typeof value === 'string' && value.length <= 120 && !/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(value),
    'invalid-settings', 'Room name is invalid.');
  const name = value.normalize('NFKC').trim();
  requireValue(name && [...name].length <= 32 && !/[<>\p{Cc}\p{Cf}\p{Cs}]/u.test(name),
    'invalid-settings', 'Room name must contain 1–32 characters.');
  return name;
}

const defaults = Object.freeze({
  private: false, capacity: 8, mode: 'team', zone: 'coast', duration: 600, killTarget: 20, showWeapons: true, allowLateJoin: false,
});

export function validateSettings(value = {}, current = defaults, hasPassword = false) {
  requireValue(knownFields(value, [...Object.keys(defaults), 'password']), 'invalid-settings', 'Unknown room setting.');
  const { password, ...incoming } = value;
  requireValue(password === undefined || safeText(password, 64), 'invalid-settings', 'Invalid password format.');
  const settings = { ...current, ...incoming };
  requireValue(
    typeof settings.private === 'boolean' && typeof settings.showWeapons === 'boolean' && typeof settings.allowLateJoin === 'boolean' &&
    boundedInteger(settings.capacity, 2, MAX_ROOM_CAPACITY) && (settings.duration === 0 || boundedInteger(settings.duration, 60, 1800)) &&
    boundedInteger(settings.killTarget, 1, 100) && ['team', 'free'].includes(settings.mode) &&
    typeof settings.zone === 'string' && Object.hasOwn(ZONES, settings.zone),
  'invalid-settings', 'Room capacity, mode, zone or match limits are invalid.');
  if (settings.private) {
    requireValue((password === undefined && hasPassword) || (safeText(password, 64) && password === password.trim() && password.length >= 4),
      'invalid-settings', 'A private room requires a password of 4–64 characters.');
  }
  return { settings, password: settings.private ? password : undefined };
}
