import { PROTOCOL_VERSION, RECONNECT_MS, ROOM_CODE, WORLD_VERSION } from '../shared/protocol.js';

const SESSION_KEY = 'dudu-air-v15-club-seat';
const SEAT_TOKEN = /^[\w-]{43}$/;
const SEAT_TYPES = new Set(['create', 'join', 'resume']);
const WORLD_MISMATCH = '服务器与当前游戏的地图版本不同。请从对应版本的游戏入口重新连接。';
export const PUBLIC_GAME_PAGE = 'https://si-ye.github.io/dudu-air/v15/';

export function roomCode(value) {
  const code = String(value ?? '').trim().toUpperCase();
  return ROOM_CODE.test(code) ? code : '';
}

export function resolveEndpoint(value, page) {
  let address;
  try { address = new URL(String(value ?? '').trim()); }
  catch { throw new Error('请输入完整的服务器地址，例如 wss://域名/ws。'); }
  if (address.protocol === 'http:') address.protocol = 'ws:';
  if (address.protocol === 'https:') address.protocol = 'wss:';
  if (!['ws:', 'wss:'].includes(address.protocol)) throw new Error('服务器地址须使用 WS 或 WSS。');
  if (address.username || address.password || address.search || address.hash) {
    throw new Error('服务器地址不能包含凭据、查询参数或锚点。');
  }
  if (new URL(page).protocol === 'https:' && address.protocol !== 'wss:') {
    throw new Error('HTTPS 页面需要 WSS 地址。局域网请直接打开主机提供的游戏地址。');
  }
  if (address.pathname === '/') address.pathname = '/ws';
  return address.href;
}

export function readInvite(url) {
  const page = new URL(url);
  const roomId = roomCode(page.searchParams.get('room'));
  const value = page.searchParams.get('club');
  if (!roomId && !value) return null;
  const endpoint = value ? resolveEndpoint(value, url) : '';
  return { endpoint, roomId };
}

export function requiresLanEntry(pageUrl, publicPage) {
  const page = new URL(pageUrl);
  if (page.protocol === 'file:' || page.hostname.endsWith('.github.io')) return true;
  try {
    const publicAddress = new URL(publicPage);
    const path = value => value.pathname.replace(/\/index\.html$/, '/').replace(/\/?$/, '/');
    return publicAddress.origin === page.origin && path(publicAddress) === path(page);
  } catch { return false; }
}

export function defaultLanEndpoint(pageUrl, publicPage) {
  const page = new URL(pageUrl);
  if (!['http:', 'https:'].includes(page.protocol) || requiresLanEntry(pageUrl, publicPage)) return '';
  return resolveEndpoint(`${page.origin}/ws`, pageUrl);
}

export function trustedInviteEndpoint(endpoint, pageUrl, publicPage, publicEndpoint) {
  if (!endpoint || new URL(pageUrl).protocol === 'file:') return false;
  if (endpoint === defaultLanEndpoint(pageUrl, publicPage)) return true;
  try {
    const configured = resolveEndpoint(publicEndpoint, pageUrl);
    return configured.startsWith('wss:') && endpoint === configured;
  } catch { return false; }
}

export function connectionModeFor(endpoint, pageUrl, publicEndpoint) {
  if (publicEndpoint) {
    try { if (endpoint === resolveEndpoint(publicEndpoint, pageUrl)) return 'public'; }
    catch { /* A misconfigured public endpoint is reported when selected. */ }
  }
  const address = new URL(endpoint);
  return address.protocol === 'ws:' || address.host === new URL(pageUrl).host ? 'lan' : 'public';
}

export function entryUrl(value, endpoint, roomId) {
  let page;
  try { page = new URL(String(value ?? '').trim()); }
  catch { throw new Error('请输入完整的游戏地址，例如 http://主机地址:端口/。'); }
  if (!['http:', 'https:'].includes(page.protocol) || page.username || page.password) {
    throw new Error('游戏地址须使用 HTTP 或 HTTPS，且不能带有凭据。');
  }
  const code = roomCode(roomId) || roomCode(page.searchParams.get('room'));
  page.search = '';
  page.hash = '';
  if (endpoint) page.searchParams.set('club', resolveEndpoint(endpoint, page.href));
  if (code) page.searchParams.set('room', code);
  return page.href;
}

export function inviteUrl(pageUrl, endpoint, roomId, { mode, publicPage } = {}) {
  const address = new URL(resolveEndpoint(endpoint, pageUrl));
  const from = new URL(pageUrl);
  const publicInvite = mode ? mode === 'public' : address.protocol === 'wss:';
  if (publicInvite) {
    const page = publicPage || (from.protocol === 'https:' ? from.href : PUBLIC_GAME_PAGE);
    const url = entryUrl(page, address.href, roomId);
    if (new URL(url).protocol !== 'https:') throw new Error('公网游戏地址须使用 HTTPS。');
    return url;
  }
  const page = from.protocol !== 'file:' && from.hostname === address.hostname
    ? from.href : new URL('/', address.href.replace(/^ws/, 'http')).href;
  return entryUrl(page, address.href, roomId);
}

function storeSeat(seat) {
  try {
    if (seat) sessionStorage.setItem(SESSION_KEY, JSON.stringify(seat));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* Storage may be disabled. Reconnection still works within this page. */ }
}

export function savedSeat() {
  try {
    const seat = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    if (seat && seat.roomId === roomCode(seat.roomId) && seat.roomId &&
      typeof seat.token === 'string' && SEAT_TOKEN.test(seat.token) && typeof seat.endpoint === 'string') {
      return seat;
    }
  } catch { /* Ignore malformed or unavailable session storage. */ }
  return null;
}

export class ClubConnection {
  constructor(onMessage, onStatus) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.socket = null;
    this.endpoint = '';
    this.seat = null;
    this.timer = null;
    this.heartbeat = null;
    this.lastSeen = 0;
    this.sequence = 0;
    this.open = false;
    this.resuming = false;
    this.reconnectUntil = 0;
    this.attempt = 0;
    this.offset = 0;
    this.rtt = null;
  }

  connect(endpoint, seat = null, { retryOpening = false } = {}) {
    if (seat?.endpoint !== endpoint) seat = null;
    this.close({ keepSeat: Boolean(seat) });
    this.endpoint = endpoint;
    this.seat = seat;
    this.offset = 0;
    this.rtt = null;
    this.attempt = 0;
    this.retryOpening = retryOpening && !seat && endpoint.startsWith('wss:');
    if (seat) this.reconnectUntil = Date.now() + RECONNECT_MS;
    this.dial();
  }

  dial() {
    clearTimeout(this.timer);
    if (this.seat && Date.now() >= this.reconnectUntil) {
      this.close();
      this.onStatus('expired');
      return;
    }
    this.resuming = Boolean(this.seat);
    this.onStatus(this.resuming ? 'reconnecting' : 'connecting',
      this.retryOpening && this.attempt ? `正在第 ${this.attempt + 1}/3 次连接公网服务器…` : '');
    let socket;
    try { socket = new WebSocket(this.endpoint); }
    catch { this.retryOpening = false; this.failed(); return; }
    this.socket = socket;
    this.lastSeen = Date.now();
    const handshakeLimit = () => this.seat
      ? Math.min(5_000, Math.max(0, this.reconnectUntil - Date.now())) : 5_000;
    this.timer = setTimeout(() => this.lost(socket), handshakeLimit());
    socket.addEventListener('close', (event) => {
      if (event.code === 1002 && !this.open && !this.seat) {
        if (this.socket !== socket) return;
        this.close();
        this.onStatus('failed', '服务器房间协议与当前游戏不兼容。');
      } else this.lost(socket);
    });
    socket.addEventListener('message', ({ data }) => {
      if (this.socket !== socket) return;
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (message?.v !== PROTOCOL_VERSION) {
        if (message?.v === undefined) return;
        this.close();
        this.onStatus('failed', '服务器房间协议与当前游戏不兼容。');
        return;
      }
      if ((message.type === 'hello') === this.open) return;
      this.lastSeen = Date.now();
      const { serverTime } = message;
      if (message.type === 'hello') {
        if (message.worldVersion !== WORLD_VERSION) {
          this.close();
          this.onStatus('failed', WORLD_MISMATCH);
          return;
        }
        clearTimeout(this.timer);
        this.retryOpening = false;
        this.open = true;
        this.roomOptions = message.roomOptions ?? null;
        if (Number.isFinite(serverTime)) this.offset = serverTime - Date.now();
        if (this.seat) {
          this.send('resume', { roomId: this.seat.roomId, token: this.seat.token });
          this.timer = setTimeout(() => this.lost(socket), handshakeLimit());
        } else this.onStatus('connected');
        this.ping();
        this.heartbeat = setInterval(() => {
          if (Date.now() - this.lastSeen > 12_000) this.lost(socket);
          else this.ping();
        }, 3_000);
      } else if (message.type === 'pong') {
        const time = message.time;
        if (!this.pendingPing || message.requestId !== this.pendingPing.id || time !== this.pendingPing.time) return;
        this.pendingPing = null;
        if (Number.isFinite(serverTime) && time <= Date.now()) {
          const rtt = Date.now() - time;
          this.rtt = Math.round(this.rtt === null ? rtt : this.rtt * .7 + rtt * .3);
          this.offset = this.offset * .7 + (serverTime - time - rtt / 2) * .3;
        }
      } else if (message.type === 'joined') {
        const request = this.seatRequest;
        if (!request || message.requestId !== request.id) return;
        if (this.resuming && Date.now() >= this.reconnectUntil) {
          this.close();
          this.onStatus('expired');
          return;
        }
        if (!roomCode(message.roomId) || message.roomId !== roomCode(message.roomId) ||
          request.roomId && message.roomId !== request.roomId ||
          this.seat?.playerId && message.playerId !== this.seat.playerId ||
          typeof message.playerId !== 'string' || !message.playerId ||
          typeof message.token !== 'string' || !SEAT_TOKEN.test(message.token) ||
          message.room?.id !== message.roomId || !message.room.settings || !Array.isArray(message.room.members) ||
          !message.room.members.some(member => member?.id === message.playerId)) {
          const state = this.resuming ? 'expired' : 'failed';
          this.close();
          this.onStatus(state, '服务器返回的席位信息无效。');
          return;
        }
        clearTimeout(this.timer);
        this.seatRequest = null;
        this.seat = { endpoint: this.endpoint, roomId: message.roomId, token: message.token,
          playerId: message.playerId, confirmed: true };
        storeSeat(this.seat);
        const recovered = this.resuming;
        this.resuming = false;
        this.reconnectUntil = 0;
        this.attempt = 0;
        this.onMessage({ ...message, recovered });
        if (recovered) this.onStatus('recovered');
        return;
      } else if (message.type === 'left') {
        if (!this.seat || message.roomId !== this.seat.roomId ||
          (message.reason !== 'kicked' && (!this.leaveRequest || message.requestId !== this.leaveRequest))) return;
        this.seat = null;
        this.leaveRequest = null;
        storeSeat(null);
      } else if (message.type === 'error' && this.seatRequest?.id === message.requestId) {
        clearTimeout(this.timer);
        this.seatRequest = null;
        if (this.resuming) {
          this.close();
          this.onStatus('expired');
          return;
        }
      }
      this.onMessage(message);
    });
  }

  serverNow() { return Date.now() + this.offset; }

  send(type, fields = {}) {
    if (!this.open || this.socket?.readyState !== WebSocket.OPEN) return null;
    if (SEAT_TYPES.has(type) && this.seatRequest) return this.seatRequest.id;
    if (type === 'leave' && this.leaveRequest) return this.leaveRequest;
    if (type === 'input') {
      // State acknowledgements are included in snapshots. They don't need a separate round trip.
      if (this.socket.bufferedAmount > 32_768) return null;
      this.socket.send(JSON.stringify({ ...fields, v: PROTOCOL_VERSION, type }));
      return true;
    }
    const requestId = String(++this.sequence);
    const seatOperation = SEAT_TYPES.has(type);
    this.socket.send(JSON.stringify({ ...fields, v: PROTOCOL_VERSION, type, requestId,
      ...(seatOperation ? { worldVersion: WORLD_VERSION } : {}) }));
    if (seatOperation) {
      this.seatRequest = { id: requestId, roomId: fields.roomId };
      const socket = this.socket;
      if (type !== 'resume') this.timer = setTimeout(() => this.lost(socket), 5_000);
    }
    if (type === 'leave') this.leaveRequest = requestId;
    return requestId;
  }

  ping() {
    const time = Date.now();
    const id = this.send('ping', { time });
    this.pendingPing = id ? { id, time } : null;
  }

  lost(socket) {
    if (this.socket !== socket) return;
    this.stopTransport();
    this.failed();
  }

  failed() {
    if (this.retryOpening && this.attempt < 2) {
      const delay = 500 * 2 ** this.attempt;
      this.attempt++;
      this.onStatus('connecting', `尚未收到公网服务器应答，即将进行第 ${this.attempt + 1}/3 次连接。`);
      this.timer = setTimeout(() => this.dial(), delay);
      return;
    }
    if (!this.seat) { this.onStatus('failed'); return; }
    if (!this.reconnectUntil) this.reconnectUntil = Date.now() + RECONNECT_MS;
    const remaining = this.reconnectUntil - Date.now();
    if (remaining <= 0) {
      this.close();
      this.onStatus('expired');
      return;
    }
    this.onStatus('reconnecting');
    const delay = Math.min(remaining, 500 * 2 ** Math.min(this.attempt++, 2));
    this.timer = setTimeout(() => this.dial(), delay);
  }

  stopTransport() {
    clearTimeout(this.timer);
    clearInterval(this.heartbeat);
    const socket = this.socket;
    this.socket = null;
    this.open = false;
    this.roomOptions = null;
    this.seatRequest = null;
    this.leaveRequest = null;
    this.pendingPing = null;
    if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
  }

  close({ keepSeat = false } = {}) {
    this.stopTransport();
    this.retryOpening = false;
    this.seat = null;
    this.resuming = false;
    this.reconnectUntil = 0;
    if (!keepSeat) storeSeat(null);
  }
}
