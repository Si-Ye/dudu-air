import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { delayProxy } from './helpers/latency-proxy.mjs';
import { clubRequest } from './helpers/club-wire.mjs';
import { WORLD_VERSION } from '../src/club/shared/protocol.js';
import { ZONES, displacement } from '../src/club/shared/world.js';
import { networkInterfaces } from 'node:os';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const version = 13;
const profile = { name: '肥嘟嘟', appearance: {}, livery: 'classic' };
const require = createRequire(new URL('../server/package.json', import.meta.url));

function connect(endpoint, t, Socket = WebSocket, options, legacy = false) {
  const socket = new Socket(endpoint, options);
  const messages = [];
  let requestNumber = 0;
  socket.addEventListener('message', ({ data }) => messages.push(JSON.parse(data)));
  t.after(() => socket.close());
  async function take(predicate, timeout = 2000) {
    const until = performance.now() + timeout;
    do {
      const index = messages.findIndex(predicate);
      if (index > -1) return messages.splice(index, 1)[0];
      await delay(5);
    } while (performance.now() < until);
    assert.fail('Timed out waiting for message. Recent types: ' + messages.slice(-15).map(x => x.type).join(', '));
  }
  function request(type, fields = {}) {
    const requestId = String(++requestNumber);
    socket.send(JSON.stringify(clubRequest(type, { requestId, ...fields }, legacy)));
    return take(message => message.requestId === requestId);
  }
  return { socket, messages, take, request };
}

async function launch(t, options, host = '127.0.0.1') {
  const { createClubServer } = await import('../server/index.mjs');
  const server = createClubServer(options);
  const address = await server.listen(0, host);
  t.after(() => server.close());
  const base = `http://${host}:${address.port}`;
  const endpoint = `ws://${host}:${address.port}${options?.socketPath ?? '/ws'}`;
  return { base, server, endpoint, address, async client(customEndpoint = endpoint, Socket, socketOptions) {
    const client = connect(customEndpoint, t, Socket, socketOptions);
    const hello = await client.take(m => m.type === 'hello');
    assert.equal(hello.v, version);
    assert.equal(hello.worldVersion, WORLD_VERSION);
    return client;
  } };
}

test('new public game path accepts matching map pilots and reports map incompatibility to legacy seats', async t => {
  const { client } = await launch(t, { socketPath: '/v14/ws', countdownMs: 10 });
  const [host, guest] = await Promise.all([client(), client()]);
  const settings = { zone: 'observatory', mode: 'free' };
  for (const worldVersion of [undefined, WORLD_VERSION - 1]) {
    const rejected = await host.request('create', { worldVersion, settings, profile, name: '星岬天文港联飞' });
    assert.equal(rejected.code, 'world-version');
  }
  const { roomId } = await host.request('create', { settings, profile, name: '星岬天文港联飞' });
  assert.equal((await guest.request('join', { roomId, profile, worldVersion: undefined })).code, 'world-version');
  assert.equal((await guest.request('join', { roomId, profile })).type, 'joined');
  await Promise.all([host, guest].map(pilot => pilot.request('ready', { ready: true })));
  await host.request('start');
  for (const pilot of [host, guest]) {
    const { snapshot } = await pilot.take(message => message.type === 'snapshot');
    assert.equal(snapshot.players.length, 2);
    for (const player of snapshot.players) {
      const offset = displacement({ ...ZONES.observatory, y: 0 }, player);
      assert.ok(Math.hypot(offset.x, offset.z) < ZONES.observatory.radius);
    }
  }
});

test('2 through 10 clients receive legal teams and a racing last seat is atomic', async t => {
  const { client } = await launch(t);
  const pilots = await Promise.all(Array.from({ length: 11 }, () => client()));
  const host = pilots[0];
  assert.equal((await host.request('create', { name: '海风港湾', profile, settings: { capacity: 11 } })).code, 'invalid-settings');
  const { roomId } = await host.request('create', { name: '海风港湾', profile, settings: { capacity: 10 } });
  assert.match(roomId, /^[A-Z0-9]{6}$/);
  for (let i = 1; i < 9; i++) {
    const { type, room } = await pilots[i].request('join', { roomId, profile });
    assert.equal(type, 'joined');
    assert.equal(room.members.length, i + 1);
    assert.ok(Math.abs(room.members.filter(m => m.team === 'red').length - room.members.filter(m => m.team === 'blue').length) <= 1);
    assert.equal(new Set(room.members.map(m => m.name)).size, room.members.length);
  }
  const racers = await Promise.all(pilots.slice(9).map(pilot => pilot.request('join', { roomId, profile })));
  assert.deepEqual(racers.map(m => m.type).sort(), ['error', 'joined']);
  assert.equal(racers.find(m => m.type === 'error').code, 'room-full');
  assert.equal(racers.find(m => m.type === 'joined').room.members.length, 10);
});

test('private invitation, authorization and version checks reject invalid requests', async t => {
  const { client, base } = await launch(t);
  assert.equal((await (await fetch(`${base}/healthz`)).json()).ok, true);
  const [host, guest] = await Promise.all([client(), client()]);
  assert.equal((await host.request('create', { name: '错误配置', profile, settings: { password: 12345 } })).code, 'invalid-settings');
  const { roomId, playerId, room } = await host.request('create', { name: '密码房', profile, settings: { private: true, password: 'test-only' } });
  assert.equal(room.settings.password, undefined);
  assert.deepEqual((await guest.request('list')).rooms, []);
  assert.equal((await guest.request('join', { roomId, password: 'wrong', profile })).code, 'bad-password');
  assert.equal((await guest.request('join', { roomId, password: 'test-only', profile: { name: '  ' } })).code, 'invalid-profile');
  const joined = await guest.request('join', { roomId: roomId.toLowerCase(), password: 'test-only', profile });
  assert.equal(joined.roomId, roomId);
  assert.equal((await guest.request('kick', { playerId })).code, 'host-only');
  assert.equal((await guest.request('start', { v: 12 })).code, 'version');
  assert.equal((await guest.request('input', { seq: 1, hp: 999, x: 1000 })).code, 'invalid-message');
  assert.equal((await guest.request('input', { seq: 1, pitch: 99 })).code, 'invalid-message');
  assert.equal((await guest.request('start', { roomId: 'FORGED' })).code, 'invalid-message');
});

test('waiting members receive a server-measured latency update', async t => {
  const { client } = await launch(t, { heartbeatMs: 70 });
  const [host, guest] = await Promise.all([client(), client()]);
  const { roomId } = await host.request('create', { name: '延迟大厅', profile });
  const { playerId } = await guest.request('join', { roomId, profile });
  await guest.request('ping', { time: Date.now(), rtt: 9999 });
  const { room } = await host.take(m => m.type === 'room' &&
    Number.isFinite(m.room.members.find(member => member.id === playerId)?.ping), 1000);
  const { ping } = room.members.find(member => member.id === playerId);
  assert.ok(ping >= 0 && ping < 9999);
});

test('WebSocket control heartbeat and application heartbeat both preserve the connection', async t => {
  const { WebSocket: NodeSocket } = require('ws');
  const { client } = await launch(t, { heartbeatMs: 100 });
  const pilot = await client(undefined, NodeSocket);
  const payload = Buffer.from('pilot heartbeat');
  const reply = once(pilot.socket, 'pong');
  pilot.socket.ping(payload);
  assert.deepEqual((await reply)[0], payload);
  const start = Date.now();
  assert.equal((await pilot.request('ping', { time: start })).time, start);
});

test('static assets support HEAD and GET and server shutdown closes clients', async t => {
  const staticDir = fileURLToPath(new URL('../assets/audio/', import.meta.url));
  const { base, client, server } = await launch(t, { staticDir });
  const pilot = await client();
  const path = `${base}/manifest.json`;
  const head = await fetch(path, { method: 'HEAD' });
  const get = await fetch(path);
  const body = await get.arrayBuffer();
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(body.byteLength));
  assert.equal(get.status, 200);
  assert.equal(get.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.ok(body.byteLength > 0);
  const closed = new Promise(resolve => pilot.socket.addEventListener('close', resolve, { once: true }));
  await server.close();
  await closed;
  assert.equal(server.stats().clients, 0);
});

test('free flight reconnects with the same spent flare and wing rack, with token rotation', async t => {
  const { client } = await launch(t, { countdownMs: 60 });
  const [host, guest] = await Promise.all([client(), client()]);
  const { roomId } = await host.request('create', { name: '联飞', profile, settings: { mode: 'free' } });
  const { token, playerId } = await guest.request('join', { roomId, profile });
  await host.request('ready', { ready: true });
  await guest.request('ready', { ready: true });
  assert.equal((await host.request('start')).room.phase, 'countdown');
  await guest.take(m => m.type === 'snapshot' && m.snapshot.phase === 'playing');
  guest.socket.send(JSON.stringify({ v: version, type: 'input', seq: 1, flare: true, missile: true }));
  const spent = (await guest.take(m => m.type === 'snapshot' && m.snapshot.players.find(p => p.id === playerId)?.flare === 0)).snapshot;
  guest.socket.close();
  await host.take(m => m.type === 'room' && m.room.members.some(p => p.id === playerId && !p.connected));
  await delay(115);
  const reconnect = await client();
  const joined = await reconnect.request('resume', { roomId, token });
  assert.equal(joined.playerId, playerId);
  assert.notEqual(joined.token, token);
  const player = joined.snapshot.players.find(p => p.id === playerId);
  assert.equal(player.flare, 0);
  assert.deepEqual(player.missileMounts, [false, true]);
  assert.equal(player.nextMissileStation, 'right');
  assert.deepEqual(player.missileMountReadyAt, spent.players.find(p => p.id === playerId).missileMountReadyAt);
  assert.equal(player.lifeId, spent.players.find(p => p.id === playerId).lifeId);
  assert.ok(joined.snapshot.tick > spent.tick);
  assert.notEqual(player.x, spent.players.find(p => p.id === playerId).x);
  const other = await client();
  assert.equal((await other.request('resume', { roomId, token })).code, 'resume-invalid');
});

test('a room transfers hosts, releases expired seats and can launch successive rounds', async t => {
  const { client } = await launch(t, { countdownMs: 80, reconnectMs: 130 });
  const [host, guest, spare] = await Promise.all([client(), client(), client()]);
  const { roomId } = await host.request('create', { name: '周六联飞', profile, settings: { mode: 'free', capacity: 3, allowLateJoin: true } });
  const { playerId, token, room } = await guest.request('join', { roomId, profile });
  assert.ok(room.members.every(member => member.team === null));
  await spare.request('join', { roomId, profile });
  assert.equal((await host.request('start')).code, 'not-ready');
  await Promise.all([host, guest, spare].map(pilot => pilot.request('ready', { ready: true })));
  assert.equal((await host.request('start')).room.phase, 'countdown');
  assert.equal((await host.request('update', { settings: { duration: 180 } })).code, 'phase');
  await host.take(m => m.type === 'snapshot' && m.snapshot.phase === 'playing');
  assert.equal((await host.request('transfer', { playerId })).room.hostId, playerId);
  assert.equal((await host.request('leave')).reason, 'left');
  assert.equal((await guest.request('return')).room.phase, 'waiting');
  const updated = await guest.request('update', { settings: { mode: 'team' } });
  assert.deepEqual(updated.room.members.map(member => member.team), ['red', 'blue']);
  assert.ok(updated.room.members.every(member => !member.ready));
  assert.equal((await spare.request('team', { team: 'red' })).code, 'unbalanced');
  await Promise.all([guest, spare].map(pilot => pilot.request('ready', { ready: true })));
  await guest.request('start');
  await spare.take(m => m.type === 'snapshot' && m.snapshot.phase === 'playing' && m.snapshot.players.every(player => player.team));
  assert.equal((await spare.request('input', { seq: 1, roll: 0.1 })).type, 'ack');
  assert.equal((await spare.request('input', { seq: 1, roll: -0.7 })).code, 'stale-input');
  guest.socket.close();
  await spare.take(m => m.type === 'room' && m.room.hostId !== playerId && m.room.members.some(member => member.id === playerId));
  await spare.take(m => m.type === 'room' && m.room.members.every(member => member.id !== playerId));
  assert.equal((await host.request('resume', { roomId, token })).code, 'resume-invalid');
  assert.equal((await host.request('join', { roomId, profile })).room.members.length, 2);
});

test('malformed, oversized, foreign-browser and excessive messages are rejected', async t => {
  const { client, endpoint } = await launch(t);
  const { WebSocket: NodeSocket } = require('ws');
  const denied = new NodeSocket(endpoint, { origin: 'https://unrelated.invalid' });
  const status = await new Promise((resolve, reject) => {
    denied.once('unexpected-response', (_, response) => { response.resume(); resolve(response.statusCode); });
    denied.once('error', reject);
  });
  denied.terminate();
  assert.equal(status, 403);
  const bad = await client();
  bad.socket.send('{unclosed');
  assert.equal((await bad.take(m => m.type === 'error')).code, 'invalid-message');
  bad.socket.send(new Uint8Array([1, 2, 3]));
  assert.equal((await bad.take(m => m.type === 'error')).code, 'invalid-message');
  const close = socket => new Promise(resolve => socket.addEventListener('close', e => resolve(e.code), { once: true }));
  const tooLarge = close(bad.socket);
  bad.socket.send(' '.repeat(4097));
  assert.equal(await tooLarge, 1009);
  const flood = await client();
  const limited = close(flood.socket);
  for (let i = 0; i < 40; i++) flood.socket.send(JSON.stringify({ v: version, type: 'list' }));
  assert.equal((await flood.take(m => m.type === 'error')).code, 'rate-limited');
  assert.equal(await limited, 1008);
});

test('two independent clients join and fly via a local NIC with an HTTP entry', {
  skip: process.env.DUDU_LAN_E2E !== '1',
}, async t => {
  const localAddress = Object.values(networkInterfaces()).flat().find(record => record.family === 'IPv4' &&
    !record.internal && !record.address.startsWith('169.254.'));
  assert.ok(localAddress, 'This host has no non-loopback IPv4 interface');
  const { base, endpoint, client } = await launch(t, { countdownMs: 70 }, localAddress.address);
  const response = await fetch(base);
  assert.equal(response.status, 200, 'Build dist/pages-v15 before the LAN test');
  const markup = await response.text();
  assert.match(markup, /Dudu Air/);
  assert.match(markup, /name="dudu-local-build" content="15"/);
  const { WebSocket: NodeSocket } = require('ws');
  const [first, second] = await Promise.all([client(endpoint, NodeSocket, { origin: base }), client()]);
  const { roomId } = await first.request('create', { name: '局域网测试', profile, settings: { mode: 'free' } });
  assert.equal((await second.request('join', { roomId, profile })).type, 'joined');
  await Promise.all([first, second].map(pilot => pilot.request('ready', { ready: true })));
  await first.request('start');
  for (const pilot of [first, second]) {
    const { snapshot } = await pilot.take(m => m.type === 'snapshot' && m.snapshot.players.length === 2);
    assert.equal(snapshot.phase, 'playing');
  }
  t.diagnostic('HTTP and two WebSocket clients used one non-loopback IPv4 interface from the same Windows host.');
});

const measurementCounts = (process.env.DUDU_STRESS_CLIENTS ?? '10').split(',').map(Number);
const longRun = Number(process.env.DUDU_STRESS_SECONDS ?? 8.5);

if (process.env.DUDU_STRESS_PUBLIC === '1') {
  test('eight-player team match on the configured V15 host', {timeout:110_000}, async t => {
    const count = 8;
    const { WebSocket: NodeSocket } = require('ws');
    const endpoint = process.env.DUDU_TEST_ENDPOINT;
    const origin = process.env.DUDU_TEST_PAGE;
    assert.ok(endpoint && origin, 'Set DUDU_TEST_ENDPOINT and DUDU_TEST_PAGE for the V15 test host');
    const pilots = Array.from({ length: count }, () => connect(endpoint, t, NodeSocket, { origin: new URL(origin).origin }, true));
    for (const pilot of pilots) {
      const hello = await pilot.take(m => m.type === 'hello' && m.v === version, 15000);
      assert.equal(hello.worldVersion, WORLD_VERSION);
    }
    const host = pilots[0];
    const password = randomBytes(12).toString('hex');
    const room = await host.request('create', { name: 'V15 公网压力验收', profile,
      settings: { private:true, password, mode:'team', capacity:count, killTarget:100 } });
    assert.equal(room.type, 'joined');
    for (const pilot of pilots.slice(1)) assert.equal((await pilot.request('join',{roomId:room.roomId,profile,password})).type,'joined');
    await Promise.all(pilots.map(p => p.request('ready',{ready:true})));
    await host.request('start');
    await Promise.all(pilots.map(p => p.take(m => m.type === 'snapshot' && m.snapshot.phase === 'playing',10000)));
    const started = performance.now();
    let seq = 0;
    while (performance.now() - started < 60000) {
      seq++;
      pilots.forEach((pilot,index) => pilot.socket.send(JSON.stringify({v:version,type:'input',seq,
        roll:index % 2 ? .16 : -.17,pitch:.03,gun:true,lock:true,missile:seq % 70 === 0,flare:seq === 90})));
      await delay(Math.max(1, started + seq * 1000 / 30 - performance.now()));
    }
    const elapsed = (performance.now() - started) / 1000;
    const shots = pilots.map(p => p.messages.filter(m => m.type === 'snapshot').map(m => m.snapshot));
    for (const snapshots of shots) {
      assert.ok(snapshots.length >= elapsed * 12);
      assert.ok(snapshots.every(s => s.phase === 'playing' && s.players.length === count));
      assert.ok(snapshots.slice(1).every((s,i) => s.tick > snapshots[i].tick));
      assert.ok(snapshots.at(-1).players.every(p => p.ack >= seq - 30));
    }
    const extensions = pilots.filter(p => p.socket.extensions.includes('permessage-deflate')).length;
    await Promise.all(pilots.map(p => p.request('leave')));
    t.diagnostic(JSON.stringify({players:count, graphicalClients:0, scriptClients:count, seconds:+elapsed.toFixed(2),
      inputsPerClient:seq, snapshotsPerClient:shots.map(s => s.length), compressedConnections:extensions}));
  });
}

for (const count of measurementCounts) {
  const duration = (count >= 8 ? longRun : Math.min(longRun, 12)) * 1000;
  test(`real WebSocket combat load with ${count} clients and emulated latency`, { timeout: duration + 15_000 }, async t => {
    const { client, address, server } = await launch(t, { countdownMs: 100 });
    const delays = [50, 100, 200];
    const proxies = await Promise.all(delays.map(rtt => delayProxy(t, address.port, rtt)));
    const { WebSocket: NodeSocket } = require('ws');
    const clients = await Promise.all(Array.from({ length: count }, (_, index) => client(proxies[index % 4], NodeSocket)));
    assert.ok(clients.every(pilot => pilot.socket.extensions.includes('permessage-deflate')));
    const [host, ...guests] = clients;
    const created = await host.request('create', { name: '机群压测', profile,
      settings: { mode: 'team', capacity: count, killTarget: 100 } });
    await Promise.all(guests.map(pilot => pilot.request('join', { roomId: created.roomId, profile })));
    await Promise.all(clients.map(pilot => pilot.request('ready', { ready: true })));
    await host.request('start');
    await Promise.all(clients.map(pilot => pilot.take(m => m.type === 'snapshot' && m.snapshot.phase === 'playing')));
    const started = performance.now();
    const firstTick = server.stats().tick;
    const traffic = [];
    let seq = 0;
    let measureAt = started + 1100;
    while (performance.now() - started < duration) {
      seq++;
      clients.forEach((pilot, index) => pilot.socket.send(JSON.stringify({ v: version, type: 'input', seq,
        roll: index % 2 ? 0.17 : -0.18, pitch: 0.035, gun: true, lock: true, boost: seq % 80 < 40,
        missile: seq % 43 === 0, flare: seq === 90, stunt: seq === 160 ? index % 6 : null })));
      await delay(Math.max(1, started + seq * (1000 / 30) - performance.now()));
      if (performance.now() >= measureAt) {
        traffic.push(server.stats());
        measureAt += 1000;
      }
    }
    await delay(300);
    const elapsed = (performance.now() - started) / 1000;
    const metrics = server.stats();
    assert.equal(metrics.clients, count);
    assert.ok(seq >= (duration / 1000) * 28);
    assert.ok(metrics.tick - firstTick >= Math.floor(elapsed * 27));
    assert.ok(metrics.tickP95Ms < 20, 'tick computation exceeded the 30 Hz budget');
    // This aggregate includes the same snapshot once per recipient. Retain the
    // eight-seat application budget per recipient when exercising ten seats.
    const applicationBudget = Math.max(8, count) * 250_000;
    assert.ok(metrics.bytesPerSecond > 0 && metrics.bytesPerSecond < applicationBudget, JSON.stringify(metrics));
    assert.ok(metrics.wireBytesPerSecond > 0 && metrics.wireBytesPerSecond < metrics.bytesPerSecond * 0.5, JSON.stringify(metrics));
    for (const pilot of clients) {
      const snapshots = pilot.messages.filter(m => m.type === 'snapshot').map(m => m.snapshot);
      assert.ok(snapshots.length >= (duration / 1000) * 12);
      assert.ok(snapshots.every(s => s.players.length === count));
      assert.equal(snapshots[0].players.filter(player => player.team === 'red').length, Math.ceil(count / 2));
      assert.ok(snapshots.slice(1).every((s, i) => s.tick > snapshots[i].tick));
      const latest = snapshots.at(-1);
      assert.ok(latest.players.every(p => p.ack >= seq - 10));
      assert.ok(pilot.messages.some(m => m.type === 'event' && m.event.kind === 'gun'));
      const events = pilot.messages.filter(m => m.type === 'event').map(m => m.event.id);
      assert.equal(new Set(events).size, events.length);
    }
    const mean = key => Math.round(traffic.reduce((sum, sample) => sum + sample[key], 0) / Math.max(1, traffic.length));
    t.diagnostic(JSON.stringify({ environment: `${process.platform}/Node ${process.versions.node}/loopback TCP`, players: count,
      rttPlusJitterMs: clients.map((_, index) => delays[index % 4] ?? 0), runSecs: elapsed.toFixed(2), inputsPerClient: seq,
      actualTickHz: ((metrics.tick - firstTick) / elapsed).toFixed(2),
      peakWindowTickP95Ms: Math.max(...traffic.map(sample => sample.tickP95Ms)).toFixed(3),
      meanAppOutboundBytesPerSecond: mean('bytesPerSecond'), meanSocketOutboundBytesPerSecond: mean('wireBytesPerSecond'),
      snapshotsByClient: clients.map(pilot => pilot.messages.filter(m => m.type === 'snapshot').length) }));
  });
}
