import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createClubServer } from '../server/index.mjs';
import { Match } from '../server/match.mjs';
import { createFlightState } from '../src/club/shared/flight.js';
import { launchBrowser } from './browser.mjs';
import { clubRequest } from './helpers/club-wire.mjs';

// Keep the three test pilots at reproducible positions. The match applies its
// normal fixed steps, authoritative lock, damage, emit and snapshot logic.
const step = Match.prototype.step;
let crossed = false;
Match.prototype.step = function (now) {
  for (const player of this.players.values()) {
    const position = {
      '锁定验收': [-65, 60, 20],
      '01 练习机': [-12, 60, crossed ? 48 : 20],
      '02 练习机': [-32, 60, crossed ? 20 : 37],
    }[player.member.name];
    if (position) player.flight = createFlightState(...position, 0);
  }
  step.call(this, now);
};

const server = createClubServer({ staticDir: resolve('dist/pages-v15'), countdownMs: 180 });
const { port } = await server.listen(0);
const origin = `http://127.0.0.1:${port}/`;
const peers = [];
let browser;

async function rival(roomId, name) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  peers.push(socket);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Test pilot could not get ready')), 7000);
    const send = (type, fields) => socket.send(JSON.stringify(clubRequest(type, fields)));
    let id;
    socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data);
      if (message.type === 'hello') send('join', { roomId, profile: { name } });
      if (message.type === 'joined') {
        id = message.playerId;
        const { team } = message.room.members.find(player => player.id === id);
        if (team === 'blue') send('ready', { ready: true, requestId: 'ready' });
        else send('team', { team: 'blue', requestId: 'team' });
      }
      if (message.requestId === 'team') send('ready', { ready: true, requestId: 'ready' });
      if (message.requestId === 'ready' || message.type === 'error') {
        clearTimeout(timeout);
        if (message.type === 'error') reject(new Error(message.code));
        else resolve(id);
      }
    });
  });
}

try {
  browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 1220, height: 750 } });
  const errors = [], samples = [], launches = [], flareEvents = [], switchPackets = [], missileInputs = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('websocket', socket => {
    socket.on('framesent', frame => {
      const message = JSON.parse(String(frame.payload));
      if (message.type === 'input' && message.nextTarget) switchPackets.push(message.seq);
      if (message.type === 'input' && message.missile) missileInputs.push(message.missile);
    });
    socket.on('framereceived', frame => {
      const message = JSON.parse(String(frame.payload));
      if (message.snapshot) samples.push(message.snapshot);
      if (message.event?.kind === 'missile') launches.push(message.event);
      if (message.event?.kind === 'flare') flareEvents.push(message.event);
      if (message.type === 'error') errors.push(message.code);
    });
  });
  await page.goto(origin);
  await page.locator('#clubHome [data-route="multi"]').click();
  const panel = page.locator('#clubPanel');
  await panel.locator('#clubConnectButton').filter({ hasText: '重新连接' }).waitFor();
  await panel.locator('#clubPilot').fill('锁定验收');
  await panel.locator('#clubCreate summary').click();
  await panel.locator('#clubCreateForm input[name="name"]').fill('V15 权威判定');
  await panel.getByRole('button', { name: '创建并加入房间' }).click();
  await panel.locator('#clubRoomCode').waitFor();
  const roomId = await panel.locator('#clubRoomCode').textContent();
  const first = await rival(roomId, '01 练习机');
  const second = await rival(roomId, '02 练习机');
  await panel.getByRole('button', { name: '准备', exact: true }).click();
  await panel.getByRole('button', { name: '开始对局' }).click();
  await page.locator('#clubHud').waitFor();
  const pilotId = await page.locator('body').getAttribute('data-club-player');
  const local = snapshot => snapshot.players.find(player => player.id === pilotId);
  const waitForLock = (phase, id) =>
    page.locator(`#airLockMarker[data-phase="${phase}"][data-target="${id}"]`).waitFor({ timeout: 5500 });
  await page.keyboard.down('KeyL');
  await waitForLock('acquiring', first);
  assert.ok(samples.some(sample => local(sample)?.airLock?.phase === 'acquiring'));
  crossed = true;
  await waitForLock('locked', first);
  assert.equal(local(samples.at(-1)).airLock.id, first, 'crossing still belongs to the originally acquired life');
  await page.keyboard.down('Tab');
  await page.locator('#clubScoreboard').waitFor();
  await page.keyboard.up('Tab');
  await page.locator('#clubScoreboard').waitFor({ state: 'hidden' });
  await page.keyboard.press('KeyT');
  await waitForLock('acquiring', second);
  const capturing = local(samples.at(-1)).airLock;
  assert.equal(capturing.id, second);
  assert.ok(capturing.progress < 1);
  assert.equal(switchPackets.length, 1);
  await waitForLock('locked', second);
  assert.equal(local(samples.at(-1)).airLock.phase, 'locked');
  assert.equal(await page.locator('#clubThreat').isVisible(), false, 'own lock is always separate from threat warnings');
  const pressTogether = (code, times) => page.evaluate(([code, times]) => {
    for (let i = 0; i < times; i++) {
      for (const type of ['keydown', 'keyup']) {
        document.activeElement.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true, cancelable: true }));
      }
    }
  }, [code, times]);
  const missileCount = count => page.locator('#clubMissileCount').filter({ hasText: count + '/2' }).waitFor({ timeout: 4000 });
  const flareCount = count => page.locator('#clubFlareCount').filter({ hasText: count + '/3' }).waitFor();
  await flareCount(3);
  await pressTogether('KeyK', 2);
  await missileCount(0);
  await page.locator('#clubMissileState').filter({ hasText: /冷却|装填/ }).waitFor();
  assert.deepEqual(missileInputs, [2], 'the two rapid taps survive one input packet');
  assert.deepEqual(launches.map(launch => [launch.station, launch.targetId]), [['left', second], ['right', second]]);
  assert.equal(launches[1].mountReadyAt - launches[0].mountReadyAt, 3000);
  await page.keyboard.up('KeyL');
  await page.keyboard.press('KeyK');
  await page.keyboard.press('KeyN');
  await flareCount(2);
  await pressTogether('KeyN', 2);
  await flareCount(0);
  assert.equal(flareEvents.length, 2);
  assert.ok(flareEvents[1].flareUntil > flareEvents[0].flareUntil);
  await missileCount(1);
  await missileCount(2);
  assert.equal(launches.length, 2, 'pressing with two empty racks does not queue a future shot');
  await page.keyboard.press('Escape');
  const pause = page.locator('#clubPanel:modal[data-view="match"]');
  await pause.waitFor();
  assert.equal(await pause.getByRole('button', { name: '切换难度' }).count(), 0);
  assert.deepEqual(errors, []);
  console.log('PASS online crossing and target switch, two guided shots in one input, sequential reload, 3 flares and multiplayer pause');
} finally {
  for (const peer of peers) peer.close();
  await browser?.close();
  await server.close();
  Match.prototype.step = step;
}
