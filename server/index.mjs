import { randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { MAX_ROOM_CAPACITY, PROTOCOL_VERSION, RECONNECT_MS, SNAPSHOT_HZ, SOCKET_PATH, TICK_HZ, WORLD_VERSION } from '../src/club/shared/protocol.js';
import { Rooms } from './rooms.mjs';

const defaultStaticDir = fileURLToPath(new URL('../dist/pages-v15/', import.meta.url));
const payloadLimit = 4096;
const maximumBacklog = 512 * 1024;
const tickInterval = 1000 / TICK_HZ;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webp': 'image/webp',
  '.avif': 'image/avif', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.woff2': 'font/woff2',
  '.webm': 'video/webm', '.mp4': 'video/mp4', '.txt': 'text/plain; charset=utf-8' };

function inside(parent, file) {
  const path = relative(parent, file);
  return path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path);
}

function send(client, message, replaceable = false) {
  const socket = client.socket;
  if (socket.readyState !== WebSocket.OPEN) return 0;
  if (socket.bufferedAmount > maximumBacklog) {
    if (!replaceable || socket.bufferedAmount > maximumBacklog * 4) socket.terminate();
    return 0;
  }
  const data = typeof message === 'string' ? message : JSON.stringify(message);
  socket.send(data, { compress: replaceable });
  return Buffer.byteLength(data);
}

function originAllowed(request, allowedOrigins) {
  const origin = request.headers.origin;
  // Non-browser clients have no Origin header; browser connections must be same-host or explicitly allowed.
  if (!origin) return true;
  if (allowedOrigins.has(origin)) return true;
  if (allowedOrigins.size > 0) return false;
  return origin === `http://${request.headers.host}` || origin === `https://${request.headers.host}`;
}

function tokenBucket(burst, perSecond, now) {
  let available = burst, last = now;
  return time => {
    available = Math.min(burst, available + Math.max(0, time - last) * perSecond / 1000);
    last = time;
    if (available < 1) return false;
    available -= 1;
    return true;
  };
}

export function createClubServer({
  staticDir = defaultStaticDir, allowedOrigins = [], countdownMs = 3000, socketPath = SOCKET_PATH,
  reconnectMs = RECONNECT_MS, maxRooms = 64, maxClients = 256, maxClientsPerIp = 48, heartbeatMs = 5000,
} = {}) {
  const permitted = new Set(allowedOrigins);
  const rooms = new Rooms({ countdownMs, reconnectMs, maxRooms,
    send: (client, message, replaceable) => { traffic += send(client, message, replaceable); } });
  const clients = new Set(), ips = new Map();
  const tickTimes = new Float64Array(300);
  let tick = 0, loop = null, heartbeat = null, running = false, nextTick = 0;
  let traffic = 0, lastTraffic = 0, bytesPerSecond = 0;
  let closedWireBytes = 0, lastWireBytes = 0, wireBytesPerSecond = 0;
  let lastTrafficSample = performance.now();
  const resetTraffic = () => {
    const now = performance.now();
    const elapsed = Math.max(1, now - lastTrafficSample) / 1000;
    const wire = [...clients].reduce((sum, client) => sum + client.connection.bytesWritten, closedWireBytes);
    bytesPerSecond = Math.round((traffic - lastTraffic) / elapsed);
    wireBytesPerSecond = Math.round((wire - lastWireBytes) / elapsed);
    lastTraffic = traffic;
    lastWireBytes = wire;
    lastTrafficSample = now;
  };
  function stats() {
    const samples = [...tickTimes.subarray(0, Math.min(tick, tickTimes.length))].sort((a, b) => a - b);
    return { ok: true, version: PROTOCOL_VERSION, worldVersion: WORLD_VERSION, rooms: rooms.rooms.size, clients: clients.size, tick,
      tickHz: TICK_HZ, snapshotHz: SNAPSHOT_HZ,
      tickP95Ms: samples[Math.floor(samples.length * 0.95)] ?? 0, bytesPerSecond, wireBytesPerSecond };
  }
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 8000 }, async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    let path;
    try {
      path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (path.includes('\0') || path.includes('\\')) throw new Error('Invalid path');
    } catch {
      response.writeHead(400).end();
      return;
    }
    if (path === '/healthz' || path === '/health') {
      response.writeHead(200, { 'Content-Type': types['.json'], 'Cache-Control': 'no-store' });
      response.end(request.method === 'HEAD' ? undefined : JSON.stringify(stats()));
      return;
    }
    if (!staticDir) {
      response.writeHead(404).end();
      return;
    }
    let file, info;
    try {
      const root = await realpath(staticDir);
      const relativePath = path === '/' ? 'index.html' : path.slice(1);
      if (relativePath.split('/').some(segment => segment.startsWith('.'))) {
        response.writeHead(404).end();
        return;
      }
      const candidate = resolve(root, relativePath);
      if (!inside(root, candidate)) {
        response.writeHead(404).end();
        return;
      }
      file = await realpath(candidate);
      if (!inside(root, file)) {
        response.writeHead(404).end();
        return;
      }
      info = await stat(file);
      if (!info.isFile() || !types[extname(file)]) throw new Error('Unsupported file');
    } catch {
      response.writeHead(404, { 'Content-Type': types['.txt'] })
        .end(path === '/' ? '游戏页面尚未构建。请在项目根目录执行 npm run build。' : 'Not found');
      return;
    }
    if (response.destroyed) return;
    response.writeHead(200, { 'Content-Type': types[extname(file)], 'Content-Length': info.size,
      'Cache-Control': extname(file) === '.html' ? 'no-cache' : 'public, max-age=3600' });
    if (request.method === 'HEAD') response.end();
    else {
      response.setTimeout(15_000, () => response.destroy());
      try {
        await pipeline(createReadStream(file), response);
      } catch {
        // Pipeline closes the stream and response on read errors and client disconnects.
      }
    }
  });

  const wss = new WebSocketServer({ noServer: true, autoPong: false, maxPayload: payloadLimit,
    maxBufferedChunks: 256, maxFragments: 64, perMessageDeflate: {
    // Compress the public snapshots only. Control messages and seat tokens stay outside the compression stream.
    serverNoContextTakeover: true, clientNoContextTakeover: true, threshold: 1024,
    zlibDeflateOptions: { level: 3, memLevel: 6 }, concurrencyLimit: 12,
  } });
  server.on('upgrade', (request, socket, head) => {
    function reject(status) {
      socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    }
    if (request.url !== socketPath) return reject('404 Not Found');
    if (!originAllowed(request, permitted)) return reject('403 Forbidden');
    const ip = socket.remoteAddress ?? 'unknown';
    if (clients.size >= maxClients || (ips.get(ip) ?? 0) >= maxClientsPerIp) return reject('503 Service Unavailable');
    wss.handleUpgrade(request, socket, head, ws => {
      const now = Date.now();
      const client = { socket: ws, connection: socket, strikes: 0, roomId: null, playerId: null };
      const clock = performance.now();
      const inputLimit = tokenBucket(80, 65, clock), commandLimit = tokenBucket(14, 7, clock);
      const frameLimit = tokenBucket(94, 72, clock), pingLimit = tokenBucket(8, 4, clock);
      clients.add(client);
      ips.set(ip, (ips.get(ip) ?? 0) + 1);
      let heartbeatAt, heartbeatToken;
      ws.on('ping', data => {
        if (ws.readyState !== WebSocket.OPEN) return;
        if (!pingLimit(performance.now()) || ws.bufferedAmount > maximumBacklog) ws.terminate();
        else ws.pong(data);
      });
      ws.on('pong', data => {
        if (!heartbeatToken?.equals(data)) return;
        heartbeatToken = null;
        rooms.recordLatency(client, Math.round(performance.now() - heartbeatAt));
      });
      client.checkHeartbeat = () => {
        if (heartbeatToken || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount > maximumBacklog) {
          ws.terminate();
          return;
        }
        heartbeatAt = performance.now();
        heartbeatToken = randomBytes(8);
        ws.ping(heartbeatToken);
      };
      ws.on('message', (payload, binary) => {
        if (ws.readyState !== WebSocket.OPEN) return;
        const receivedAt = performance.now();
        const time = Date.now();
        let data;
        const framesAllowed = frameLimit(receivedAt);
        if (framesAllowed && !binary) {
          try { data = JSON.parse(payload.toString()); } catch {}
        }
        const allowed = framesAllowed && (data?.type === 'input' ? inputLimit : commandLimit)(receivedAt);
        if (!allowed) {
          if (client.strikes++ === 0) rooms.respond(client, 'error', { code: 'rate-limited', message: 'Too many requests.' }, time);
          if (client.strikes > 12) ws.close(1008, 'Rate limit');
          return;
        }
        if (client.strikes) client.strikes--;
        try {
          rooms.handle(client, data, time);
        } catch (error) {
          console.error('Dudu Air request failed:', error.name);
          rooms.respond(client, 'error', { code: 'internal-error', message: 'The server could not complete this request.' }, time);
        }
      });
      ws.on('close', () => {
        closedWireBytes += socket.bytesWritten;
        clients.delete(client);
        const count = (ips.get(ip) ?? 1) - 1;
        if (count) ips.set(ip, count);
        else ips.delete(ip);
        rooms.disconnect(client, Date.now());
      });
      ws.on('error', () => {});
    rooms.respond(client, 'hello', { worldVersion: WORLD_VERSION, tickHz: TICK_HZ, snapshotHz: SNAPSHOT_HZ, reconnectMs,
      roomOptions: { maxCapacity: MAX_ROOM_CAPACITY, allowLateJoin: true } }, now);
    });
  });

  function advance() {
    const present = performance.now();
    const sampleEvery = TICK_HZ / SNAPSHOT_HZ;
    // Keep a fixed simulation step and cap catch-up after a stalled host.
    if (present - nextTick > 4 * tickInterval) nextTick = present - 4 * tickInterval;
    while (nextTick <= present) {
      const start = performance.now();
      const now = Date.now() - Math.max(0, Math.round(present - nextTick));
      tick++;
      rooms.tick(now, tick % sampleEvery === 0);
      tickTimes[(tick - 1) % tickTimes.length] = performance.now() - start;
      nextTick += tickInterval;
    }
    if (running) loop = setTimeout(advance, Math.max(1, nextTick - performance.now()));
  }

  let trafficTimer;
  async function listen(port = 8787, host = '127.0.0.1') {
    await new Promise((resolveListen, rejectListen) => {
      server.once('error', rejectListen);
      server.listen(port, host, () => {
        server.removeListener('error', rejectListen);
        resolveListen();
      });
    });
    running = true;
    nextTick = performance.now();
    advance();
    heartbeat = setInterval(() => {
      for (const client of clients) client.checkHeartbeat();
    }, heartbeatMs);
    trafficTimer = setInterval(resetTraffic, 1000);
    return server.address();
  }

  async function close() {
    running = false;
    clearTimeout(loop);
    clearInterval(heartbeat);
    clearInterval(trafficTimer);
    for (const client of clients) client.socket.terminate();
    await Promise.all([new Promise(done => wss.close(done)), new Promise(done => {
      server.close(done);
      server.closeAllConnections();
    })]);
  }

  return { listen, close, stats };
}

export function accessUrls(address, { preferLocal = false } = {}) {
  const { address: host, port } = address;
  if (host === '0.0.0.0' || host === '::') {
    const interfaces = Object.entries(networkInterfaces()).flatMap(([name, records]) =>
      records.filter(record => record.family === 'IPv4' && !record.internal).map(record => ({ name, ip: record.address })));
    const preference = ({ name, ip }) => {
      const local = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
      const virtual = /virtual|vmware|vmnet|vpn|tailscale|vethernet|wsl|docker/i.test(name);
      return Number(local) * 2 + Number(!virtual);
    };
    if (preferLocal) interfaces.sort((a, b) => preference(b) - preference(a));
    return ['127.0.0.1', ...new Set(interfaces.map(record => record.ip))].map(value => `http://${value}:${port}/`);
  }
  return [`http://${host.includes(':') ? `[${host}]` : host}:${port}/`];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const env = process.env;
  const host = env.DUDU_HOST ?? (process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1');
  const port = Number(env.DUDU_PORT ?? 8815);
  const socketPath = env.DUDU_SOCKET_PATH ?? SOCKET_PATH;
  const server = createClubServer({
    staticDir: env.DUDU_STATIC_DIR === '' ? null : env.DUDU_STATIC_DIR ?? defaultStaticDir,
    socketPath,
    allowedOrigins: (env.DUDU_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean),
    maxClientsPerIp: Number(env.DUDU_MAX_CLIENTS_PER_IP ?? 48),
  });
  try {
    const address = await server.listen(port, host);
    console.log(`Dudu Air V15 | 房间协议 ${PROTOCOL_VERSION} | 地图 ${WORLD_VERSION} | WebSocket ${socketPath}`);
    for (const url of accessUrls(address, { preferLocal: true })) console.log(url);
    console.log(address.address === '0.0.0.0' || address.address === '::'
      ? '同一局域网的设备打开上方同一个局域网地址，在「多人联机」建房或输入房间号。'
      : '本机模式。两个浏览器打开上方同一地址，在「多人联机」建房或输入房间号。');
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close());
  } catch (error) {
    console.error('Dudu Air 启动失败。', error.code ?? error.message);
    process.exitCode = 1;
  }
}
