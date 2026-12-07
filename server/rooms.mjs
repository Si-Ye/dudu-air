import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { PROTOCOL_VERSION } from '../src/club/shared/protocol.js';
import { Match, MAX_ROUND_ROSTER } from './match.mjs';
import { RequestError, requestIdOf, requireValue, roomName, validateProfile, validateRequest, validateSettings } from './validation.mjs';

const codeChars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const suffixes = ['Cloud', 'Gull', 'Wind', 'Harbor', 'Kite', 'Dawn', 'Sky', 'Drift', 'Wave', 'Reef', 'Star', 'Cove'];
const names = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const freshToken = () => Buffer.from(randomBytes(32).toString('base64url'));
const freshCode = () => [...Array(6)].map(() => codeChars[randomInt(codeChars.length)]).join('');
const teamCount = (room, team) => [...room.members.values()].filter(member => member.team === team).length;
const smallerTeam = room => teamCount(room, 'red') <= teamCount(room, 'blue') ? 'red' : 'blue';

function canJoinRound(room) {
  return room.phase === 'waiting' || room.settings.allowLateJoin && (room.phase === 'countdown' ||
    room.phase === 'playing' && (!room.match.teamMatch || room.match.stats.size < MAX_ROUND_ROSTER));
}

function roomForMember(common, member) {
  const pendingResult = member.pendingResult ?? null;
  // Older V13 clients still need their result and original Return button.
  return { ...common, roomPhase: common.phase, phase: pendingResult ? 'results' : common.phase,
    result: pendingResult?.result ?? common.result, pendingResult };
}

function distinctName(room, requested) {
  const taken = new Set([...room.members.values()].map(member => member.name.toLowerCase()));
  if (!taken.has(requested.toLowerCase())) return requested;
  const letters = [...names.segment(requested)].map(({ segment }) => segment);
  const offset = randomInt(suffixes.length);
  for (let i = 0; i < suffixes.length; i++) {
    const word = suffixes[(i + offset) % suffixes.length];
    const name = letters.slice(0, 19 - word.length).join('') + ' ' + word;
    if (!taken.has(name.toLowerCase())) return name;
  }
  throw new Error('The room capacity must be smaller than the name suffix pool.');
}

export class Rooms {
  constructor({ countdownMs, reconnectMs, maxRooms, send }) {
    this.rooms = new Map();
    this.countdownMs = countdownMs;
    this.reconnectMs = reconnectMs;
    this.maxRooms = maxRooms;
    this.send = send;
    this.passwordKey = randomBytes(32);
  }

  passwordHash(id, password) {
    return createHmac('sha256', this.passwordKey).update(id).update('\0').update(password).digest();
  }

  roomSummary(room) {
    return { id: room.id, name: room.name, settings: { ...room.settings }, phase: room.phase,
      count: room.members.size, capacity: room.settings.capacity,
      joinable: room.members.size < room.settings.capacity && canJoinRound(room) };
  }

  roomView(room) {
    const members = [...room.members.values()].map(({ id, name, appearance, livery, team, ready, connected, ping, pendingResult }) =>
      ({ id, name, appearance, livery, team, ready, connected, ping, reviewingResult: Boolean(pendingResult) }));
    return { ...this.roomSummary(room), hostId: room.hostId, members,
      countdownEndsAt: room.countdownEndsAt, result: room.match?.result ?? null, revision: room.revision, roundId: room.roundId };
  }

  respond(client, type, fields, now, requestId) {
    this.send(client, { v: PROTOCOL_VERSION, type, serverTime: now, ...(requestId === undefined ? {} : { requestId }), ...fields });
  }

  broadcast(room, type, fields, now) {
    const data = JSON.stringify({ v: PROTOCOL_VERSION, type, serverTime: now, ...fields });
    for (const member of room.members.values()) {
      if (member.client) this.send(member.client, data, type === 'snapshot');
    }
  }

  broadcastRoom(room, now, sender, requestId, exclude) {
    room.latencyChanged = false;
    room.revision++;
    const view = this.roomView(room);
    let shared;
    for (const member of room.members.values()) if (member.client && member.client !== exclude) {
      if (member.pendingResult || (member.client === sender && requestId !== undefined)) {
        this.respond(member.client, 'room', { room: roomForMember(view, member) }, now,
          member.client === sender ? requestId : undefined);
      } else {
        shared ??= JSON.stringify({ v: PROTOCOL_VERSION, type: 'room', serverTime: now, room: roomForMember(view, member) });
        this.send(member.client, shared);
      }
    }
  }

  event(room, kind, fields, now) {
    const event = { id: ++room.eventId, roomId: room.id, serverTime: now, kind, ...fields };
    this.broadcast(room, 'event', { event }, now);
  }

  memberJoined(client, room, member, now, requestId) {
    const match = room.match?.snapshot(room.id, room.phase);
    this.respond(client, 'joined', { roomId: room.id, playerId: member.id, token: member.token.toString(),
      room: roomForMember(this.roomView(room), member),
      snapshot: match ? { ...match, roundId: room.roundId } : null }, now, requestId);
    this.broadcastRoom(room, now, undefined, undefined, client);
  }

  assignClient(client, room, member) {
    client.roomId = room.id;
    client.playerId = member.id;
    member.token = freshToken();
    member.client = client;
    member.connected = true;
    member.expiresAt = null;
  }

  addMember(client, room, profile, now, requestId) {
    const id = randomUUID();
    const member = { ...profile, id, name: distinctName(room, profile.name),
      team: room.settings.mode === 'team' ? smallerTeam(room) : null, ready: room.phase === 'countdown', ping: null };
    room.members.set(id, member);
    this.assignClient(client, room, member);
    room.hostId ??= id;
    if (room.phase === 'playing') room.match.add(member, now);
    this.memberJoined(client, room, member, now, requestId);
    if (room.phase === 'countdown' || room.phase === 'playing') {
      this.event(room, 'pilot-joined', { playerId: id, name: member.name, team: member.team }, now);
    }
  }

  lookup(id) {
    const room = this.rooms.get(id);
    requireValue(room, 'room-not-found', 'The room could not be found.');
    return room;
  }

  recordLatency(client, ping) {
    const room = this.rooms.get(client.roomId);
    const member = room?.members.get(client.playerId);
    if (member?.client === client && (member.ping === null || Math.abs(member.ping - ping) >= 4)) {
      member.ping = ping;
      room.latencyChanged = true;
    }
  }

  handle(client, raw, now) {
    const requestId = requestIdOf(raw);
    try {
      const data = validateRequest(raw);
      if (data.type === 'ping') {
        return this.respond(client, 'pong', { time: data.time }, now, requestId);
      }
      if (data.type === 'list') {
        const rooms = [...this.rooms.values()].filter(room => !room.settings.private).map(room => this.roomSummary(room));
        return this.respond(client, 'rooms', { rooms }, now, requestId);
      }
      if (['create', 'join', 'resume'].includes(data.type)) {
        requireValue(!client.roomId, 'already-in-room', 'Leave your current room first.');
        this.connectToRoom(client, data, now, requestId);
        return;
      }
      const room = this.rooms.get(client.roomId);
      const member = room?.members.get(client.playerId);
      requireValue(member?.client === client, 'not-in-room', 'Join a room first.');
      this.handleMember(client, room, member, data, now, requestId);
    } catch (error) {
      if (!(error instanceof RequestError)) throw error;
      this.respond(client, 'error', { code: error.code, message: error.message }, now, requestId);
    }
  }

  connectToRoom(client, data, now, requestId) {
    if (data.type === 'create') {
      requireValue(this.rooms.size < this.maxRooms, 'room-limit', 'The server cannot host another room right now.');
      const profile = validateProfile(data.profile);
      const name = roomName(data.name);
      const { settings, password } = validateSettings(data.settings);
      let id;
      do id = freshCode(); while (this.rooms.has(id));
      const room = { id, name, settings, password: password ? this.passwordHash(id, password) : null,
        members: new Map(), hostId: null, phase: 'waiting', countdownEndsAt: null, match: null, eventId: 0,
        revision: 0, roundId: 0 };
      this.rooms.set(id, room);
      return this.addMember(client, room, profile, now, requestId);
    }
    if (data.type === 'resume') {
      const room = this.rooms.get(data.roomId);
      const token = Buffer.from(data.token);
      const member = room && [...room.members.values()].find(p => !p.connected && p.expiresAt > now &&
        timingSafeEqual(p.token, token));
      requireValue(member, 'resume-invalid', 'Reconnection has expired.');
      this.assignClient(client, room, member);
      if (!room.members.get(room.hostId)?.connected) room.hostId = member.id;
      return this.memberJoined(client, room, member, now, requestId);
    }
    const room = this.lookup(data.roomId);
    if (room.password) {
      requireValue(timingSafeEqual(room.password, this.passwordHash(room.id, data.password ?? '')),
        'bad-password', 'The password is incorrect.');
    }
    requireValue(room.members.size < room.settings.capacity, 'room-full', 'The room is full.');
    requireValue(canJoinRound(room), 'match-in-progress', 'Join after the current round.');
    return this.addMember(client, room, validateProfile(data.profile), now, requestId);
  }

  handleMember(client, room, member, data, now, requestId) {
    if (data.type === 'input') {
      // Late packets can arrive after countdown, results, or respawn and are safe to ignore.
      if (room.phase !== 'playing') return;
      const accepted = room.match.setInput(member.id, data.seq, data.input, now);
      if (requestId !== undefined) {
        return this.respond(client, accepted ? 'ack' : 'error', accepted ? { seq: data.seq } :
          { code: 'stale-input', message: 'Input sequence was already applied.' }, now, requestId);
      }
      return;
    }
    if (data.type === 'leave') {
      this.removeMember(room, member, now, 'left', requestId);
      return;
    }
    if (['update', 'kick', 'transfer', 'start'].includes(data.type)) {
      requireValue(room.hostId === member.id, 'host-only', 'Only the room host can do this.');
    }
    if (['ready', 'team', 'update', 'kick', 'start'].includes(data.type)) {
      requireValue(room.phase === 'waiting', 'phase', 'This action is available in the waiting room.');
    }
    switch (data.type) {
      case 'ready':
        requireValue(!data.ready || !member.pendingResult, 'result-pending', 'Confirm your previous result before getting ready.');
        member.ready = data.ready;
        break;
      case 'team': {
        requireValue(room.settings.mode === 'team', 'phase', 'Teams are available in team combat.');
        if (member.team === data.team) break;
        const next = teamCount(room, data.team) + 1;
        requireValue(Math.abs(next - (room.members.size - next)) <= 1, 'unbalanced', 'That choice would unbalance the teams.');
        member.team = data.team;
        member.ready = false;
        break;
      }
      case 'update': {
        const { settings, password } = validateSettings(data.settings, room.settings, Boolean(room.password));
        requireValue(settings.capacity >= room.members.size, 'room-full', 'Capacity cannot be below the current room size.');
        const changedMode = settings.mode !== room.settings.mode;
        room.settings = settings;
        if (!settings.private) room.password = null;
        else if (password) room.password = this.passwordHash(room.id, password);
        let seat = 0;
        for (const player of room.members.values()) {
          player.ready = false;
          if (changedMode) player.team = settings.mode === 'team' ? (seat++ % 2 === 0 ? 'red' : 'blue') : null;
        }
        break;
      }
      case 'transfer': {
        const next = room.members.get(data.playerId);
        requireValue(next?.connected && next.id !== member.id, 'member-unavailable', 'Choose another connected member.');
        room.hostId = next.id;
        break;
      }
      case 'kick': {
        const target = room.members.get(data.playerId);
        requireValue(target && target !== member, 'member-unavailable', 'Choose another member.');
        this.removeMember(room, target, now, 'kicked', undefined, false);
        break;
      }
      case 'start': {
        const reason = this.startBlock(room);
        requireValue(!reason, reason, 'At least two pilots must be present, balanced and ready.');
        room.phase = 'countdown';
        room.countdownEndsAt = now + this.countdownMs;
        break;
      }
      case 'return':
        // The explicit round ID makes duplicate or delayed confirmations idempotent.
        if (data.roundId !== undefined && data.roundId !== member.pendingResult?.roundId) break;
        if (member.pendingResult) {
          member.pendingResult = null;
          if (room.phase === 'results') this.waiting(room);
          break;
        }
        requireValue(room.phase === 'playing' && room.settings.mode === 'free' && room.hostId === member.id,
          'phase', 'This round has not ended.');
        this.waiting(room);
        break;
    }
    this.broadcastRoom(room, now, client, requestId);
  }

  startBlock(room) {
    if (room.members.size < 2) return 'not-enough-players';
    if ([...room.members.values()].some(member => !member.connected || !member.ready || member.pendingResult)) return 'not-ready';
    if (room.settings.mode === 'team') {
      const red = teamCount(room, 'red'), blue = teamCount(room, 'blue');
      if (!red || !blue || Math.abs(red - blue) > 1) return 'unbalanced';
    }
    return null;
  }

  waiting(room) {
    room.phase = 'waiting';
    room.countdownEndsAt = null;
    room.match = null;
    for (const member of room.members.values()) member.ready = false;
  }

  maintainHost(room) {
    if (room.members.get(room.hostId)?.connected) return;
    const replacement = [...room.members.values()].find(member => member.connected);
    if (replacement) room.hostId = replacement.id;
    else if (!room.members.has(room.hostId)) room.hostId = room.members.values().next().value?.id ?? null;
  }

  removeMember(room, member, now, reason, requestId, broadcast = true) {
    const client = member.client;
    if (client) {
      client.roomId = client.playerId = null;
      this.respond(client, 'left', { roomId: room.id, reason }, now, requestId);
    }
    room.match?.remove(member.id);
    room.members.delete(member.id);
    if (!room.members.size) return void this.rooms.delete(room.id);
    this.maintainHost(room);
    if (room.phase === 'countdown') this.waiting(room);
    if (broadcast) this.broadcastRoom(room, now);
  }

  disconnect(client, now) {
    const room = this.rooms.get(client.roomId);
    const member = room?.members.get(client.playerId);
    if (member?.client !== client) return;
    if (room.phase === 'waiting') member.ready = false;
    member.client = null;
    member.connected = false;
    member.expiresAt = now + this.reconnectMs;
    room.match?.neutralize(member.id);
    this.maintainHost(room);
    if (room.phase === 'countdown') this.waiting(room);
    this.broadcastRoom(room, now);
  }

  tick(now, snapshot) {
    for (const room of this.rooms.values()) {
      for (const member of room.members.values()) {
        if (!member.connected && now >= member.expiresAt) this.removeMember(room, member, now, 'expired');
      }
      if (!this.rooms.has(room.id)) continue;
      if (room.phase === 'countdown' && now >= room.countdownEndsAt) {
        if (this.startBlock(room)) {
          this.waiting(room);
        } else {
          room.phase = 'playing';
          room.countdownEndsAt = null;
          room.roundId++;
          room.match = new Match(room.settings, room.members.values(), now,
            (kind, fields) => this.event(room, kind, fields, room.tickTime));
        }
        this.broadcastRoom(room, now);
        if (room.match) this.event(room, 'start', {}, now);
      }
      if (room.phase !== 'playing') {
        if (snapshot && room.latencyChanged) this.broadcastRoom(room, now);
        continue;
      }
      room.tickTime = now;
      room.match.step(now);
      if (room.match.result) {
        room.phase = 'results';
        for (const member of room.members.values()) {
          member.pendingResult = { roundId: room.roundId, result: room.match.result };
        }
        this.broadcastRoom(room, now);
        this.event(room, 'result', { result: room.match.result }, now);
      }
      if (snapshot || room.phase === 'results') {
        this.broadcast(room, 'snapshot', { snapshot: { ...room.match.snapshot(room.id, room.phase), roundId: room.roundId } }, now);
      }
    }
  }
}
