import assert from 'node:assert/strict';
import test from 'node:test';
import { Rooms } from '../server/rooms.mjs';
import { MAX_ROUND_ROSTER } from '../server/match.mjs';
import { clubRequest } from './helpers/club-wire.mjs';

test('departed team pilots keep their results and free flight releases their records', () => {
  for (const mode of ['team', 'free']) {
    let time = 100_000;
    let sequence = 0;
    const rooms = new Rooms({ countdownMs: 0, reconnectMs: 30_000, maxRooms: 8,
      send: (client, data) => { if (data.requestId) client.reply = data; } });
    const host = {}, guest = {};
    function send(peer, type, fields = {}) {
      rooms.handle(peer, clubRequest(type, { ...fields, requestId: String(++sequence) }), time);
      return peer.reply;
    }
    const profile = { name: 'Pilot' };
    const { roomId } = send(host, 'create', { name: '试飞', profile, settings: { mode, capacity: 2, allowLateJoin: true } });
    send(guest, 'join', { roomId, profile });
    for (const pilot of [host, guest]) send(pilot, 'ready', { ready: true });
    send(host, 'start');
    rooms.tick(++time, true);
    const match = rooms.rooms.get(roomId).match;
    send(guest, 'leave');
    for (let index = 2; index < MAX_ROUND_ROSTER; index++) {
      assert.equal(send(guest, 'join', { roomId, profile }).type, 'joined');
      send(guest, 'leave');
    }
    assert.equal(match.stats.size, mode === 'team' ? MAX_ROUND_ROSTER : 1);
    if (mode === 'team') {
      assert.equal(send(guest, 'join', { roomId, profile }).code, 'match-in-progress');
      assert.equal(match.finish('time', time).players.length, MAX_ROUND_ROSTER);
    } else {
      assert.equal(send(guest, 'join', { roomId, profile }).type, 'joined');
    }
  }
});

test('late-join policy covers countdown, active play, reconnect and results', () => {
  for (const mode of ['team', 'free']) {
    let time = 100_000;
    const rooms = new Rooms({ countdownMs: 3000, reconnectMs: 30_000, maxRooms: 8,
      send: (client, data) => client.messages.push(typeof data === 'string' ? JSON.parse(data) : structuredClone(data)) });
    const [host, first, countdown, active, outsider, reconnect] = Array.from({ length: 6 }, () => ({ messages: [] }));
    function send(peer, type, fields = {}) {
      const requestId = `req-${peer.messages.length}`;
      rooms.handle(peer, clubRequest(type, { requestId, ...fields }), time);
      return peer.messages.findLast(message => message.requestId === requestId);
    }
    const { roomId, room } = send(host, 'create', { name: '开放对局', profile: { name: '房主' }, settings: { mode, duration: 60 } });
    assert.equal(room.settings.allowLateJoin, false);
    const join = (peer, name) => send(peer, 'join', { roomId, profile: { name } });
    const ready = () => { for (const pilot of [host, first]) send(pilot, 'ready', { ready: true }); };
    join(first, '僚机');
    ready();
    assert.equal(send(host, 'start').room.phase, 'countdown');
    assert.equal(join(countdown, '倒计时飞行员').code, 'match-in-progress');
    rooms.tick(time += 3000, true);
    assert.equal(join(active, '中途飞行员').code, 'match-in-progress');
    if (mode === 'team') {
      rooms.tick(time += 60_000, true);
      for (const pilot of [host, first]) send(pilot, 'return', { roundId: 1 });
    } else send(host, 'return');
    assert.equal(send(host, 'update', { settings: { allowLateJoin: 'true' } }).code, 'invalid-settings');
    assert.equal(send(host, 'update', { settings: { allowLateJoin: true } }).room.settings.allowLateJoin, true);
    ready();
    const starting = send(host, 'start').room;
    assert.ok(send(outsider, 'list').rooms.find(room => room.id === roomId).joinable);
    const entrant = join(countdown, '倒计时飞行员');
    assert.equal(entrant.room.phase, 'countdown');
    assert.equal(entrant.room.countdownEndsAt, starting.countdownEndsAt);
    assert.ok(entrant.room.members.find(member => member.id === entrant.playerId).ready);
    rooms.tick(time += 3000, true);
    assert.equal(host.messages.findLast(m => m.snapshot).snapshot.players.length, 3);
    const arrival = join(active, '中途飞行员');
    assert.equal(arrival.snapshot.players.length, 4);
    assert.ok(arrival.snapshot.players.find(p => p.id === arrival.playerId).alive);
    if (mode === 'team') assert.equal(arrival.snapshot.players.filter(p => p.team === 'blue').length, 2);
    const arrivals = () => host.messages.filter(m => m.event?.kind === 'pilot-joined').map(m => m.event.name);
    assert.deepEqual(arrivals(), ['倒计时飞行员', '中途飞行员']);
    rooms.disconnect(active, time += 50);
    assert.equal(send(reconnect, 'resume', { roomId, token: arrival.token }).playerId, arrival.playerId);
    assert.equal(arrivals().length, 2);
    if (mode === 'team') {
      rooms.tick(time += 60_000, true);
      assert.equal(join(outsider, '外来者').code, 'match-in-progress');
    }
  }
});

test('a full ten-seat team room can settle and start the next round after reconnection', () => {
  let time = 100_000, request = 0;
  const rooms = new Rooms({ countdownMs: 100, reconnectMs: 30_000, maxRooms: 2,
    send: (client, data) => client.messages.push(typeof data === 'string' ? JSON.parse(data) : structuredClone(data)) });
  const pilots = Array.from({ length: 10 }, () => ({ messages: [] }));
  const host = pilots[0];
  const send = (pilot, type, fields = {}) => {
    const requestId = String(++request);
    rooms.handle(pilot, clubRequest(type, { requestId, ...fields }), time);
    return pilot.messages.findLast(message => message.requestId === requestId);
  };
  const { roomId } = send(host, 'create', {
    name: '十人对局', profile: { name: '飞行员 1' }, settings: { capacity: 10, duration: 60 },
  });
  const join = pilots.slice(1).map((pilot, index) => send(pilot, 'join', {
    roomId, profile: { name: `飞行员 ${index + 2}` },
  }));
  function start() {
    for (const client of pilots) assert.equal(send(client, 'ready', { ready: true }).type, 'room');
    assert.equal(send(host, 'start').room.phase, 'countdown');
    rooms.tick(time += 100, true);
  }
  start();
  assert.equal(host.messages.findLast(m => m.snapshot).snapshot.players.length, 10);
  rooms.disconnect(pilots[9], ++time);
  pilots[9] = { messages: [] };
  const { token, playerId } = join.at(-1);
  assert.equal(send(pilots[9], 'resume', { roomId, token }).playerId, playerId);
  rooms.tick(time += 60_000, true);
  const results = host.messages.findLast(m => m.room?.phase === 'results').room.pendingResult;
  assert.equal(results.result.players.filter(player => player.team === 'red').length, 5);
  assert.equal(results.result.players.filter(player => player.team === 'blue').length, 5);
  for (const client of pilots) assert.equal(send(client, 'return', { roundId: results.roundId }).room.phase, 'waiting');
  start();
  const next = host.messages.findLast(m => m.snapshot).snapshot;
  assert.equal(next.players.length, 10);
  assert.equal(next.roundId, 2);
  assert.deepEqual(next.score, { red: 0, blue: 0 });
});

test('two pilots confirm their results independently across reconnect and successive rounds', () => {
  let time = 100_000;
  const rooms = new Rooms({ countdownMs: 3000, reconnectMs: 30_000, maxRooms: 8,
    send: (client, data) => client.messages.push(typeof data === 'string' ? JSON.parse(data) : structuredClone(data)) });
  const client = () => ({ messages: [] });
  const host = client();
  const viewer = client();
  function send(peer, type, fields = {}) {
    const requestId = `req-${peer.messages.length}`;
    rooms.handle(peer, clubRequest(type, { requestId, ...fields }), time);
    return peer.messages.findLast(message => message.requestId === requestId);
  }
  function round(peer) {
    assert.equal(send(host, 'ready', { ready: true }).room.phase, 'waiting');
    assert.equal(send(peer, 'ready', { ready: true }).room.phase, 'waiting');
    assert.equal(send(host, 'start').room.phase, 'countdown');
    rooms.tick(time += 3000, true);
    rooms.tick(time += 60_000, true);
  }
  const { roomId } = send(host, 'create', { name: '结算确认', profile: { name: 'Red' }, settings: { duration: 60 } });
  const { token, playerId } = send(viewer, 'join', { roomId, profile: { name: 'Blue' } });
  round(viewer);
  const firstResult = host.messages.findLast(message => message.room?.phase === 'results').room.pendingResult;
  assert.equal(firstResult?.result.winner, 'draw', 'the host must receive an individually confirmable result');
  const hostAck = send(host, 'return', { roundId: firstResult.roundId }).room;
  assert.equal(hostAck.phase, 'waiting');
  assert.equal(hostAck.pendingResult, null);
  assert.equal(hostAck.members.find(pilot => pilot.id === playerId).reviewingResult, true);
  const viewerAfterHostAck = viewer.messages.findLast(message => message.type === 'room').room;
  assert.equal(viewerAfterHostAck.phase, 'results');
  assert.equal(viewerAfterHostAck.roomPhase, 'waiting');
  assert.deepEqual(viewerAfterHostAck.pendingResult, firstResult);
  assert.equal(send(viewer, 'ready', { ready: true }).code, 'result-pending');
  assert.equal(send(host, 'start').code, 'not-ready');

  rooms.disconnect(viewer, time += 50);
  const resumed = client();
  const recovered = send(resumed, 'resume', { roomId, token });
  assert.equal(recovered.playerId, playerId);
  assert.deepEqual(recovered.room.pendingResult, firstResult);
  const viewerAck = send(resumed, 'return', { roundId: firstResult.roundId }).room;
  assert.equal(viewerAck.pendingResult, null);
  assert.ok(viewerAck.revision > viewerAfterHostAck.revision);
  assert.equal(viewerAck.members.find(pilot => pilot.id === playerId).reviewingResult, false);

  round(resumed);
  const secondResult = resumed.messages.findLast(message => message.room?.phase === 'results').room.pendingResult;
  assert.notEqual(firstResult.roundId, secondResult.roundId);
  assert.deepEqual(send(resumed, 'return', { roundId: firstResult.roundId }).room.pendingResult, secondResult,
    'a late confirmation cannot close a newer result');
  assert.equal(send(resumed, 'return', { roundId: secondResult.roundId }).room.pendingResult, null);
  assert.deepEqual(host.messages.findLast(message => message.type === 'room').room.pendingResult, secondResult,
    'the other pilot keeps their own result even when the guest returns first');
});

test('matching-map clients can confirm their result with the original V13 return request', () => {
  let time = 100_000;
  const rooms = new Rooms({ countdownMs: 3000, reconnectMs: 30_000, maxRooms: 8,
    send: (client, data) => client.messages.push(typeof data === 'string' ? JSON.parse(data) : structuredClone(data)) });
  const host = { messages: [] }, legacy = { messages: [] };
  function send(peer, type, fields = {}) {
    const requestId = `req-${peer.messages.length}`;
    rooms.handle(peer, clubRequest(type, { requestId, ...fields }), time);
    return peer.messages.findLast(message => message.requestId === requestId);
  }
  const { roomId } = send(host, 'create', { name: '兼容旧客户端', profile: { name: 'Host' }, settings: { duration: 60 } });
  const { playerId, token } = send(legacy, 'join', { roomId, profile: { name: 'Legacy' } });
  for (const pilot of [host, legacy]) assert.equal(send(pilot, 'ready', { ready: true }).type, 'room');
  assert.equal(send(host, 'start').room.phase, 'countdown');
  rooms.tick(time += 3000, true);
  rooms.tick(time += 60_000, true);
  assert.equal(send(host, 'return').room.phase, 'waiting');
  const reading = legacy.messages.findLast(message => message.type === 'room').room;
  assert.equal(reading.phase, 'results');
  assert.equal(reading.result.winner, 'draw');
  rooms.disconnect(legacy, time += 50);
  const reloaded = { messages: [] };
  const resume = send(reloaded, 'resume', { roomId, token });
  assert.equal(resume.playerId, playerId);
  assert.equal(resume.room.phase, 'results');
  assert.deepEqual(resume.room.result, reading.result);
  assert.equal(send(reloaded, 'ready', { ready: true }).code, 'result-pending');
  const confirmed = send(reloaded, 'return').room;
  assert.equal(confirmed.phase, 'waiting');
  assert.equal(confirmed.pendingResult, null);
  const { room } = send(reloaded, 'ready', { ready: true });
  assert.equal(room.members.find(pilot => pilot.id === playerId).ready, true);
});
