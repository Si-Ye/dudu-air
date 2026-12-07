import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test } from 'node:test';
import { MAP_WIDTH } from '../src/club/shared/world.js';

const connectionPath = new URL('../src/club/client/connection.js', import.meta.url);
const timelinePath = new URL('../src/club/client/timeline.js', import.meta.url);

test('HTTPS invites reject insecure endpoints and keep room secrets outside the URL', async () => {
  assert.equal(existsSync(connectionPath), true, 'the V13 connection module must exist');
  const { inviteUrl, readInvite, resolveEndpoint } = await import(connectionPath);
  const page = 'https://pilot.example/games/dudu/?old=1#old';
  assert.throws(() => resolveEndpoint('ws://192.168.1.55:8080/ws', page), /WSS/);
  assert.throws(() => resolveEndpoint('wss://pilot:secret@flight.example/ws', page), /凭据/);
  assert.equal(resolveEndpoint('http://192.168.1.55:8080', 'http://192.168.1.55:8080'), 'ws://192.168.1.55:8080/ws');
  const url = inviteUrl(page, 'wss://flight.example/ws', 'ABC390');
  assert.deepEqual(readInvite(url), { endpoint: 'wss://flight.example/ws', roomId: 'ABC390' });
  assert.equal(new URL(url).pathname, '/games/dudu/');
  assert.equal(new URL(url).hash, '');
  assert.deepEqual([...new URL(url).searchParams.keys()], ['club', 'room']);
});

test('LAN invitations work from static and offline play pages', async () => {
  assert.equal(existsSync(connectionPath), true, 'the V13 connection module must exist');
  const { inviteUrl, readInvite } = await import(connectionPath);
  const url = inviteUrl('file:///C:/games/dudu-flight-v13.html', 'ws://192.168.1.55:8080/ws', 'ABC390');
  assert.equal(new URL(url).origin, 'http://192.168.1.55:8080');
  assert.deepEqual(readInvite(url), { endpoint: 'ws://192.168.1.55:8080/ws', roomId: 'ABC390' });
});

test('offline public invites send the room code to the configured static game page', async () => {
  const { inviteUrl, readInvite } = await import(connectionPath);
  const url = inviteUrl('file:///C:/games/dudu-flight-v13.html', 'wss://flight.example/v13/ws', 'ABC390',
    { mode: 'public', publicPage: 'https://example.test/v13-preview/?ignore=1#old' });
  assert.equal(new URL(url).origin + new URL(url).pathname, 'https://example.test/v13-preview/');
  assert.deepEqual(readInvite(url), { endpoint: 'wss://flight.example/v13/ws', roomId: 'ABC390' });
  assert.equal(new URL(url).hash, '');
  assert.equal(new URL(url).searchParams.has('ignore'), false);
  const defaultUrl = inviteUrl('file:///C:/games/dudu-flight-v15.html', 'wss://flight.example/v15/ws', 'ABC390');
  assert.equal(new URL(defaultUrl).origin + new URL(defaultUrl).pathname, 'https://si-ye.github.io/dudu-air/v15/');
});

test('the configured secure Pages origin never defaults LAN mode to an own-origin socket', async () => {
  const { defaultLanEndpoint } = await import(connectionPath);
  assert.equal(typeof defaultLanEndpoint, 'function');
  const entry = 'https://play.example/v13-preview/';
  assert.equal(defaultLanEndpoint(`${entry}index.html?room=ABC390`, entry), '');
  assert.equal(defaultLanEndpoint('https://someone.github.io/game/', entry), '');
  assert.equal(defaultLanEndpoint('http://192.168.1.55:8080/', entry), 'ws://192.168.1.55:8080/ws');
  assert.equal(defaultLanEndpoint('https://lan.example:8443/', entry), 'wss://lan.example:8443/ws');
  assert.equal(defaultLanEndpoint('file:///C:/games/dudu.html', entry), '');
});

test('a configured same-origin secure endpoint is public, while LAN navigation keeps a valid room locator', async () => {
  const { connectionModeFor, entryUrl, readInvite } = await import(connectionPath);
  assert.equal(typeof connectionModeFor, 'function');
  const preview = 'https://play.example/v13-preview/';
  const endpoint = 'wss://play.example/v13-preview/ws';
  assert.equal(connectionModeFor(endpoint, preview, endpoint), 'public');
  assert.equal(connectionModeFor('wss://lan.example:8443/ws', 'https://lan.example:8443/', endpoint), 'lan');
  const url = entryUrl('http://192.168.1.55:8080/play/?room=FOO123', '', 'ABC390');
  assert.equal(new URL(url).pathname, '/play/');
  assert.deepEqual(readInvite(url), { endpoint: '', roomId: 'ABC390' });
  assert.throws(() => entryUrl('javascript:alert(1)', '', ''), /游戏地址/);
});

test('invitations auto-connect only to the configured public socket or the LAN page socket', async () => {
  const { trustedInviteEndpoint } = await import(connectionPath);
  const page = 'https://play.example/v14/';
  const server = 'wss://flight.example/v13/ws';
  assert.equal(trustedInviteEndpoint(server, page, page, server), true);
  assert.equal(trustedInviteEndpoint('wss://flight.example/other', page, page, server), false);
  assert.equal(trustedInviteEndpoint('wss://play.example/ws', page, page, server), false);
  assert.equal(trustedInviteEndpoint('ws://127.0.0.1:8080/ws', 'http://127.0.0.1:8080/', page, server), true);
  assert.equal(trustedInviteEndpoint('ws://127.0.0.1:8081/ws', 'http://127.0.0.1:8080/', page, server), false);
  assert.equal(trustedInviteEndpoint(server, 'file:///C:/flight.html', page, server), false);
});

test('remote flight interpolation takes the short path across the map seam', async () => {
  assert.equal(existsSync(timelinePath), true, 'the V13 flight timeline must exist');
  const { FlightTimeline } = await import(timelinePath);
  const timeline = new FlightTimeline();
  const edge = MAP_WIDTH / 2;
  const player = { id: 'peer', lifeId: 1, alive: true, x: edge - 1, y: 15, z: 0, q: [0, 0, 0, 1], vx: 20, vy: 0, vz: 0 };
  timeline.add({ tick: 10, players: [player], projectiles: [] }, 1000);
  timeline.add({ tick: 13, players: [{ ...player, x: 1 - edge }], projectiles: [] }, 1100);
  assert.ok(Math.abs(timeline.sample(1150).players[0].x) > edge - .05);
  timeline.add({ tick: 12, players: [{ ...player, x: 50 }], projectiles: [] }, 1105);
  assert.equal(timeline.latest.tick, 13);
});

test('remote respawns snap to the new life, with bounded late-packet extrapolation', async () => {
  assert.equal(existsSync(timelinePath), true, 'the V13 flight timeline must exist');
  const { FlightTimeline } = await import(timelinePath);
  const timeline = new FlightTimeline();
  const player = { id: 'peer', lifeId: 1, alive: false, x: 10, y: 15, z: 0, q: [0, 0, 0, 1], vx: 20, vy: 0, vz: 0 };
  timeline.add({ tick: 10, players: [player], projectiles: [] }, 1000);
  timeline.add({ tick: 13, players: [{ ...player, lifeId: 2, alive: true, x: 100 }], projectiles: [] }, 1100);
  assert.equal(timeline.sample(1150).players[0].x, 100);
  assert.equal(timeline.sample(2300).players[0].x, 102);
});
