import { clubInputHint, getInputDevice, inputDeviceLabel, onInputDevice } from '../../ui/input-device.js';
import { OBSERVATORY } from '../shared/observatory.js';
import { MAX_ROOM_CAPACITY } from '../shared/protocol.js';
import { duelLevels } from '../shared/practice-presets.js';
import { duelLevelButtons } from '../practice-options.js';

const modes = { team: '团队对决', free: '自由联飞' };
const phases = { waiting: '等候起飞', countdown: '起飞倒计时', playing: '飞行中', results: '本轮结束' };
const zones = { coast: '海风港湾', islands: '群岛水道', 'open-water': '外海航区', [OBSERVATORY.zone]: OBSERVATORY.name };
const connectionModes = { public: '公网', lan: '局域网' };

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function control(label, action, kind = '') {
  const button = node('button', label, kind);
  button.type = 'button';
  button.dataset.action = action;
  return button;
}

function settingsMarkup(create) {
  return `${create ? '<label class="club-wide">房间名<input name="name" type="text" maxlength="64" autocomplete="off" required></label>' : ''}
    <label>飞行模式<select name="mode"><option value="team">团队对决</option><option value="free">自由联飞</option></select></label>
    <label class="club-capacity">最大人数<span><input type="range" name="capacity" min="2" max="8" step="1" aria-label="最大人数"><b data-capacity-value aria-hidden="true"></b></span></label>
    <label>房间可见性<select name="privacy"><option value="public">公开</option><option value="private">私密</option></select></label>
    <label data-password-setting hidden>房间密码<input name="password" type="password" maxlength="64" autocomplete="new-password"></label>
    <label data-late-join-setting hidden>允许中途加入<select name="allowLateJoin" disabled><option value="false">关闭</option><option value="true">开启 · 倒计时及飞行中可加入</option></select></label>
    <label>起飞航区<select name="zone">${Object.entries(zones).map(([id, label]) => `<option value="${id}">${label}</option>`).join('')}</select></label>
    <label data-team-setting>对局时长<select name="duration">${[1, 2, 3, 5, 10, 15, 20, 30].map(number => `<option value="${number}">${number} 分钟</option>`).join('')}<option value="0">无限制</option></select></label>
    <label data-team-setting>击杀目标 <input name="killTarget" type="number" min="1" max="100" step="1" required></label>
    <label data-free-setting hidden>表演武器<select name="showWeapons"><option value="true">允许无伤害表演</option><option value="false">关闭</option></select></label>`;
}

function writeSettings(form, settings) {
  for (const key of ['mode', 'capacity', 'zone', 'killTarget']) form.elements[key].value = settings[key];
  form.elements.privacy.value = settings.private ? 'private' : 'public';
  form.elements.duration.value = Math.round(settings.duration / 60);
  form.elements.showWeapons.value = String(settings.showWeapons !== false);
  form.elements.allowLateJoin.value = String(settings.allowLateJoin === true);
  form.elements.password.value = '';
  showCapacity(form);
  updateSettingsVisibility(form);
}

function showCapacity(form) {
  const input = form.elements.capacity;
  const text = input.value + ' 人';
  form.querySelector('[data-capacity-value]').textContent = text;
  input.setAttribute('aria-valuetext', text);
}

function applyRoomOptions(form, options) {
  const max = options?.maxCapacity;
  form.elements.capacity.max = Number.isInteger(max) && max >= 2 ? Math.min(max, MAX_ROOM_CAPACITY) : 8;
  const available = options?.allowLateJoin === true;
  form.elements.allowLateJoin.disabled = !available;
  form.querySelector('[data-late-join-setting]').hidden = !available;
  showCapacity(form);
}

function updateSettingsVisibility(form) {
  const team = form.elements.mode.value === 'team';
  const privateRoom = form.elements.privacy.value === 'private';
  for (const element of form.querySelectorAll('[data-team-setting]')) element.hidden = !team;
  form.querySelector('[data-free-setting]').hidden = team;
  const allowOldPassword = form.dataset.edit === 'private';
  form.querySelector('[data-password-setting]').hidden = !privateRoom;
  form.elements.password.required = privateRoom && !allowOldPassword;
  form.elements.password.minLength = 4;
  form.elements.password.placeholder = allowOldPassword ? '留空以保留房间密码' : '';
}

function readSettings(form) {
  const fields = new FormData(form);
  const settings = {
    private: fields.get('privacy') === 'private',
    capacity: Number(fields.get('capacity')),
    mode: fields.get('mode'),
    zone: fields.get('zone'),
    duration: Number(fields.get('duration')) * 60,
    killTarget: Number(fields.get('killTarget')),
    showWeapons: fields.get('showWeapons') === 'true',
  };
  const password = fields.get('password');
  if (settings.private && password) settings.password = password;
  if (fields.has('allowLateJoin')) settings.allowLateJoin = fields.get('allowLateJoin') === 'true';
  return settings;
}

export function modeLabel(mode) { return modes[mode] ?? '飞行'; }
export function teamLabel(team) { return team === 'red' ? '▲ 红队' : team === 'blue' ? '● 蓝队' : '联飞'; }
export function zoneLabel(zone) { return zone === 'whole-map' ? '全图空域' : zones[zone] ?? '飞行航区'; }
export function phaseLabel(phase) { return phases[phase] ?? '连接中'; }

function playerTable(members, options = {}) {
  const { playerId, hostId, stats = false, active = false, manage = false, teamMode = true, practice = false, oneOnOne = false, melee = false, describe } = options;
  const table = node('table', undefined, 'club-table');
  const head = table.createTHead().insertRow();
  const labels = oneOnOne ? ['飞行员', '击落', '阵亡']
    : stats ? ['飞行员', melee ? '涂装' : '编队', '击杀 / 阵亡 / 助攻', practice || melee ? '席位' : '连接']
    : ['飞行员', '编队', active ? '状态' : '准备', '连接'];
  if (manage) labels.push('管理');
  for (const label of labels) {
    const cell = node('th', label);
    cell.scope = 'col';
    head.append(cell);
  }
  const body = table.createTBody();
  for (const member of members) {
    const row = body.insertRow();
    if (member.id === playerId) row.classList.add('club-local-player');
    const identity = row.insertCell();
    identity.append(node('b', member.name));
    if (member.id === hostId) identity.append(node('span', '房主', 'club-badge'));
    if (member.id === playerId) identity.append(node('span', '你', 'club-badge'));
    if (describe) identity.append(describe(member));
    if (oneOnOne) {
      row.insertCell().textContent = member.kills ?? 0;
      row.insertCell().textContent = member.deaths ?? 0;
      continue;
    }
    const team = row.insertCell();
    team.className = `club-team-${teamMode ? member.team : 'free'}`;
    team.textContent = melee ? member.team === 'red' ? '▲ 红色' : '● 蓝色' : teamLabel(teamMode ? member.team : null);
    row.insertCell().textContent = stats
      ? `${member.kills ?? 0} / ${member.deaths ?? 0} / ${member.assists ?? 0}`
      : active ? member.alive ? '飞行中' : '等待复飞' : member.reviewingResult ? '查看上局结算' : member.ready ? '已准备' : '未准备';
    row.insertCell().textContent = practice || melee ? member.id === playerId ? '玩家' : '人机'
      : member.departed ? '已离开' : member.connected === false ? '离线' : Number.isFinite(member.ping) ? `${member.ping} ms` : '在线';
    if (manage) {
      const actions = row.insertCell();
      if (member.id !== playerId) for (const [label, action] of [['转让', 'transfer'], ['移出', 'kick']]) {
        const button = control(label, action, 'club-small');
        button.dataset.player = member.id;
        button.setAttribute('aria-label', `${label}${member.name}`);
        button.disabled = member.connected === false && action === 'transfer';
        actions.append(button);
      }
    }
  }
  return table;
}

const scoreTables = new WeakMap();
export function updateScoreTable(content, players, room, playerId) {
  const previous = scoreTables.get(content);
  if (previous?.players === players && previous.room === room && previous.playerId === playerId) return;
  const pings = new Map(room.members.map(member => [member.id, member.ping]));
  const members = players.map(player => ({ ...player, ping: pings.get(player.id) }));
  const teamMode = room.settings.mode === 'team';
  if (teamMode) members.sort((a,b) => (room.melee ? 0 : Number(a.team !== 'red') - Number(b.team !== 'red'))
    || (b.kills ?? 0) - (a.kills ?? 0) || (b.assists ?? 0) - (a.assists ?? 0));
  const key = JSON.stringify([playerId, teamMode, room.practice, room.teamSize, room.melee, members.map(({ id, name, kills, deaths, assists, connected, departed, ping, team, alive }) =>
    [id, name, kills, deaths, assists, connected, departed, ping, team, alive])]);
  if (previous?.key !== key) {
    content.replaceChildren(playerTable(members, { playerId, stats: teamMode, active: true, teamMode,
      practice: room.practice, oneOnOne: room.practice && room.teamSize === 1, melee: room.melee }));
  }
  scoreTables.set(content, { players, room, playerId, key });
}

const lobbyMarkup = `<div class="club-connection">
    <form id="clubConnect" class="club-form club-connect-form">
      <label>连接方式<select name="connection"><option value="public">公网</option><option value="lan">局域网</option></select></label>
      <label id="clubEndpointField"><span id="clubEndpointLabel">服务器地址</span><input name="endpoint" type="text" inputmode="url" placeholder="wss://服务器域名/ws" autocomplete="url" spellcheck="false" required></label>
      <button class="club-primary" type="submit" id="clubConnectButton">连接</button>
    </form>
    <small id="clubConnectionHint"></small>
  </div>
  <div id="clubIdentity" class="club-identity" hidden>
    <label>飞行员名字<input id="clubPilot" type="text" maxlength="80" autocomplete="nickname" placeholder="1–20 个字符"></label>
    <button type="button" data-action="random">随机取名</button>
  </div>
  <div class="lobbyDesk"><section id="clubRooms" class="club-rooms" aria-labelledby="clubRoomsTitle">
    <div class="club-section-head"><h3 id="clubRoomsTitle">公开房间 <span id="clubRoomCount"></span></h3><button type="button" data-action="refresh">刷新</button></div>
    <div id="clubRoomsList" class="club-room-list"></div>
  </section>
  <aside class="lobbyTools"><form id="clubJoin" class="club-form club-join-form"><h3>房间号加入</h3>
    <label><span id="clubJoinCodeLabel">房间号</span><input name="roomId" type="text" maxlength="6" pattern="[A-Za-z0-9]{6}" autocomplete="off" autocapitalize="characters" placeholder="6 位房间号" required></label>
    <label id="clubPasswordField">房间密码（如有）<input name="password" type="password" maxlength="64" autocomplete="off"></label>
    <button type="submit" class="club-primary" id="clubJoinButton">按房间号加入</button>
  </form>
  <details class="club-config" id="clubCreate"><summary>创建房间</summary>
    <form class="club-form club-settings" id="clubCreateForm"><h3 class="club-wide">创建房间</h3>${settingsMarkup(true)}<button type="submit" class="club-primary club-wide">创建并加入房间</button></form>
  </details></aside></div>`;

const roomMarkup = `<div class="club-room-banner"><div><strong id="clubRoomName"></strong><small id="clubRoomInfo"></small></div><output id="clubRoomCode" aria-label="房间号"></output></div>
  <div class="club-actions" id="clubInviteActions"><button type="button" data-action="copy-code">复制房间号</button><button type="button" data-action="invite">复制邀请链接</button></div>
  <p id="clubCountdownJoin" class="club-note club-join-notice" role="status" hidden></p>
  <div id="clubMemberList" class="club-table-wrap"></div>
  <p id="clubTeamInfo" class="club-note"></p>
  <div class="club-actions" id="clubTeams"><button type="button" data-action="red" class="club-team-red">▲ 加入红队</button><button type="button" data-action="blue" class="club-team-blue">● 加入蓝队</button></div>
  <details id="clubEdit" class="club-config" hidden><summary>房间设置</summary>
    <form class="club-form club-settings" id="clubEditForm">${settingsMarkup(false)}<button type="submit" class="club-primary club-wide">保存房间设置</button></form>
  </details>
  <div class="club-actions club-wait-actions"><button type="button" data-action="leave">离开房间</button><button type="button" data-action="ready" class="club-primary">准备</button><button type="button" data-action="start" class="club-primary">开始对局</button></div>`;

const matchMarkup = `<div id="clubMatchInfo" class="club-note"></div>
  <div id="clubMatchInput" class="club-note" role="group">
    <p id="clubMatchKeyboard" data-input="keyboard" hidden></p><p id="clubMatchGamepad" data-input="gamepad" hidden></p><p id="clubMatchTouch" data-input="touch" hidden></p>
  </div>
  <div id="clubMatchStats" class="club-table-wrap"></div>
  <div class="club-actions club-wait-actions">
    <button type="button" data-action="match-map">查看海图</button>
    <button type="button" data-action="match-settings">设置</button>
      <button type="button" data-action="match-stunts">特技轮盘</button>
      <button type="button" data-action="match-brake" aria-pressed="false">常显减速键</button>
    <button type="button" data-action="duel-retry" hidden>重开练习</button>
    <button type="button" data-action="duel-difficulty" hidden>切换难度</button>
    <button type="button" data-action="leave">离开房间</button>
  </div>`;

const resultMarkup = `<div id="clubResultBanner" class="club-room-banner club-result-banner"></div>
  <p id="clubResultNext" class="club-note" role="status"></p>
  <div id="clubResultStats" class="club-table-wrap"></div>
  <div class="club-actions club-wait-actions">
    <button type="button" data-action="leave">离开房间</button>
    <button type="button" data-action="duel-difficulty" hidden>切换难度</button>
    <button type="button" data-action="duel-retry" class="club-primary" hidden>再练一局</button>
  </div>`;

const reconnectMarkup = `<p class="club-note">服务器会继续处理对局。恢复连接后将同步飞机、战绩和剩余道具。</p>
  <div class="club-actions"><button type="button" data-action="leave">离开房间</button></div>`;

export class ClubPanel {
  constructor(actions) {
    this.actions = actions;
    this.dialog = node('dialog', undefined, 'club-panel');
    this.dialog.id = 'clubPanel';
    this.dialog.setAttribute('aria-labelledby', 'clubPanelTitle');
    this.dialog.innerHTML = `<div class="club-panel-head">
      <button type="button" id="clubPanelBack" data-action="back" hidden>返回</button>
      <div class="club-panel-titles"><p id="clubPanelStatus">飞行俱乐部</p><h2 id="clubPanelTitle"></h2></div>
      <button type="button" id="clubPanelClose" data-action="match-close" aria-label="关闭对局菜单并继续飞行" title="继续飞行" hidden>×</button>
    </div>
      <p id="clubPanelMessage" role="status" aria-live="polite" hidden></p><div id="clubPanelBody"></div>`;
    document.body.append(this.dialog);
    this.title = this.dialog.querySelector('#clubPanelTitle');
    this.subtitle = this.dialog.querySelector('#clubPanelStatus');
    this.body = this.dialog.querySelector('#clubPanelBody');
    this.message = this.dialog.querySelector('#clubPanelMessage');
    this.back = this.dialog.querySelector('#clubPanelBack');
    this.closeButton = this.dialog.querySelector('#clubPanelClose');
    onInputDevice(device => this.matchInput(device));
    document.addEventListener('dudu-bindings-change', () => this.matchInput());
    document.addEventListener('dudu-gamepad-labels', () => this.matchInput());
    this.dialog.addEventListener('cancel', event => {
      event.preventDefault();
      this.actions.back();
    });
    this.dialog.addEventListener('click', event => {
      const button = event.target.closest('[data-action]');
      if (button) this.actions.press(button.dataset.action, button.dataset.player || button.dataset.room || button.dataset.duelLevel);
    });
    this.dialog.addEventListener('submit', event => {
      event.preventDefault();
      const form = event.target;
      if (form.id === 'clubConnect') this.actions.connect(form.elements.endpoint.value, form.elements.connection.value);
      if (form.id === 'clubJoin') this.actions.join(form.elements.roomId.value, form.elements.password.value);
      if (form.id === 'clubCreateForm') this.actions.create(form.elements.name.value, readSettings(form));
      if (form.id === 'clubEditForm') this.actions.update(readSettings(form));
    });
    this.dialog.addEventListener('input', event => {
      if (event.target.name === 'capacity') showCapacity(event.target.form);
    });
    this.dialog.addEventListener('change', event => {
      const { form, name, value } = event.target;
      if (form?.id === 'clubConnect' && name === 'connection') {
        this.actions.connectionMode(value);
      }
      if (form?.classList.contains('club-settings')) updateSettingsVisibility(form);
    });
  }

  section(id) { return this.dialog.querySelector(`#${id}`); }

  setBack(action, label = '返回') {
    this.back.hidden = !action;
    if (action) {
      this.back.dataset.action = action;
      this.back.textContent = label;
    }
  }

  open(view, heading, subtitle, markup) {
    const newView = this.view !== view;
    this.view = view;
    this.dialog.dataset.view = view;
    this.title.textContent = heading;
    this.subtitle.textContent = subtitle;
    if (newView) {
      this.setBack(view === 'lobby' || view === 'duel-difficulty' ? 'back' : null);
      this.closeButton.hidden = view !== 'match';
      this.body.innerHTML = markup;
      this.setMessage('');
    }
    if (!this.dialog.open) this.dialog.showModal();
    return newView;
  }

  close() {
    if (this.dialog.open) this.dialog.close();
    this.view = '';
    this.body.replaceChildren();
  }

  setMessage(value, kind = '') {
    this.message.textContent = value || '';
    this.message.hidden = !value;
    this.message.dataset.kind = kind;
  }

  lobby({ endpoint, mode, roomId, name, route = '', localBuild = false }) {
    if (this.open('lobby', '多人联机', '飞行俱乐部', lobbyMarkup)) {
      const form = this.section('clubCreateForm');
      writeSettings(form, { mode: 'team', zone: 'coast', duration: 600, capacity: 4, killTarget: 20 });
      form.elements.name.value = name ? `${Array.from(name).slice(0, 12).join('')}的房间` : '';
      if (roomId) this.section('clubJoin').elements.roomId.value = roomId;
      const create = this.section('clubCreate');
      create.addEventListener('toggle', () => {
        if (!create.isConnected) return;
        this.setBack('back', create.open ? '返回房间列表' : '返回');
        if (create.open) this.back.focus({ preventScroll: true });
      });
    }
    this.lobbyRoute = route;
    this.dialog.dataset.entry = route || 'rooms';
    this.section('clubConnect').elements.connection.closest('label').hidden = localBuild;
    this.section('clubIdentity').hidden = Boolean(name || route);
    for (const element of ['clubRooms', 'clubCreate', 'clubPasswordField', 'clubJoinButton']) this.section(element).hidden = Boolean(route);
    this.section('clubJoinCodeLabel').textContent = route ? '房间号（可选）' : '房间号';
    this.section('clubJoin').elements.roomId.required = !route;
    this.configureAddress(mode, endpoint, route);
  }

  backToRooms() {
    const create = this.section('clubCreate');
    if (!create?.open) return false;
    create.open = false;
    this.setBack('back');
    create.querySelector('summary').focus({ preventScroll: true });
    return true;
  }

  configureAddress(mode, endpoint, route = '') {
    const form = this.section('clubConnect');
    if (!form) return;
    form.elements.connection.value = mode;
    form.elements.endpoint.value = endpoint;
    this.section('clubEndpointField').hidden = route === 'public-entry';
    this.section('clubEndpointLabel').textContent = route === 'lan-entry' ? '主机游戏地址' : '服务器地址';
    form.elements.endpoint.required = route !== 'public-entry';
    form.elements.endpoint.placeholder = mode === 'lan' ? 'http://主机地址:端口/' : 'wss://服务器域名/ws';
    this.section('clubConnectionHint').textContent = route === 'public-entry'
      ? '当前是离线版。打开在线游戏页后可连接公网，已填写的房间号会随链接保留。'
      : route === 'lan-entry' ? '请连接房主所在的局域网，填写房主启动时显示的游戏地址。'
      : mode === 'lan'
      ? '请让其他设备连接同一网络，打开主机启动时显示的访问地址。'
      : '从 HTTPS 页面连接时使用 WSS 服务器地址。';
  }

  connectionState(state, mode, delay, roomOptions) {
    if (this.view !== 'lobby') return;
    applyRoomOptions(this.section('clubCreateForm'), roomOptions);
    this.dialog.dataset.connection = state;
    const button = this.section('clubConnectButton');
    const labels = { connecting: '连接中…', connected: '重新连接', failed: '重试连接' };
    button.textContent = this.lobbyRoute === 'public-entry' ? '打开在线版'
      : this.lobbyRoute === 'lan-entry' ? '打开主机游戏页' : labels[state] ?? '连接';
    button.disabled = state === 'connecting';
    this.subtitle.textContent = state === 'connected'
      ? `${connectionModes[mode]}已连接${Number.isFinite(delay) ? ` · ${delay} ms` : ''}`
      : 'Dudu Air 飞行俱乐部';
    for (const element of this.body.querySelectorAll('#clubJoin button, #clubCreateForm button, [data-action="refresh"]')) {
      element.disabled = state !== 'connected';
    }
  }

  roomList(rooms, connected) {
    const list = this.section('clubRoomsList');
    if (!list) return;
    const focused = list.contains(document.activeElement) ? document.activeElement : null;
    const focusIndex = focused ? [...list.children].indexOf(focused.closest('article')) : -1;
    this.section('clubRoomCount').textContent = connected ? String(rooms.length) : '';
    if (!rooms.length) {
      const message = connected ? '暂无公开房间。可以创建房间，也可以输入房间号加入。' : '连接服务器后显示公开房间。';
      if (list.firstElementChild?.textContent !== message) list.replaceChildren(node('p', message, 'roomEmpty'));
    }
    const existing = new Map([...list.children].map(card => [card.dataset.room, card]));
    rooms.forEach((room, index) => {
      let card = existing.get(room.id);
      const settings = room.settings ?? room;
      const count = room.count ?? room.memberCount ?? room.players ?? room.members?.length ?? 0;
      if (!card) {
        card = node('article', undefined, 'club-room-entry');
        card.dataset.room = room.id;
        const info = node('div', undefined, 'roomIdentity');
        info.append(node('b'), node('small'));
        const join = control('加入', 'room-join');
        join.dataset.room = room.id;
        card.append(node('i', undefined, 'roomWing'), info, node('span', undefined, 'roomSeats'), join);
      }
      const [, info, seats, join] = card.children;
      const description = [modeLabel(settings.mode), zoneLabel(settings.zone), phaseLabel(room.phase)].join(' · ');
      if (info.firstChild.textContent !== room.name) info.firstChild.textContent = room.name;
      if (info.lastChild.textContent !== description) info.lastChild.textContent = description;
      const occupancy = count + ' / ' + settings.capacity;
      if (seats.textContent !== occupancy) seats.textContent = occupancy;
      seats.setAttribute('aria-label', '人数 ' + occupancy);
      const unavailable = room.joinable === false || (room.joinable === undefined && (room.phase === 'countdown' || room.phase === 'results'));
      join.disabled = !connected || count >= settings.capacity || unavailable;
      const label = count >= settings.capacity ? '已满' : unavailable ? '暂不可加入' : '加入';
      if (join.textContent !== label) join.textContent = label;
      join.setAttribute('aria-label', '加入' + room.name);
      if (list.children[index] !== card) list.insertBefore(card, list.children[index] ?? null);
      existing.delete(room.id);
    });
    for (const old of existing.values()) if (old.dataset.room) old.remove();
    if (rooms.length && list.lastElementChild?.classList.contains('roomEmpty')) list.lastElementChild.remove();
    if (focused && (document.activeElement !== focused || focused.disabled)) {
      const buttons = [...list.querySelectorAll('button')];
      const nearby = buttons.slice(focusIndex).find(button => !button.disabled)
        ?? buttons.slice(0, focusIndex).reverse().find(button => !button.disabled);
      const refresh = this.body.querySelector('[data-action="refresh"]');
      (focused.isConnected && !focused.disabled ? focused : nearby ?? (connected ? refresh : this.back)).focus();
    }
  }

  waiting(room, playerId, describe, roomOptions) {
    const { settings, members, phase } = room;
    const host = room.hostId === playerId;
    const mine = members.find(member => member.id === playerId);
    const waiting = phase === 'waiting';
    const team = settings.mode === 'team';
    const newView = this.open('waiting', '飞行简报', modeLabel(settings.mode), roomMarkup);
    const focusedControl = this.body.contains(document.activeElement) ? document.activeElement : null;
    this.section('clubRoomName').textContent = room.name;
    this.section('clubRoomCode').textContent = room.id;
    let summary = `${zoneLabel(settings.zone)} · ${members.length}/${settings.capacity} 人 · ${settings.private ? '私密' : '公开'}`;
    if (settings.allowLateJoin === true) summary += ' · 可中途加入';
    const timeLimit = settings.duration === 0 ? '不限时' : `${settings.duration / 60} 分钟`;
    this.section('clubRoomInfo').textContent = team ? `${summary} · ${timeLimit} / ${settings.killTarget} 击杀` : summary;
    const memberKey = JSON.stringify([members, room.hostId, waiting, playerId, team]);
    if (newView || this.memberKey !== memberKey) {
      const list = this.section('clubMemberList');
      const focused = list.contains(document.activeElement) ? document.activeElement.dataset : null;
      list.replaceChildren(playerTable(members, { playerId, hostId: room.hostId, manage: host && waiting, teamMode: team, describe }));
      if (focused) for (const button of list.querySelectorAll('button:not(:disabled)')) {
        if (button.dataset.action === focused.action && button.dataset.player === focused.player) {
          button.focus();
          break;
        }
      }
      this.memberKey = memberKey;
    }
    const groups = { red: members.filter(member => member.team === 'red').length, blue: members.filter(member => member.team === 'blue').length };
    const reviewing = members.filter(member => member.reviewingResult).length;
    const info = team
      ? `▲ 红队 ${groups.red} 人 · ● 蓝队 ${groups.blue} 人 · 起飞需要两队均有人、人数差至多一人、全员准备。`
      : '自由联飞无需计分，表演武器不会伤害其他玩家。';
    this.section('clubTeamInfo').textContent = reviewing ? `${info} 等待 ${reviewing} 位飞行员确认上局结算。` : info;
    this.section('clubTeams').hidden = !team || !waiting;
    for (const choice of ['red', 'blue']) {
      const button = this.body.querySelector(`[data-action="${choice}"]`);
      button.disabled = mine?.team === choice || !waiting;
    }
    const ready = this.body.querySelector('[data-action="ready"]');
    ready.disabled = !waiting;
    ready.textContent = mine?.ready ? '取消准备' : '准备';
    const start = this.body.querySelector('[data-action="start"]');
    start.hidden = !host;
    start.disabled = !waiting || members.length < 2 || members.some(member => !member.connected || !member.ready || member.reviewingResult)
      || (team && (!groups.red || !groups.blue || Math.abs(groups.red - groups.blue) > 1));
    const edit = this.section('clubEdit');
    edit.hidden = !host || !waiting;
    if (!waiting) edit.open = false;
    const settingsKey = JSON.stringify(settings);
    if (newView || this.settingsKey !== settingsKey) {
      const form = this.section('clubEditForm');
      form.dataset.edit = settings.private ? 'private' : 'public';
      applyRoomOptions(form, roomOptions);
      writeSettings(form, settings);
      this.settingsKey = settingsKey;
    }
    if (focusedControl && (!document.activeElement.closest('.club-panel') ||
      document.activeElement === focusedControl && (focusedControl.disabled || focusedControl.closest('[hidden]')))) {
      this.body.querySelector('[data-action="leave"]').focus();
    }
  }

  countdownJoin(text) {
    const message = this.section('clubCountdownJoin');
    if (!message) return;
    message.textContent = text;
    message.hidden = !text;
  }

  duelDifficulty(current) {
    this.open('duel-difficulty', '切换难度', `当前难度 · ${duelLevels[current].label}`, `
      <p class="club-note">选择后立即开始新一局。</p>
      <div class="duelLevelOptions" role="group" aria-label="教练机难度">${duelLevelButtons(current)}</div>`);
    this.body.querySelector('[aria-current="true"]').focus();
  }

  match(room, players, playerId, flight = { alive: true, alternatives: 0 }) {
    const justOpened = this.open('match', '对局菜单', room.practice ? '练习已暂停' : '飞行继续进行', matchMarkup);
    if (room.melee) this.setBack('leave', '返回观战');
    else if (room.practice) this.setBack('leave', '返回教程');
    else if (room.settings.mode === 'free' && room.hostId === playerId) this.setBack('return', '结束联飞并回房');
    else this.setBack(null);
    const mode = room.melee ? '自由混战' : room.practice ? `${room.difficultyLabel} · 先到 ${room.settings.killTarget} 分` : modeLabel(room.settings.mode);
    this.section('clubMatchInfo').textContent = `${room.name} · ${mode} · ${zoneLabel(room.settings.zone)}`;
    this.matchInputSettings = room.settings;
    this.matchFlight = { ...flight, melee: room.melee };
    this.matchPractice = Boolean(room.practice);
    this.matchOneOnOne = room.practice && room.teamSize === 1;
    this.matchInput();
      this.body.querySelector('[data-action="match-stunts"]').disabled = !flight.alive || Boolean(flight.grounded);
      this.body.querySelector('[data-action="match-brake"]').setAttribute('aria-pressed', String(Boolean(flight.showBrake)));
    this.body.querySelector('[data-action="duel-retry"]').hidden = !room.practice;
    this.body.querySelector('[data-action="duel-difficulty"]').hidden = !room.practice;
    this.body.querySelector('[data-action="leave"]').hidden = Boolean(room.practice || room.melee);
    this.matchStats(players, room, playerId);
    if (justOpened) this.closeButton.focus({ preventScroll: true });
  }

  matchInput(device = getInputDevice()) {
    const hints = this.section('clubMatchInput');
    if (!hints || !this.matchInputSettings) return;
    hints.dataset.device = device;
    hints.setAttribute('aria-label', inputDeviceLabel[device]);
    for (const row of hints.querySelectorAll('[data-input]')) {
      row.hidden = row.dataset.input !== device;
      if (!row.hidden) row.textContent = clubInputHint(device, this.matchInputSettings,
        { ...this.matchFlight, menu: true, practice: this.matchPractice, oneOnOne: this.matchOneOnOne });
    }
  }

  matchStats(players, room, playerId, flight) {
    const content = this.section('clubMatchStats');
    if (!content) return;
    if (flight && (flight.alive !== this.matchFlight?.alive || flight.alternatives !== this.matchFlight?.alternatives)) {
      this.matchFlight = { ...flight, melee: room.melee };
      this.matchInput();
    }
    updateScoreTable(content, players, room, playerId);
  }

  results(room, playerId, result) {
    if (!result) return;
    const myTeam = result.players.find(player => player.id === playerId)?.team;
    const heading = result.winner === 'draw' ? '平局' : result.winner === null ? '飞行结束' : result.winner === myTeam ? '胜利' : '惜败';
    const subtitle = room.practice ? `${room.name} · ${room.difficultyLabel}` : room.name;
    const justOpened = this.open('results', heading, subtitle, resultMarkup);
    const next = this.section('clubResultNext');
    const nextText = room.practice ? ''
      : (room.roomPhase ?? room.phase) === 'waiting' ? '房间已开放下一轮准备。你可以继续查看结算，确认后回房。'
      : '确认返回后可以准备下一轮。';
    if (next.textContent !== nextText) next.textContent = nextText;
    next.hidden = Boolean(room.practice);
    this.setBack(room.practice ? 'leave' : 'return', room.practice ? '返回教程' : '返回房间');
    const retry = this.body.querySelector('[data-action="duel-retry"]');
    retry.hidden = !room.practice;
    this.body.querySelector('[data-action="duel-difficulty"]').hidden = !room.practice;
    this.body.querySelector('[data-action="leave"]').hidden = Boolean(room.practice);
    const minutes = Math.floor(result.duration / 60);
    const seconds = Math.floor(result.duration % 60);
    const detail = node('div');
    const reason = { time: '时间到', target: '达到击杀目标', 'empty-team': '一队长时间无人' }[result.reason];
    const winner = result.winner && result.winner !== 'draw' ? `${teamLabel(result.winner)}获胜` : heading;
    const oneOnOne = room.practice && room.teamSize === 1;
    detail.append(node('strong', oneOnOne ? '练习比分' : winner),
      node('small', `对局时长 ${minutes} 分 ${seconds} 秒${reason && !oneOnOne ? ` · ${reason}` : ''}`));
    const score = oneOnOne ? `${result.score.red} : ${result.score.blue}` : `▲ ${result.score.red} : ${result.score.blue} ●`;
    this.section('clubResultBanner').replaceChildren(detail, node('output', score, 'club-result-score'));
    if (justOpened) (room.practice ? retry : this.back).focus({ preventScroll: true });
    const members = result.players.map(player => {
      const current = room.members.find(member => member.id === player.id);
      return { ...player, connected: current?.connected, ping: current?.ping, departed: !current };
    });
    this.section('clubResultStats').replaceChildren(playerTable(members, { playerId, stats: true, practice: room.practice, oneOnOne }));
  }

  reconnect() { this.open('reconnecting', '正在恢复连接', '对局席位保留中', reconnectMarkup); }
}
