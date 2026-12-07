import './club.css';
import { silenceGroundAlert } from '../../ui/ground-alert.js';
import { $, camera, canvas } from '../../core/renderer.js';
import { clamp } from '../../core/math.js';
import { keys } from '../../simulation/flight-context.js';
import { resetTime } from '../../simulation/timestep.js';
import { padInput, clearPadInput } from '../../state/gamepad.js';
import { uiState } from '../../state/ui.js';
import { viewState } from '../../state/session.js';
import { release } from '../../ui/input-reset.js';
import { pilotFlightInput } from '../../ui/joystick.js';
import { refresh } from '../../ui/instruments.js';
import { openNavigation } from '../../ui/navigation.js';
import { sampleQuality } from '../../ui/quality.js';
import { getPilotProfile, setPilotName } from '../personal/profile.js';
import { liveryItem, randomPilotName, wardrobeItem } from '../personal/catalog.js';
import { openSettings } from '../input-settings.js';
import { NEUTRAL_INPUT } from '../shared/flight.js';
import { MAP_DEPTH, MAP_WIDTH, worldDelta } from '../shared/world.js';
import { ClubConnection, PUBLIC_GAME_PAGE, connectionModeFor, defaultLanEndpoint, entryUrl, inviteUrl,
  readInvite, requiresLanEntry, resolveEndpoint, roomCode, savedSeat, trustedInviteEndpoint } from './connection.js';
import { ClubHud } from './hud.js';
import { clubActive, setClubActive } from './mode.js';
import { ClubPanel, phaseLabel } from './panels.js';
import { FlightTimeline, FLIGHT_STEP } from './timeline.js';
import { ClubVisuals } from './visuals.js';
import { localBuild } from '../local-build.js';
import { actionForKey, nativeFocusKey, nativeKeyChord } from '../../ui/input-bindings.js';
import { playAirLockCue, snapshotAirLock } from '../../ui/air-lock-display.js';
import { exitLockPractice } from '../../ui/lock-practice.js';
import { exitChallenge } from '../../ui/challenge.js';
import { PracticeDuel, DUEL_PLAYER } from '../shared/practice-duel.js';

const ENDPOINT_SETTINGS = localBuild ? 'dudu-air-v15-connection' : 'dudu-air-v15-public-connection';
const readyText = new Map([
  ['room-full', '这个房间已满员。'], ['room-not-found', '房间不存在或已经关闭。'],
  ['bad-password', '房间密码不正确。'], ['unbalanced', '这样会让红蓝队人数相差超过一人。'],
  ['not-ready', '还有飞行员未准备或未连接。'], ['not-enough-players', '至少需要两位飞行员。'],
  ['match-in-progress', '房间正在对局，请等待下一局或选择其他房间。'],
  ['invalid-settings', '房间配置不在有效范围内。请检查密码、人数和对局规则。'],
  ['invalid-name', '请输入有效的房间名或飞行员名字。'],
  ['invalid-profile', '请检查飞行员名字与外观资料后重试。'], ['host-only', '房主可以执行此操作。'],
  ['phase', '当前阶段无法执行此操作。'], ['rate-limited', '操作过于频繁，请稍候。'],
  ['resume-invalid', '重连已过期，可以重新加入房间。'], ['version', '服务器与当前游戏的房间协议不兼容。'],
  ['member-unavailable', '该飞行员目前无法管理。'], ['room-limit', '服务器暂时无法创建更多房间。'],
  ['result-pending', '请确认上一局结算，再准备下一轮。'],
]);

const blockedButtons = '#play,#restartFlight,#challengeRestart,#modeBtn,#bail,#photoButton,#model,#challengeMenu,#navChallenge,#challengeExit,#crashRestart,#backModel,#soloFlare,#clubEntry,#regionShortcut,#setRoute,#clearRoute,#cam,#fp,.chartPin';
const controlKeys = /^(Key[WASDECRHFMGPJKLNBT]|Digit[1-6]|Shift(Left|Right)|Space|Bracket(Left|Right))$/;
const moveKeys = /^(Key[WASDB]|Shift(Left|Right)|KeyJ|TouchGun|KeyL)$/;
const flightStepMs = FLIGHT_STEP * 1000;

function configuredPublic() {
  return globalThis.DUDU_AIR_PUBLIC_ENDPOINT ?? document.querySelector('meta[name="dudu-club-endpoint"]')?.content ?? '';
}

function configuredPublicPage() {
  return globalThis.DUDU_AIR_PUBLIC_PAGE ?? document.querySelector('meta[name="dudu-club-page"]')?.content ?? PUBLIC_GAME_PAGE;
}

function readPreference() {
  try {
    const state = JSON.parse(localStorage.getItem(ENDPOINT_SETTINGS));
    return Object.fromEntries(['mode', 'public', 'lan', 'lanEntry'].filter(key => typeof state?.[key] === 'string').map(key => [key, state[key]]));
  }
  catch { return {}; }
}

function describe(member) {
  const skin = wardrobeItem('skin', member.appearance?.skin);
  const livery = liveryItem(member.livery);
  const items = [skin.name, livery.name];
  for (const slot of ['hat', 'top']) if (member.appearance?.[slot] && member.appearance[slot] !== 'none') {
    items.push(wardrobeItem(slot, member.appearance[slot]).name);
  }
  const preview = document.createElement('small');
  const sample = document.createElement('i');
  sample.className = 'club-appearance-swatch';
  sample.setAttribute('aria-hidden', 'true');
  const hex = color => `#${color.toString(16).padStart(6, '0')}`;
  sample.style.setProperty('--pilot-skin', hex(skin.colors[0]));
  sample.style.setProperty('--paint-main', hex(livery.colors[0]));
  sample.style.setProperty('--paint-trim', hex(livery.colors[1]));
  preview.append(sample, document.createTextNode(items.join(' · ')));
  return preview;
}

function pointerDirection(from, to) {
  if (!from || !to) return '';
  const dx = worldDelta(to.x - from.x, MAP_WIDTH);
  const dz = worldDelta(to.z - from.z, MAP_DEPTH);
  const delta = Math.atan2(-dz, dx) - from.heading;
  if (Math.cos(delta) > .72) return '前方';
  if (Math.cos(delta) < -.72) return '后方';
  return Math.sin(delta) > 0 ? '左侧' : '右侧';
}

class ClubClient {
  constructor({ onExit, playSound, updateFlightAudio, emitFlares, clearFlares, rumble }) {
    this.onExit = onExit;
    this.sound = playSound;
    this.rumble = rumble;
    this.publicPage = localBuild ? '' : configuredPublicPage();
    this.publicEndpoint = localBuild ? '' : configuredPublic();
    this.lanOnly = localBuild || !this.publicEndpoint;
    this.preferences = readPreference();
    const defaultMode = defaultLanEndpoint(location.href, this.publicPage) ? 'lan' : 'public';
    this.mode = this.lanOnly ? 'lan' : ['public', 'lan'].includes(this.preferences.mode) ? this.preferences.mode : defaultMode;
    this.endpoint = this.addressFor(this.mode);
    this.status = 'idle';
    this.rooms = [];
    this.countdownJoins = [];
    this.timeline = new FlightTimeline();
    this.queue = { missile: 0, flare: 0, stunt: null };
    this.missileVoices = new Map();
    this.connection = new ClubConnection(message => this.onMessage(message), (state, detail) => this.onStatus(state, detail));
    this.panel = new ClubPanel({
      back: () => this.back(), press: (action, value) => this.press(action, value),
      connect: (value, mode) => this.connect(value, mode), connectionMode: mode => this.setMode(mode),
      join: (id, secret) => this.join(id, secret), create: (name, settings) => this.create(name, settings),
      update: settings => this.send('update', { settings }),
    });
    this.hud = new ClubHud(action => this.hudAction(action));
    this.visuals = new ClubVisuals({ updateFlightAudio, emitFlares, clearFlares });

    const neutralInClub = () => { if (clubActive()) this.neutral(); };
    window.addEventListener('blur', neutralInClub);
    window.addEventListener('gamepaddisconnected', neutralInClub);
    document.addEventListener('dudu-orientation-change', neutralInClub);
    document.addEventListener('dudu-bindings-change', neutralInClub);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        neutralInClub();
        this.clearMissileVoices();
      }
    });
    window.addEventListener('pagehide', neutralInClub);
    document.addEventListener('keydown', event => this.captureKey(event), true);
    window.addEventListener('keyup', event => {
      if (actionForKey(event.code) === 'Tab') this.hud.holdScore('keyboard', false);
    }, true);
    document.addEventListener('click', event => this.captureClick(event), true);
    document.addEventListener('pointerdown', event => {
      if (clubActive() && event.target.closest('#toolsMenu summary')) this.neutral();
    }, true);
  }

  addressFor(mode) {
    if (mode === 'lan' && this.routeFor(mode)) return this.preferences.lanEntry ?? '';
    return this.preferences[mode] ?? (mode === 'lan' ? defaultLanEndpoint(location.href, this.publicPage) : this.publicEndpoint);
  }

  routeFor(mode) {
    if (mode === 'lan' && requiresLanEntry(location.href, this.publicPage)) return 'lan-entry';
    if (location.protocol === 'file:') return 'public-entry';
    return '';
  }

  setMode(mode) {
    this.mode = this.lanOnly || mode === 'lan' ? 'lan' : 'public';
    this.endpoint = this.addressFor(this.mode);
    this.confirmInviteAddress = false;
    this.panel.setMessage('');
    this.connection.close();
    this.status = 'idle';
    this.rooms = [];
    this.paintLobby();
  }

  connect(value, mode, seat = null, { remember = !seat } = {}) {
    if (this.lanOnly) mode = 'lan';
    const route = this.routeFor(mode);
    if (route) {
      this.openEntry(route, value);
      return;
    }
    try {
      this.endpoint = resolveEndpoint(value, location.href);
    } catch (error) {
      this.panel.setMessage(error.message, 'error');
      return;
    }
    this.mode = mode === 'lan' ? 'lan' : 'public';
    this.confirmInviteAddress = false;
    if (remember) {
      this.preferences = { ...this.preferences, mode: this.mode, [this.mode]: this.endpoint };
      try { localStorage.setItem(ENDPOINT_SETTINGS, JSON.stringify(this.preferences)); } catch { /* Optional connection preference. */ }
    }
    this.rooms = [];
    this.resumeRoomId = seat?.roomId ?? null;
    this.panel.configureAddress(this.mode, this.endpoint);
    this.connection.connect(this.endpoint, seat, { retryOpening: this.mode === 'public' });
  }

  openEntry(route, value) {
    const field = this.panel.section('clubJoin')?.elements.roomId;
    if (field?.value && !roomCode(field.value)) {
      this.panel.setMessage('请输入有效的 6 位房间号。', 'error');
      field.focus();
      return;
    }
    try {
      const code = roomCode(field?.value) || this.initialInvite?.roomId;
      if (route === 'public-entry') {
        const url = entryUrl(this.publicPage, this.endpoint || this.publicEndpoint, code);
        if (new URL(url).protocol !== 'https:') throw new Error('公网游戏地址须使用 HTTPS。');
        location.assign(url);
      } else {
        const input = entryUrl(value, '', code);
        const endpoint = new URL(value).searchParams.get('club') ?? '';
        const url = entryUrl(input, endpoint, code);
        if (requiresLanEntry(url, this.publicPage)) throw new Error('请填写局域网房主提供的游戏地址。');
        this.preferences = { ...this.preferences, lanEntry: url.replace(/[?#].*$/, '') };
        try { localStorage.setItem(ENDPOINT_SETTINGS, JSON.stringify(this.preferences)); } catch { /* Optional. */ }
        location.assign(url);
      }
    } catch (error) { this.panel.setMessage(error.message, 'error'); }
  }

  autoInvite() {
    let invite;
    try { invite = readInvite(location.href); }
    catch (error) {
      this.openLobby(null, false);
      this.panel.setMessage(error.message, 'error');
      return;
    }
    if (location.protocol === 'file:') {
      if (invite) this.openLobby(invite, false);
      return;
    }
    const seat = savedSeat();
    if (seat && (!invite || (!invite.roomId || invite.roomId === seat.roomId) && (!invite.endpoint || invite.endpoint === seat.endpoint))) {
      this.openLobby(invite, false);
      let endpoint;
      try { endpoint = resolveEndpoint(seat.endpoint, location.href); }
      catch { this.connection.close(); this.panel.setMessage('上次连接的地址无效，请重新连接。', 'error'); return; }
      const mode = this.lanOnly ? 'lan' : connectionModeFor(endpoint, location.href, this.publicEndpoint);
      if (!this.routeFor(mode) && (seat.confirmed === true || this.trustedEndpoint(endpoint))) {
        this.connect(endpoint, mode, seat);
      } else {
        this.openLobby(invite ?? { endpoint, roomId: seat.roomId }, false);
      }
    } else if (invite) this.openLobby(invite);
  }

  trustedEndpoint(endpoint) {
    return trustedInviteEndpoint(endpoint, location.href, this.publicPage, this.publicEndpoint);
  }

  openLobby(invite = null, autoConnect = true) {
    if (clubActive()) {
      if (this.room?.phase === 'playing') this.openMatch();
      return;
    }
    const home = $('clubHome');
    if (home?.open) home.close();
    this.neutral();
    this.visuals.updateFlightAudio?.(camera, false, 0, 0);
    this.initialInvite = invite;
    if (invite?.endpoint) {
      this.endpoint = invite.endpoint;
      this.confirmInviteAddress = !this.trustedEndpoint(invite.endpoint);
      this.mode = this.lanOnly ? 'lan' : connectionModeFor(invite.endpoint, location.href, this.publicEndpoint);
      if (this.routeFor(this.mode) === 'lan-entry') this.endpoint = new URL('/', invite.endpoint.replace(/^ws/, 'http')).href;
    }
    const route = this.routeFor(this.mode);
    this.paintLobby();
    if (autoConnect && !route && this.endpoint && this.status === 'idle' && !this.confirmInviteAddress) {
      const endpoint = invite ? invite.endpoint || (this.trustedEndpoint(this.endpoint) ? this.endpoint : '') : this.endpoint;
      if (endpoint) this.connect(endpoint, this.mode, null, { remember: !invite });
    }
    if (this.confirmInviteAddress && !route) {
      this.panel.setMessage('请核对邀请中的服务器地址，再点击连接。');
    } else if (invite?.roomId && !this.panel.message.textContent) {
      this.panel.setMessage(route ? `已填入房间号 ${invite.roomId}，打开游戏页后可继续加入。`
        : `邀请房间 ${invite.roomId} 已填入。连接后确认加入，私密房需要密码。`);
    }
  }

  paintLobby() {
    this.panel.lobby({ endpoint: this.endpoint, mode: this.mode, roomId: this.initialInvite?.roomId, name: getPilotProfile().name,
      route: this.routeFor(this.mode), localBuild: this.lanOnly });
    this.panel.connectionState(this.status, this.mode, this.connection.rtt, this.connection.roomOptions);
    this.panel.roomList(this.rooms, this.status === 'connected');
  }

  onStatus(state, detail) {
    this.status = state === 'recovered' ? 'connected' : state;
    if (state === 'reconnecting') {
      this.neutral();
      this.panel.reconnect();
      this.panel.setMessage('正在尝试重新连接。');
      if (!this.reconnectSound) this.sound?.('disconnect');
      this.reconnectSound = true;
      return;
    }
    if (state === 'recovered') {
      this.reconnectSound = false;
      this.sound?.('reconnect');
      if (this.room?.phase === 'playing') this.hud.notice('连接已恢复');
      else this.panel.setMessage('连接已恢复。');
      return;
    }
    if (state === 'expired') {
      const oldId = this.room?.id ?? this.initialInvite?.roomId ?? this.resumeRoomId;
      this.resumeRoomId = null;
      this.cleanup();
      this.initialInvite = oldId ? { roomId: oldId } : null;
      this.status = 'failed';
      this.panel.close();
      this.paintLobby();
      this.panel.setMessage(detail || '重连席位已失效，可重新连接并加入房间。', 'error');
      return;
    }
    if (state === 'failed' && clubActive()) this.cleanup();
    this.paintLobby();
    if (state === 'connected') {
      this.panel.setMessage(this.initialInvite?.roomId ? `已连接。可加入房间 ${this.initialInvite.roomId}。` : '');
      this.send('list');
    } else if (state === 'failed') {
      this.panel.setMessage(detail || '无法连接服务器。请检查地址和主机是否在线，再重试连接或切换连接方式。', 'error');
    } else if (state === 'connecting') this.panel.setMessage(detail || '');
  }

  send(type, fields) {
    const result = this.connection.send(type, fields);
    if (result === null && type !== 'input') this.panel.setMessage('请先连接服务器。', 'error');
    return result;
  }

  profile() {
    let record = getPilotProfile();
    if (!record.name) {
      const field = this.panel.section('clubPilot');
      if (!setPilotName(field?.value)) {
        this.panel.setMessage('联机需要飞行员名字。请输入 1–20 个有效字符，或选择随机取名。', 'error');
        field?.focus();
        return null;
      }
      record = getPilotProfile();
    }
    return { name: record.name, appearance: record.appearance, livery: record.liveryId };
  }

  join(value, password) {
    const roomId = roomCode(value);
    if (!roomId) { this.panel.setMessage('请输入有效的 6 位房间号。', 'error'); return; }
    const profile = this.profile();
    if (profile) this.send('join', { roomId, profile, ...(password ? { password } : {}) });
  }

  create(name, settings) {
    const profile = this.profile();
    if (profile) this.send('create', { name, settings, profile });
  }

  async copy(invite) {
    if (!this.room) return;
    let data;
    try { data = invite ? inviteUrl(location.href, this.endpoint, this.room.id, { mode: this.mode, publicPage: this.publicPage }) : this.room.id; }
    catch (error) { this.panel.setMessage(error.message, 'error'); return; }
    try {
      await navigator.clipboard.writeText(data);
      if (this.room) this.panel.setMessage(invite ? '邀请链接已复制。私密房密码请单独告知受邀者。' : '房间号已复制。');
    } catch {
      if (this.room) this.panel.setMessage(data, 'copy');
    }
  }

  press(action, value) {
    if (action === 'back') return this.back();
    if (action === 'leave') return this.leave();
    if (action === 'refresh') return this.send('list');
    if (action === 'copy-code' || action === 'invite') return this.copy(action === 'invite');
    if (action === 'room-join') return this.join(value);
    if (action === 'red' || action === 'blue') return this.send('team', { team: action });
    if (action === 'kick' || action === 'transfer') return this.send(action, { playerId: value });
    if (action === 'ready') {
      const member = this.room?.members.find(person => person.id === this.playerId);
      if (member) {
        this.send('ready', { ready: !member.ready });
        this.sound?.('ready');
      }
      return;
    }
    if (action === 'start') return this.send(action);
    if (this.duel && action === 'duel-difficulty') return this.panel.duelDifficulty(this.duel.difficulty);
    if (this.duel && action === 'duel-level' && this.panel.view === 'duel-difficulty') return this.startDuel(value);
    if (this.duel && (action === 'return' || action === 'duel-retry')) return this.startDuel();
    if (action === 'return') {
      const roundId = this.result?.roundId;
      return this.send(action, roundId ? { roundId } : undefined);
    }
    if (action === 'match-close') return this.panel.close();
    if (action === 'match-map') return this.showMap();
    if (action === 'match-stunts') {
      this.panel.close();
      if (!this.self?.grounded) $('stuntToggle').click();
      return;
    }
    if (action === 'match-brake') {
      this.showBrake = !this.showBrake;
      this.panel.dialog.querySelector('[data-action="match-brake"]')?.setAttribute('aria-pressed', String(this.showBrake));
      return;
    }
    if (action === 'match-settings') {
      this.panel.close();
      this.neutral();
      return openSettings();
    }
    if (action === 'random') {
      const field = this.panel.section('clubPilot');
      if (field) { field.value = randomPilotName(); field.focus(); }
    }
  }

  back() {
    if (this.panel.view === 'lobby' && this.panel.backToRooms()) return;
    if (this.duel && this.panel.view === 'duel-difficulty') {
      if (this.result) this.panel.results(this.room, this.playerId, this.result.result);
      else this.openMatch();
      this.panel.body.querySelector('[data-action="duel-difficulty"]')?.focus();
      return;
    }
    if (this.panel.view === 'match') { this.panel.close(); return; }
    if (this.duel) return this.leave();
    if (this.room || this.panel.view === 'reconnecting') {
      this.panel.setMessage('请选择“离开房间”退出。');
      return;
    }
    this.connection.close();
    this.panel.close();
    this.status = 'idle';
    this.onExit?.();
  }

  leave() {
    if (this.leaving) return;
    if (this.localRound) return this.finishLeave();
    this.neutral();
    this.leaving = true;
    if (!this.connection.resuming && this.connection.send('leave')) {
      this.panel.setMessage('正在离开房间…');
      clearTimeout(this.leaveTimer);
      this.leaveTimer = setTimeout(() => this.finishLeave(), 900);
    } else this.finishLeave();
  }

  finishLeave(reason) {
    clearTimeout(this.leaveTimer);
    const practice = this.duel?.teamSize;
    const melee = this.melee, returnToWatch = this.returnToWatch;
    const eye = melee ? camera.clone(false) : null;
    if (!this.localRound) this.connection.close();
    this.cleanup();
    this.panel.close();
    this.status = 'idle';
    this.leaving = false;
    if (melee) {
      melee.watch();
      returnToWatch(eye);
    } else if (reason === 'kicked') {
      this.openLobby(null, false);
      this.panel.setMessage('房主已将你移出房间。', 'error');
    } else this.onExit?.(practice);
    this.sound?.('leave');
  }

  cleanup() {
    clearTimeout(this.leaveTimer);
    this.leaving = false;
    clearInterval(this.inputTimer);
    this.inputTimer = null;
    this.duel = null;
    this.melee = this.returnToWatch = null;
    this.room = null;
    this.result = null;
    this.playerId = null;
    this.lastLife = null;
    this.lastAlive = null;
    this.watchedId = null;
    this.lastEvent = 0;
    this.countdownJoins = [];
    this.seq = 0;
    this.alerts = null;
    this.showBrake = false;
    this.nextThreatTone = 0;
    this.reconnectSound = false;
    setClubActive(false);
    document.body.classList.remove('club-active', 'club-combat', 'club-dead', 'club-no-weapons', 'club-practice');
    delete document.body.dataset.clubRoom;
    delete document.body.dataset.clubPlayer;
    delete document.body.dataset.clubPhase;
    this.matchMenuLabel(false);
    $('clubEntry').inert = false;
    this.clearMissileVoices();
    this.timeline.clear();
    this.visuals.leave();
    this.hud.hide();
    this.neutral();
    resetTime();
  }

  activateSeat(roomId) {
    setClubActive(true);
    document.body.classList.add('club-active');
    $('clubEntry').inert = true;
    document.body.dataset.clubRoom = roomId;
    document.body.dataset.clubPlayer = this.playerId;
  }

  get localRound() { return this.duel ?? this.melee; }

  enterLocalRound(round, playerId) {
    this.localFrameAt = null;
    this.localRemainder = 0;
    this.seq = this.lastEvent = this.nextThreatTone = 0;
    this.status = 'connected';
    this.playerId = playerId;
    this.activateSeat(round.room.id);
    document.body.classList.toggle('club-practice', Boolean(this.duel));
    this.updateRoom(round.room, true);
    this.acceptSnapshot(round.snapshot(), round.time);
    this.sound?.('start');
  }

  startDuel(difficulty = this.duel?.difficulty, teamSize = this.duel?.teamSize) {
    if (clubActive() && !this.duel) return;
    const nextRound = (this.duel?.room.roundId ?? 0) + 1;
    if (this.duel) this.clearRound();
    else {
      this.connection.close({ keepSeat: true });
      exitLockPractice();
      exitChallenge();
    }
    this.duel = new PracticeDuel(getPilotProfile(), nextRound, difficulty, teamSize);
    this.enterLocalRound(this.duel, DUEL_PLAYER);
  }

  startMeleeCombat(battle, entry, returnToWatch) {
    if (clubActive()) return false;
    this.connection.close({ keepSeat: true });
    this.melee = battle;
    this.returnToWatch = returnToWatch;
    const player = battle.join(entry);
    this.enterLocalRound(battle, player.member.id);
    return true;
  }

  advanceLocalRound(round, now, paused) {
    const elapsed = this.localFrameAt === null ? 0 : now - this.localFrameAt;
    this.localFrameAt = now;
    if (paused || elapsed < 0 || elapsed > 250) {
      if (this.duel) this.localRemainder = 0;
      return;
    }
    this.localRemainder += elapsed;
    while (this.room.phase === 'playing' && this.localRemainder + 1e-7 >= flightStepMs) {
      this.localRemainder = Math.max(0, this.localRemainder - flightStepMs);
      const snapshot = round.step(this.inputs()) ?? round.snapshot();
      this.clearQueuedActions();
      for (const event of round.takeEvents()) this.onEvent(event);
      if (this.room !== round.room) this.updateRoom(round.room);
      this.acceptSnapshot(snapshot, round.time);
    }
  }

  onMessage(message) {
    const { type, room, snapshot, event, serverTime } = message;
    if (type === 'rooms') {
      if (!Array.isArray(message.rooms)) return;
      this.rooms = message.rooms.filter(room => room && roomCode(room.id) && typeof room.name === 'string');
      this.panel.roomList(this.rooms, this.status === 'connected');
    } else if (type === 'pong') {
      this.panel.connectionState(this.status, this.mode, this.connection.rtt, this.connection.roomOptions);
      if (this.status === 'connected' && this.panel.view === 'lobby' && !document.hidden) this.send('list');
    } else if (type === 'joined') {
      const newSeat = this.playerId !== message.playerId;
      this.playerId = message.playerId;
      this.resumeRoomId = null;
      this.leaving = false;
      this.timeline.clear();
      if (newSeat) {
        this.lastEvent = 0;
        this.neutral();
      }
      this.seq = Math.max(this.seq ?? 0, snapshot?.players.find(player => player.id === this.playerId)?.ack ?? 0);
      this.status = 'connected';
      exitLockPractice();
      this.activateSeat(message.roomId);
      if (!this.inputTimer) this.inputTimer = setInterval(() => this.inputTick(), FLIGHT_STEP * 1000);
      this.updateRoom(room, true);
      if (snapshot) this.acceptSnapshot(snapshot, serverTime);
      if (!message.recovered) this.sound?.('join');
    } else if (type === 'room' && room && room.id === this.room?.id) {
      if (Number.isSafeInteger(room.revision) && room.revision > this.room.revision) this.updateRoom(room);
    } else if (type === 'snapshot' && snapshot && snapshot.roomId === this.room?.id) {
      this.acceptSnapshot(snapshot, serverTime);
    } else if (type === 'event' && event && event.roomId === this.room?.id) {
      this.onEvent(event);
    } else if (type === 'left' && (clubActive() || this.leaving)) {
      this.finishLeave(message.reason);
    } else if (type === 'error' && message.code !== 'stale-input') {
      const error = readyText.get(message.code) ?? `服务器拒绝了操作（${message.code}）。`;
      if (this.panel.dialog.open) this.panel.setMessage(error, 'error');
      else this.hud.notice(error, 'danger');
    }
  }

  updateRoom(room, joined = false) {
    const oldPhase = this.room?.phase;
    const oldRoomPhase = this.room?.roomPhase ?? oldPhase;
    const oldResult = this.result;
    this.room = room;
    this.result = Object.hasOwn(room, 'pendingResult') ? room.pendingResult
      : room.phase === 'results' && room.result ? { result: room.result } : null;
    document.body.dataset.clubPhase = room.phase;
    if (joined || oldPhase !== room.phase) this.matchMenuLabel(room.phase === 'playing');
    document.body.classList.toggle('club-no-weapons', room.settings.mode === 'free' && room.settings.showWeapons === false);
    document.body.classList.toggle('club-combat', room.settings.mode === 'team');
    if ((oldRoomPhase === 'playing' || oldRoomPhase === 'results') && (room.roomPhase ?? room.phase) === 'waiting') this.clearRound();
    if (this.result) {
      const firstView = this.panel.view !== 'results' || oldResult?.roundId !== this.result.roundId;
      if (firstView) {
        this.neutral();
        for (const dialog of document.querySelectorAll('dialog[open]')) if (dialog !== this.panel.dialog) dialog.close();
        this.clearMissileVoices();
      }
      const { result } = this.result;
      this.panel.results(room, this.playerId, result);
      if (firstView && !joined) {
        const team = result.players.find(player => player.id === this.playerId)?.team;
        this.sound?.(result.winner === 'draw' ? 'draw' : result.winner === team ? 'win' : 'loss');
      }
      return;
    }
    if (room.phase === 'waiting' || room.phase === 'countdown') {
      this.panel.waiting(room, this.playerId, describe, this.connection.roomOptions);
      if (room.phase === 'waiting' && oldPhase === 'countdown') {
        this.countdownJoins = [];
        this.panel.countdownJoin('');
        this.panel.setMessage('有飞行员离开，起飞已取消。');
      }
      if (room.phase === 'countdown' && oldPhase !== 'countdown') this.countdownSecond = 0;
    } else if (room.phase === 'playing' && (oldPhase !== 'playing' || joined)) {
      this.panel.close();
      this.neutral();
      this.visuals.enter();
      for (const message of this.countdownJoins) this.hud.announce(message, 'system');
      this.countdownJoins = [];
      $('status').textContent = phaseLabel(room.phase);
      $('progress').style.transform = 'scaleX(0)';
    }
  }

  clearRound() {
    this.timeline.clear();
    this.clearMissileVoices();
    this.visuals.leave();
    this.hud.hide();
    this.alerts = null;
    this.showBrake = false;
    this.neutral();
    document.body.classList.remove('club-dead');
    this.lastLife = this.lastAlive = null;
  }

  acceptSnapshot(snapshot, time) {
    if (snapshot.phase !== this.room?.phase || (snapshot.roundId !== undefined && snapshot.roundId !== this.room?.roundId)) return;
    if (!this.timeline.add(snapshot, time, this.playerId)) return;
    const self = this.self;
    if (!self) return;
    this.seq = Math.max(this.seq, self.ack ?? 0);
    if (self.alive !== this.lastAlive || self.lifeId !== this.lastLife) {
      const respawned = self.alive && this.lastAlive === false;
      this.lastLife = self.lifeId;
      this.lastAlive = self.alive;
      this.neutral({keepScore:true});
      document.body.classList.toggle('club-dead', !self.alive);
      document.body.classList.toggle('cockpit', self.alive && viewState.camMode === 4);
      if (respawned) viewState.first = true;
    }
    if (!self.alive) { this.alerts = null; return; }
    const incoming = self.threats?.length > 0 && snapshot.projectiles.some(p => {
      if (!self.threats.includes(p.id)) return false;
      const dx = worldDelta(self.x - p.x, MAP_WIDTH), dz = worldDelta(self.z - p.z, MAP_DEPTH), dy = self.y - p.y;
      const closing = dx * (p.vx - self.vx) + dy * (p.vy - self.vy) + dz * (p.vz - self.vz);
      return dx * dx + dy * dy + dz * dz <= 22 ** 2 && closing > 0;
    });
    const audible = !document.hidden && !this.panel.dialog.open && !document.querySelector('#clubSettings[open]');
    const lock = snapshotAirLock(self);
    const now = performance.now();
    if (audible && incoming && !this.alerts?.incoming && now >= (this.nextThreatTone ?? 0)) {
      this.sound?.('incoming');
      this.nextThreatTone = now + 6500;
    } else if (audible && !incoming) playAirLockCue(this.alerts?.lock, lock, this.sound);
    this.alerts = { incoming, lock };
  }

  get self() { return this.timeline.latest?.players.find(player => player.id === this.playerId); }

  playable() { return clubActive() && this.status === 'connected' && this.room?.phase === 'playing' && Boolean(this.self?.alive); }

  steering() {
    return this.playable() && !document.hidden && !uiState.wheel && !$('toolsMenu').open
      && !document.querySelector('dialog[open]');
  }

  weapons() { return this.room?.settings.mode === 'team' || this.room?.settings.showWeapons !== false; }

  inputs() {
    if (!this.steering() || this.leaving) return { ...NEUTRAL_INPUT };
    const weapons = this.weapons();
    const counted = this.timeline.latest?.weaponCapacity;
    return {
      ...pilotFlightInput(),
      gun: weapons && (keys.has('KeyJ') || keys.has('TouchGun') || padInput.gun),
      missile: weapons && (counted ? this.queue.missile : this.queue.missile > 0),
      flare: weapons && (counted ? this.queue.flare : this.queue.flare > 0),
      lock: this.room.settings.mode === 'team' && (keys.has('KeyL') || this.lockToggle), stunt: this.queue.stunt,
      ...(this.room.settings.mode === 'team' && this.self?.airLock && this.queue.nextTarget ? { nextTarget: true } : {}),
    };
  }

  inputTick(forceNeutral = false) {
    if (this.localRound) return;
    if (this.status !== 'connected' || this.room?.phase !== 'playing' || !this.self) return;
    const input = { ...(forceNeutral ? NEUTRAL_INPUT : this.inputs()), seq: ++this.seq };
    const sent = this.connection.send('input', input);
    if (sent) this.timeline.remember(input, this.self.lifeId);
    this.clearQueuedActions({ keepTarget: !sent });
  }

  clearQueuedActions({ keepTarget = false } = {}) {
    this.queue.missile = this.queue.flare = 0;
    this.queue.stunt = null;
    if (!keepTarget) this.queue.nextTarget = false;
  }

  neutral({keepScore = false} = {}) {
    if (!keepScore) this.hud.clearScore();
    release();
    clearPadInput();
    this.clearQueuedActions();
    this.lockToggle = false;
    if (this.localRound) {
      this.localRound.neutralize();
      if (this.duel) {
        this.localFrameAt = null;
        this.localRemainder = 0;
      }
    }
    if (this.room?.phase === 'playing') this.inputTick(true);
  }

  selectStunt(index) {
    if (!this.playable() || this.self?.grounded || !Number.isInteger(index) || index < 0 || index > 5) return false;
    this.queue.stunt = index;
    return true;
  }

  queueWeapon(action) {
    const capacity = this.timeline.latest?.weaponCapacity?.[action] ?? 1;
    this.queue[action] = Math.min(this.queue[action] + 1, capacity);
  }

  control(code) {
    if (!clubActive()) return false;
    if (document.querySelector('dialog[open]') || uiState.wheel) return true;
    if (code === 'Space' || code === 'KeyH') this.openMatch();
    else if (code === 'KeyM') this.showMap();
    else if (code === 'KeyF') this.cameraMode(4);
    else if (code === 'KeyC') this.cameraMode('cycle');
    else if (code === 'BracketLeft') this.spectate(-1);
    else if (code === 'BracketRight') this.spectate(1);
    else if (this.steering()) {
      if (moveKeys.test(code)) {
        if (code !== 'KeyJ' && code !== 'TouchGun' || this.weapons()) keys.add(code);
      } else if (code === 'KeyK' && this.weapons()) this.queueWeapon('missile');
      else if (code === 'KeyN' && this.weapons()) this.queueWeapon('flare');
        else if (code === 'KeyT' && this.duel?.teamSize !== 1 && this.room.settings.mode === 'team') this.queue.nextTarget = true;
      else if (/^Digit[1-6]$/.test(code)) this.selectStunt(Number(code.at(-1)) - 1);
    }
    return true;
  }

  captureKey(event) {
    if ((!clubActive() && !this.panel.dialog.open) || nativeKeyChord(event)) return;
    const { target } = event;
    const code = actionForKey(event.code);
    if (target.closest?.('input,select,textarea,[contenteditable],#hintChoices')) return;
    if (code === 'KeyR' && this.duel && this.panel.view !== 'duel-difficulty'
      && !document.querySelector('dialog[open]:not(#clubPanel),#toolsMenu[open]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) this.startDuel();
      return;
    }
    if (code === 'Tab' && !(event.code === 'Tab' && event.shiftKey) && this.room?.phase === 'playing' && this.status === 'connected'
      && !document.querySelector('dialog[open],#toolsMenu[open],#hintChoices:not([hidden])')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) this.hud.holdScore('keyboard', true);
      return;
    }
    if (nativeFocusKey(event)) return;
    const dialog = target.closest?.('dialog');
    if (code === 'Escape' && !document.querySelector('dialog[open]') && document.pointerLockElement !== canvas) {
      event.preventDefault(); this.openMatch(); return;
    }
    if (!code) return;
    if (!controlKeys.test(code)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat && !dialog) this.control(code);
  }

  captureClick(event) {
    if (!clubActive()) return;
    if (this.room?.phase === 'playing' && event.target.closest('#clubLobby')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      $('toolsMenu').open = false;
      $('toolsMenu').querySelector('summary').focus({preventScroll:true});
      this.openMatch();
      return;
    }
    const button = event.target.closest?.(blockedButtons);
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (button.id === 'regionShortcut') this.showMap();
    if (button.id === 'cam') this.cameraMode('cycle');
    if (button.id === 'fp') this.cameraMode(4);
  }

  cameraMode(mode) {
    if (!this.playable()) return;
    const previous = viewState.camMode;
    if (mode === 'cycle') viewState.camMode = (viewState.camMode + 1) % 5;
    else viewState.camMode = viewState.camMode === 4 ? viewState.oldView : 4;
    if (viewState.camMode === 4) viewState.oldView = previous;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
    viewState.first = true;
    refresh();
    $('status').textContent = this.melee ? '百机大战' : this.duel ? '单人练习' : '多人飞行';
  }

  gamepad(pad, pressed, held, dt, axes) {
    if (!clubActive() || document.querySelector('dialog[open]') || $('toolsMenu').open) return false;
    if (pressed(9)) { this.openMatch(); return true; }
    if (pressed(8)) this.hud.holdScore('gamepad', true);
    else if (!held(8)) this.hud.holdScore('gamepad', false);
    if (!this.self?.alive) {
      if (pressed(4)) this.spectate(-1);
      if (pressed(5)) this.spectate(1);
      return true;
    }
    if (!this.steering()) return true;
    const [flightX, flightY, lookX, lookY] = axes;
    padInput.x = flightX;
    padInput.y = flightY;
    padInput.boost = held(6);
    padInput.brake = held(14);
    padInput.gun = this.weapons() && held(7);
    if (pressed(6)) this.rumble?.('boost');
    if (pressed(1)) this.cameraMode('cycle');
    if (pressed(2)) this.cameraMode(4);
    if (pressed(3)) $('stuntToggle').click();
    if (pressed(15) && this.weapons()) this.queueWeapon('flare');
    if (pressed(5) && this.weapons()) this.queueWeapon('missile');
    if (pressed(11) && this.room.settings.mode === 'team') this.lockToggle = !this.lockToggle;
        if (pressed(10) && this.duel?.teamSize !== 1 && this.room.settings.mode === 'team') this.queue.nextTarget = true;
    viewState.orbit -= lookX * dt * 1.72;
    viewState.elevation = clamp(viewState.elevation + lookY * dt * 1.075, -.43, .85);
    return true;
  }

  matchMenuLabel(playing) {
    $('clubLobby').querySelector('span').textContent = playing ? '对局菜单' : '多人联机';
  }

  openMatch() {
    if (this.room?.phase !== 'playing' || this.status !== 'connected') return;
    this.neutral();
    const alive = Boolean(this.self?.alive);
    const flight = { alive, grounded: this.self?.grounded, showBrake: this.showBrake,
      alternatives: alive ? 0 : this.teammates().length };
    this.panel.match(this.room, this.timeline.latest?.players ?? this.room.members, this.playerId, flight);
  }

  showMap() {
    if (this.room?.phase !== 'playing' || $('navDialog').open) return;
    this.panel.close();
    this.neutral();
    openNavigation();
  }

  teammates() {
    const self = this.self;
    if (!self || this.room.settings.mode !== 'team') return [];
    return this.timeline.latest.players.filter(p => p.id !== self.id && (this.melee || p.team === self.team) && p.alive && p.connected);
  }

  spectate(direction) {
    if (this.self?.alive) return;
    const candidates = this.teammates();
    if (!candidates.length) return;
    const current = Math.max(0, candidates.findIndex(player => player.id === this.watchedId));
    this.watchedId = candidates[(current + direction + candidates.length) % candidates.length].id;
  }

  hudAction(action) {
    if (action === 'match-menu') this.openMatch();
    else if (action === 'flare' && this.steering()) this.queueWeapon('flare');
    else if (action === 'lock' && this.steering()) this.lockToggle = !this.lockToggle;
    else if (action === 'nextTarget' && this.steering()) this.queue.nextTarget = true;
    else if (action === 'spectate-prev') this.spectate(-1);
    else if (action === 'spectate-next') this.spectate(1);
  }

  onEvent(event) {
    if (event.id <= this.lastEvent) return;
    this.lastEvent = event.id;
    if (event.kind === 'pilot-joined') {
      const name = event.playerId === this.playerId ? '你' : event.name ?? '飞行员';
      const team = event.team === 'red' ? ' · ▲ 红队' : event.team === 'blue' ? ' · ● 蓝队' : '';
      const message = `系统 · ${name}加入战局${team}`;
      if (this.room.phase === 'countdown') {
        this.countdownJoins.push(message);
        if (this.countdownJoins.length > 4) this.countdownJoins.shift();
        this.panel.countdownJoin(message);
      } else if (this.room.phase === 'playing') this.hud.announce(message, 'system');
      return;
    }
    if (document.hidden) return;
    const players = this.timeline.latest?.players ?? [];
    const source = players.find(player => player.id === (event.sourceId ?? event.killerId ?? event.playerId));
    const target = players.find(player => player.id === event.targetId);
    const name = id => this.room.members.find(member => member.id === id)?.name ?? (id ? '飞行员' : '环境');
    const where = Number.isFinite(event.x) ? this.visuals.position(event) : source ? this.visuals.position(source) : undefined;
    const local = event.playerId === this.playerId;
    const selfTarget = event.targetId === this.playerId;
    const hearWorld = (this.self?.alive || this.teammates().length) &&
      (!this.melee || !where || where.distanceToSquared(camera.position) < 180 ** 2);
    this.visuals.queue(event);
    switch (event.kind) {
      case 'start': this.sound?.('start'); break;
      case 'gun':
        if (local || hearWorld) this.sound?.('gun', where);
        break;
      case 'missile': {
        if (local || hearWorld) this.sound?.('missile', where);
        if (local) {
          const wing = event.station === 'left' ? '左翼' : event.station === 'right' ? '右翼' : '';
          this.hud.notice(`${wing}导弹 · ${event.targetId ? '跟踪目标' : '直飞'}`);
        }
        break;
      }
      case 'flare':
      case 'flare-update':
        if (hearWorld && event.kind === 'flare') this.sound?.('flare', where);
        if (local) {
          if (event.kind === 'flare') this.rumble?.('flare');
          if (event.result === 'success') { this.hud.notice(`已干扰 ${event.diverted} 枚导弹`); this.sound?.('divert'); }
          else if (event.result === 'failure') { this.hud.notice('干扰失败 · 导弹仍在追踪', 'danger'); this.sound?.('failed'); }
          else this.hud.notice('已释放干扰弹');
        }
        break;
      case 'hit':
        if (selfTarget) {
          const direction = pointerDirection(this.self, source);
          this.hud.notice(`${direction ? `${direction}受击` : '飞机受击'} · −${Math.ceil(event.damage ?? 0)} HP`, 'danger');
          this.sound?.(event.weapon==='collision'?'collision':'hurt', where);
          this.rumble?.('hurt');
        } else if (event.sourceId === this.playerId) {
          this.hud.notice(`命中 ${target?.name ?? '敌机'}`);
          this.sound?.('hit', where);
          this.rumble?.('hit');
        }
        break;
      case 'death': {
        const defeated = name(event.targetId ?? event.playerId);
        const opponent = event.killerId;
        const verdict = event.reason === 'collision' ? `${defeated} · 两机相撞坠毁`
          : opponent ? `${name(opponent)} 击落 ${defeated}` : `${defeated} · ${event.reason === 'boundary' ? '离开交战航区' : '飞机失事'}`;
        if (this.room.settings.mode === 'team') this.hud.announce(verdict);
        else if (selfTarget && event.reason === 'collision') this.hud.notice('两机相撞坠毁', 'danger');
        if (hearWorld || selfTarget || local) this.sound?.(selfTarget?'crash':'explosion', where);
        if (opponent === this.playerId) { this.hud.notice(`击落 ${defeated}`); this.sound?.('kill'); }
        else if (event.assists?.includes(this.playerId)) this.hud.notice(`助攻 · ${defeated}`);
        else if (selfTarget || local) this.rumble?.('crash');
        break;
      }
      case 'respawn':
        if (local) { this.hud.notice('复飞 · 飞机与干扰弹已恢复'); this.sound?.('respawn'); }
        break;
      case 'impact':
        if (hearWorld) this.sound?.('explosion', where, { volume: .56 });
        break;
    }
  }

  clearMissileVoices() {
    for (const entry of this.missileVoices.values()) entry.voice?.stop();
    this.missileVoices.clear();
  }

  missileAudio(projectiles) {
    if (!this.sound || document.hidden || this.status !== 'connected') { this.clearMissileVoices(); return; }
    const next = new Set();
    const audible = projectiles.filter(item => item.kind === 'missile').map(item => [item.id, this.visuals.position(item)])
      .filter(([, point]) => point.distanceToSquared(camera.position) < 150 ** 2)
      .sort((a, b) => a[1].distanceToSquared(camera.position) - b[1].distanceToSquared(camera.position)).slice(0, 5);
    for (const [id, point] of audible) {
      next.add(id);
      let entry = this.missileVoices.get(id);
      if (!entry) {
        entry = {};
        this.missileVoices.set(id, entry);
        Promise.resolve(this.sound('missileFlight', point, { loop: true, volume: .4 })).then(voice => {
          if (this.missileVoices.get(id) !== entry) voice?.stop();
          else entry.voice = voice;
        });
      } else entry.voice?.move?.(point);
    }
    for (const [id, entry] of this.missileVoices) if (!next.has(id)) {
      entry.voice?.stop();
      this.missileVoices.delete(id);
    }
  }

  frame(now, dt) {
    if (!clubActive()) {
      if (this.panel.dialog.open) silenceGroundAlert();
      return this.panel.dialog.open;
    }
    const { localRound } = this;
    const paused = localRound && (document.hidden || !document.hasFocus() ||
      this.duel && (document.querySelector('dialog[open], #toolsMenu[open]') || uiState.wheel));
    if (localRound && this.room.phase === 'playing') this.advanceLocalRound(localRound, now, paused);
    const time = localRound ? localRound.time + this.localRemainder : this.connection.serverNow();
    const rtt = localRound ? undefined : this.connection.rtt;
    if (this.room?.phase === 'countdown') {
      const second = Math.max(0, Math.ceil((this.room.countdownEndsAt - time) / 1000));
      if (second !== this.countdownSecond) {
        this.countdownSecond = second;
        if (second > 0) this.sound?.('countdown');
        this.panel.setMessage(second ? `准备起飞 · ${second}` : '正在进入航区…');
      }
    }
    const snapshot = this.timeline.latest;
    if (!snapshot || !['playing', 'results'].includes(this.room?.phase)) {
      silenceGroundAlert();
      sampleQuality(now, false);
      return true;
    }
    const flying = this.room.phase === 'playing';
    const active = flying && this.status === 'connected' && !paused;
    sampleQuality(now, flying && !paused);
    const self = this.self;
    const sampled = this.timeline.sample(this.room.phase === 'playing' && this.status === 'connected' ? time : snapshot.serverTime + 100,
      this.melee ? flightStepMs : undefined);
    const teammates = !self?.alive ? this.teammates() : [];
    const watched = teammates.find(player => player.id === this.watchedId) ?? teammates[0];
    this.watchedId = watched?.id;
    const watchedPose = watched ? sampled.players.find(player => player.id === watched.id && player.lifeId === watched.lifeId) ?? watched : null;
    const sampledSelf = this.melee && self?.alive && sampled.players.find(player => player.id === self.id && player.lifeId === self.lifeId && player.alive);
    const predicted = this.melee ? sampledSelf || self : active ? this.timeline.predict(self, this.inputs(), time, rtt) : self;
    this.visuals.draw({ snapshot, sampled, local: self, predicted, watched: watchedPose, room: this.room, dt, hud: this.hud, serverNow: time,
      liveAudio: active });
    if (flying) {
      const mode = self?.alive ? this.melee ? '百机大战' : this.duel ? '单人练习' : '多人飞行' : '等待复飞';
      if ($('status').textContent !== mode) $('status').textContent = mode;
      this.hud.update({ snapshot, room: this.room, self, now: time, watched, alternatives: teammates.length,
          lock: keys.has('KeyL') || this.lockToggle, canFly: this.playable(), showBrake: this.showBrake, rtt });
      if (this.panel.view === 'match') this.panel.matchStats(snapshot.players, this.room, this.playerId,
        { alive: Boolean(self?.alive), alternatives: teammates.length });
      this.missileAudio(!paused && (self?.alive || watched) ? sampled.projectiles : []);
    }
    return true;
  }
}

let client;

export function initClub(options = {}) { client ??= new ClubClient(options); }
export function maybeOpenInvite() { client?.autoInvite(); }
export function openLobby() { client?.openLobby(); }
export function startPracticeDuel(difficulty, teamSize) { client?.startDuel(difficulty, teamSize); }
export function startMeleeCombat(battle, entry, returnToWatch) { return client?.startMeleeCombat(battle, entry, returnToWatch); }
export { clubActive };
export function clubCanFly() { return client?.playable() ?? false; }
export function clubHandlesControl(code) { return client?.control(code) ?? false; }
export function clubSelectStunt(index) { return client?.selectStunt(index) ?? false; }
export function clubPad(pad, pressed, held, dt, axes) { return client?.gamepad(pad, pressed, held, dt, axes) ?? false; }
export function clubFrame(now, dt) { return client?.frame(now, dt) ?? false; }
