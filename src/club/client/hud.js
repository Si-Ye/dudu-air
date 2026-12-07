import { Vector3 } from 'three';
import { teamLabel, zoneLabel, updateScoreTable } from './panels.js';
import { clubHintItems, getInputDevice, onInputDevice } from '../../ui/input-device.js';

const secondsLeft = (end, now) => Math.max(0, Math.ceil((end - now) / 1000));
const clockText = seconds => `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
const coarse = matchMedia('(pointer: coarse)');

export class ClubHud {
  constructor(actions) {
    this.actions = actions;
    this.markers = new Map();
    this.point = new Vector3();
    this.look = new Vector3();
    this.root = document.createElement('section');
    this.root.id = 'clubHud';
    this.root.hidden = true;
    this.root.setAttribute('aria-label', '联机飞行仪表');
    this.root.innerHTML = `<div class="club-hud-ribbon">
      <button type="button" id="clubScore" aria-label="队伍比分，按住查看战绩" aria-controls="clubScoreboard"><span id="clubScoreRed">▲ 0</span><time id="clubClock">10:00</time><span id="clubScoreBlue">0 ●</span></button>
      <button type="button" id="clubFreeBadge" aria-label="联飞人数，按住查看飞行员" aria-controls="clubScoreboard" hidden>自由联飞 <span id="clubFreeCount"></span></button>
      <div id="clubSquad"></div>
    </div>
    <section id="clubScoreboard" aria-labelledby="scoreTitle" hidden><div class="score-heading"><h2 id="scoreTitle">对局战绩</h2><strong id="scoreSummary"></strong></div><div id="scoreRoster"></div></section>
    <div id="clubMarkers" aria-hidden="true"></div>
    <div id="clubThreat" role="status" hidden></div>
    <div id="clubBoundary" role="status" hidden></div>
    <div id="clubCombatNotice" role="status" hidden></div>
    <ol id="clubKillFeed" aria-label="对局事件"></ol>
    <div id="clubCombatRead" role="group" aria-label="机体与装备">
      <div id="clubHealth">
        <div class="integrity-line"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5Z"/><path d="M8 12h8m-4-4v8"/></svg><b id="clubHp">100</b><span>HP</span></div>
        <meter id="clubHpBar" min="0" max="100" value="100" aria-label="飞机生命值"></meter><small id="clubIntegrity">机体完整</small>
      </div>
      <div class="equipment-slot" id="clubGunRead"><span class="slot-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 19 10 7l2-2 1 3-7 12Zm8 1 7-12 2-2 1 3-7 12Z"/></svg>机枪</span><b id="clubHeat">0%</b><small id="clubGunState">热度</small></div>
      <div class="equipment-slot" id="clubMissileRead"><span class="slot-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14 16 5l5-2-2 5-9 9Zm1 0-4-1 4-4 4-1m-2 8 1 4 4-4 1-4M6 18l-3 3"/></svg>导弹</span><b id="clubMissileCount">2/2</b><small id="clubMissileState">就绪</small></div>
      <div class="equipment-slot" id="clubFlareRead"><span class="slot-label"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 3 1.4 4.1L21 9l-4.6 1.5L15 15l-1.6-4.5L9 9l4.4-1.9ZM4 19l4-4m0 6 4-4M2 15l4-4"/></svg>干扰弹</span><b id="clubFlareCount">1/1</b><small id="clubFlareState">待命</small></div>
    </div>
    <div id="clubSpectator" class="club-spectator" hidden><strong id="clubRespawn">等待复飞</strong><div id="clubWatch"></div>
      <div class="club-actions"><button type="button" data-hud="spectate-prev" aria-label="观战上一位队友">◀</button><button type="button" data-hud="spectate-next" aria-label="观战下一位队友">▶</button></div></div>
    <div id="clubCross" aria-hidden="true" hidden>+</div>`;
    document.querySelector('.stage').append(this.root);
    this.elements = Object.fromEntries([...this.root.querySelectorAll('[id]')].map(element => [element.id, element]));
    const commands = document.getElementById('clubCombatControls');
    this.commands = commands;
    this.flightControls = [document.getElementById('joystick'), ...commands.children, this.elements.clubCombatRead];
    this.hints = document.getElementById('clubInputHints');
    this.topControls = [...this.root.querySelectorAll('.club-hud-ribbon,#clubKillFeed,#clubThreat,#clubBoundary')];
    this.scoreHolds = new Set();
    for (const button of [this.elements.clubScore, this.elements.clubFreeBadge]) {
      button.addEventListener('pointerdown', e => {
        if (e.button !== 0) return;
        button.setPointerCapture(e.pointerId);
        this.holdScore(e.pointerId, true);
      });
      for (const type of ['pointerup','pointercancel','lostpointercapture']) {
        button.addEventListener(type, e => this.holdScore(e.pointerId, false));
      }
      button.addEventListener('click', e => { if (e.detail === 0 && !e.pointerType) actions('match-menu'); });
      button.addEventListener('contextmenu', e => e.preventDefault());
    }
    document.addEventListener('toggle', event => {
      if (event.newState === 'open' && event.target.matches('dialog,#toolsMenu')) this.clearScore();
    }, true);
    document.addEventListener('focusin', event => {
      if (event.target.closest('#hintChoices')) this.clearScore();
    });
    this.lock = commands.querySelector('[data-hud="lock"]');
    this.nextTarget = commands.querySelector('[data-hud="nextTarget"]');
    this.flare = commands.querySelector('[data-hud="flare"]');
    this.brake = commands.querySelector('#runwayBrake');
    commands.addEventListener('click', e => {
      const button = e.target.closest('[data-hud]');
      if (button && !button.hidden && !button.disabled) actions(button.dataset.hud);
    });
    onInputDevice(device => this.inputHint(device));
    document.addEventListener('dudu-bindings-change', () => this.inputHint());
    document.addEventListener('dudu-gamepad-labels', () => this.inputHint());
    this.feed = [];
    this.noticeUntil = 0;
    this.root.addEventListener('click', e => {
      const button = e.target.closest('[data-hud]');
      if (button) actions(button.dataset.hud);
    });
  }

  text(id, value) {
    if (this.elements[id].textContent !== value) this.elements[id].textContent = value;
  }

  holdScore(source, held) {
    if (held) this.scoreHolds.add(source);
    else if (!this.scoreHolds.delete(source)) return;
    this.elements.clubScoreboard.hidden = !this.scoreHolds.size;
  }

  clearScore() {
    this.scoreHolds.clear();
    this.elements.clubScoreboard.hidden = true;
  }

  hide() {
    this.clearScore();
    this.root.hidden = true;
    this.inputSettings = null;
    this.inputFlight = null;
    this.nextTarget.hidden = this.lock.hidden = this.flare.hidden = true;
    this.brake.hidden = true;
    this.feed = [];
    this.noticeUntil = 0;
    this.elements.clubCombatNotice.hidden = true;
    this.elements.clubKillFeed.replaceChildren();
    this.elements.clubMarkers.replaceChildren();
    this.markers.clear();
  }

  inputHint(device = getInputDevice()) {
    if (!this.inputSettings) return;
    this.hints.dataset.device = device;
    this.hints.replaceChildren(...clubHintItems(device, this.inputSettings, this.inputFlight).map(([key, action]) => {
      const item = document.createElement('span');
      if (key) {
        const cap = document.createElement('kbd');
        cap.textContent = key;
        item.append(cap);
      }
      item.append(action);
      return item;
    }));
    if (document.body.classList.contains('club-active')) {
      document.getElementById('phase').textContent = !this.inputFlight.alive ? '等待复飞'
        : this.inputFlight.melee ? '百机大战' : this.inputFlight.practice ? '单人练习赛'
          : this.inputSettings.mode === 'team' ? '团队对抗' : '自由联飞';
    }
  }

  notice(text, tone = '', duration = 1900) {
    if (!text) return;
    this.noticeUntil = performance.now() + duration;
    const element = this.elements.clubCombatNotice;
    element.hidden = false;
    element.dataset.tone = tone;
    this.text('clubCombatNotice', text);
  }

  announce(text, tone = '') {
    this.feed.unshift({ text, tone, end: performance.now() + 6_000 });
    if (this.feed.length > 4) this.feed.pop();
    this.paintFeed();
  }

  paintFeed() {
    this.elements.clubKillFeed.replaceChildren(...this.feed.map(item => {
      const element = document.createElement('li');
      element.textContent = item.text;
      if (item.tone) element.dataset.tone = item.tone;
      return element;
    }));
  }

  radar(entities, ref, camera, mode, selectedTarget, allowMarkers) {
    const active = new Set();
    const candidates = [];
    const touchLayout = coarse.matches || getInputDevice() === 'touch';
    let upperInset = camera.aspect < .85 ? .51 : .55;
    let lowerInset = -.72;
    if (touchLayout) {
      const now = performance.now();
      if (this.markerBounds?.aspect !== camera.aspect || this.markerBounds.until < now) {
        const height = this.root.clientHeight;
        const top = Math.max(0, ...this.topControls.filter(control => control.offsetHeight).map(control => control.offsetTop + control.offsetHeight)) + 14;
        const bottom = Math.min(height, ...this.flightControls.filter(control => control.offsetHeight).map(control =>
          control.offsetTop + (control.offsetParent === this.commands ? this.commands.offsetTop : 0))) - 14;
        this.markerBounds = { aspect: camera.aspect, until: now + 80, height, top, bottom };
      }
      const { height, top, bottom } = this.markerBounds;
      if (height > 0) {
        // Short landscape stages can have no gap between HUD and touch controls.
        // Keep tags below the compass even when the preferred band collapses.
        upperInset = Math.min(upperInset, 1 - 2 * Math.min(top, height * .58) / height);
        lowerInset = Math.min(upperInset, Math.max(lowerInset, 1 - 2 * bottom / height));
      }
    }
    camera.getWorldDirection(this.look);
    if (allowMarkers) for (const { id, name, team, position, alive } of entities) {
      if (!alive || id === ref.id) continue;
      const isEnemy = mode === 'melee' || mode === 'team' && team !== ref.team;
      const range = position.distanceTo(ref.position);
      if (range > (isEnemy ? 240 : 400)) continue;
      active.add(id);
      let marker = this.markers.get(id);
      if (!marker) {
        marker = document.createElement('span');
        marker.className = 'club-aircraft-marker';
        marker.dataset.player = id;
        this.markers.set(id, marker);
        this.elements.clubMarkers.append(marker);
      }
      const behind = this.point.copy(position).sub(camera.position).dot(this.look) < 0;
      this.point.copy(position);
      this.point.y += 3;
      this.point.project(camera);
      const rawX = (behind ? -1 : 1) * this.point.x;
      const rawY = (behind ? -1 : 1) * this.point.y;
      const sideEdge = Math.abs(rawX) > .85;
      const verticalEdge = rawY > upperInset || rawY < lowerInset;
      const edge = behind || sideEdge || verticalEdge;
      const x = Math.max(-.85, Math.min(.85, rawX));
      const y = Math.max(lowerInset, Math.min(upperInset, rawY));
      const percent = 50 + x * 50;
      const selected = selectedTarget === id;
      marker.dataset.relation = isEnemy ? 'enemy' : 'friend';
      marker.dataset.selected = String(selected);
      const horizontal = touchLayout && !behind && sideEdge !== verticalEdge ? sideEdge : Math.abs(rawX / .85) > Math.abs(rawY / .72);
      const pointer = !edge ? '' : horizontal ? (rawX > 0 ? ' →' : ' ←') : (rawY > 0 ? ' ↑' : ' ↓');
      const read = `${isEnemy ? '▲' : '●'} ${name} · ${Math.round(range * 8)} m${pointer}`;
      if (marker.textContent !== read) marker.textContent = read;
      candidates.push({ marker, x: percent, y: 50 - y * 50, range, selected, edge, enemy: isEnemy });
    }
    this.placeMarkers(candidates, touchLayout, upperInset, lowerInset);
    for (const [id, element] of this.markers) if (!active.has(id)) {
      element.remove();
      this.markers.delete(id);
    }
  }

  placeMarkers(candidates, touch, upperInset, lowerInset) {
    const crowded = candidates.length > 4;
    const width = crowded ? this.root.clientWidth : 0, height = crowded ? this.root.clientHeight : 0;
    const used = [];
    if (width && height) {
      for (const entry of candidates) {
        entry.width = entry.marker.offsetWidth + 4;
        entry.height = entry.marker.offsetHeight + 4;
      }
      candidates.sort((a, b) => Number(b.selected) - Number(a.selected) || Number(a.edge) - Number(b.edge) ||
        Number(b.enemy) - Number(a.enemy) || a.range - b.range);
    }
    for (const { marker, x, y, width: labelWidth, height: labelHeight } of candidates) {
      let top = y;
      let shown = true;
      if (width && height) {
        const anchor = touch ? x / 100 : .5;
        const left = x / 100 * width - labelWidth * anchor;
        const desired = y / 100 * height;
        const min = (1 - upperInset) * height / 2;
        const max = (1 - lowerInset) * height / 2;
        const row = [0, 1, -1, 2, -2, 3, -3].find(index => {
          const center = desired + index * labelHeight;
          return center >= min - .1 && center <= max + .1 && used.every(other =>
            left + labelWidth <= other.left || left >= other.right ||
            Math.abs(center - other.center) >= (labelHeight + other.height) / 2);
        });
        shown = row !== undefined;
        if (shown) {
          const center = desired + row * labelHeight;
          top = center * 100 / height;
          used.push({ center, left, right: left + labelWidth, height: labelHeight });
        }
      }
      marker.style.visibility = shown ? '' : 'hidden';
      marker.style.left = `${x}%`;
      marker.style.top = `${top}%`;
      marker.style.setProperty('--club-marker-shift', touch ? `${-x}%` : '-50%');
    }
  }

  update({ snapshot, room, self, now, watched, alternatives, lock, canFly, showBrake, rtt }) {
    const teamMode = room.settings.mode === 'team';
    const practice = Boolean(room.practice);
    const melee = Boolean(room.melee);
    const oneOnOne = practice && room.teamSize === 1;
    const el = this.elements;
    this.root.hidden = false;
    this.root.dataset.mode = room.settings.mode;
    this.root.dataset.alive = String(Boolean(self?.alive));
    const alive = Boolean(self?.alive);
    const observers = alive ? 0 : Math.min(2, alternatives ?? 0);
    if (this.inputSettings?.mode !== room.settings.mode || this.inputSettings?.showWeapons !== room.settings.showWeapons
      || this.inputFlight?.alive !== alive || this.inputFlight?.alternatives !== observers ||
      this.inputFlight?.practice !== practice || this.inputFlight?.oneOnOne !== oneOnOne || this.inputFlight?.melee !== melee) {
      this.inputSettings = room.settings;
      this.inputFlight = { alive, alternatives: observers, practice, oneOnOne, melee };
      el.clubScore.setAttribute('aria-label', melee ? '百机大战，按住查看战绩' : practice ? '练习赛比分，按住查看战绩' : '队伍比分，按住查看战绩');
      this.inputHint();
    }
    const time = performance.now();
    if (this.noticeUntil < time) el.clubCombatNotice.hidden = true;
    if (this.feed.some(item => item.end <= time)) {
      this.feed = this.feed.filter(item => item.end > time);
      this.paintFeed();
    }
    el.clubScore.hidden = !teamMode;
    el.clubFreeBadge.hidden = teamMode;
    el.clubHealth.hidden = !teamMode;
    el.clubCombatRead.hidden = !alive || (!teamMode && room.settings.showWeapons === false);
    const weapons = teamMode || room.settings.showWeapons !== false;
    this.flare.hidden = !self?.alive || !weapons;
    this.brake.hidden = !alive || !(showBrake || self.grounded || self.gearDown || !teamMode);
    this.brake.disabled = !canFly;
    this.lock.hidden = !self?.alive || !teamMode;
    this.nextTarget.hidden = this.lock.hidden || oneOnOne || !self.airLock;
    el.clubCross.hidden = !self?.alive || teamMode || room.settings.showWeapons === false;
    this.lock.disabled = this.nextTarget.disabled = !canFly;
    this.lock.setAttribute('aria-pressed', String(lock));
    this.flare.disabled = !canFly || !self?.flare;
    if (!el.clubScoreboard.hidden) {
      this.text('scoreTitle', teamMode ? '对局战绩' : '联飞名册');
      this.text('scoreSummary', teamMode && !melee ? `${oneOnOne ? '你' : '红队'} ${snapshot.score?.red ?? 0}  /  ${snapshot.score?.blue ?? 0} ${oneOnOne ? '教练机' : '蓝队'}` : snapshot.players.length + ' 人');
      updateScoreTable(el.scoreRoster, snapshot.players, room, self?.id);
    }
    this.text('clubScoreRed', melee ? `击落 ${self?.kills ?? 0}` : `${oneOnOne ? '你' : '▲'} ${snapshot.score?.red ?? 0}`);
    this.text('clubScoreBlue', melee ? `AI ${snapshot.players.length - 1}` : `${snapshot.score?.blue ?? 0} ${oneOnOne ? '教练机' : '●'}`);
    const timer = Number.isFinite(snapshot.endsAt) ? clockText(secondsLeft(snapshot.endsAt, now)) : '';
    const remaining = melee ? '自由混战' : practice ? [timer, `先到 ${room.settings.killTarget} 分`].filter(Boolean).join(' · ') : timer || '不限时';
    this.text('clubClock', remaining);
    this.text('clubFreeCount', `· ${snapshot.players.length} / ${room.settings.capacity} 人`);
    const squad = melee ? room.name : practice ? [oneOnOne ? '' : `${room.teamSize} 对 ${room.teamSize}`, room.difficultyLabel].filter(Boolean).join(' · ')
      : teamMode ? teamLabel(self?.team) : '';
    this.text('clubSquad', `${squad ? squad + ' · ' : ''}${zoneLabel(room.settings.zone)}${Number.isFinite(rtt) ? ` · ${rtt} ms` : ''}`);
    const hp = self?.hp ?? 0;
    this.text('clubHp', String(Math.ceil(hp)));
    if (el.clubHpBar.value !== hp) el.clubHpBar.value = hp;
    const integrity = hp <= 30 ? 'critical' : hp <= 65 ? 'damaged' : 'normal';
    if (el.clubHealth.dataset.state !== integrity) el.clubHealth.dataset.state = integrity;
    this.text('clubIntegrity', hp <= 30 ? '机体危急' : hp <= 65 ? '机体受损' : hp < 100 ? '轻微受损' : '机体完整');
    const heat = Math.round(Math.max(0, Math.min(1, self?.heat ?? 0)) * 100);
    this.text('clubHeat', heat + '%');
    this.text('clubGunState', self?.overheated ? '过热冷却' : '热度');
    el.clubGunRead.classList.toggle('slot-alert', Boolean(self?.overheated));
    const nextWing = self?.nextMissileStation === 'left' ? '左翼' : self?.nextMissileStation === 'right' ? '右翼' : '';
    const nextIndex = self?.nextMissileStation === 'right' ? 1 : 0;
    const rackReadyAt = self?.missileMountReadyAt?.[nextIndex] ?? 0;
    const cooldown = secondsLeft(Math.max(self?.missileReadyAt ?? 0, rackReadyAt), now);
    const loading = self?.missileMounts?.[nextIndex] === false;
    const racks = self?.missileMounts ?? self?.missileMountReadyAt?.map(ready => ready <= now);
    this.text('clubMissileCount', racks ? racks.filter(Boolean).length + '/' + racks.length : '—');
    const refilling = snapshot.weaponCapacity && racks?.includes(false);
    if (refilling) {
      const nextRefill = Math.min(...self.missileMountReadyAt.filter((_, i) => !racks[i]));
      const refillSeconds = secondsLeft(nextRefill, now);
      this.text('clubMissileState', refillSeconds ? `装填 ${refillSeconds}s` : '装填中');
    } else {
      this.text('clubMissileState', cooldown ? `${rackReadyAt > now ? '装填' : '冷却'} ${cooldown}s`
        : loading ? '装填中' : nextWing + '就绪');
    }
    const flares = self?.flare ?? 0;
    this.text('clubFlareCount', flares + '/' + (snapshot.weaponCapacity?.flare ?? 1));
    this.text('clubFlareState', self?.flareUntil > now ? `释放中 ${secondsLeft(self.flareUntil, now)}s` : flares ? '待命' : '已耗尽');
    const threat = !self?.alive ? '' : self.threats?.length ? (flares ? '导弹来袭 · 使用干扰弹' : '导弹来袭')
      : self.lockedBy?.length ? '敌机正在锁定你'
      : self.protectionUntil > now ? `起飞保护 · ${secondsLeft(self.protectionUntil, now)} 秒` : '';
    el.clubThreat.hidden = !threat;
    const danger = Boolean(self?.threats?.length || self?.lockedBy?.length);
    el.clubThreat.dataset.tone = danger ? 'danger' : threat.startsWith('起飞保护') ? 'protection' : '';
    this.text('clubThreat', threat);
    const boundary = self?.alive && self.boundaryUntil > now
      ? `已离开交战航区 · ${secondsLeft(self.boundaryUntil, now)} 秒内返回`
      : snapshot.emptyUntil > now ? `一队暂时无人 · ${secondsLeft(snapshot.emptyUntil, now)} 秒后结算` : '';
    el.clubBoundary.hidden = !boundary;
    this.text('clubBoundary', boundary);
    el.clubSpectator.hidden = Boolean(self?.alive);
    if (!self?.alive) {
      const respawn = self?.respawnAt > now ? `复飞倒计时 ${secondsLeft(self.respawnAt, now)} 秒` : practice || melee ? '等待复飞' : '等待服务器复飞';
      this.text('clubRespawn', respawn);
      this.text('clubWatch', watched ? `${melee ? '观战' : '观战队友'} · ${watched.name}` : '航区观察镜头');
      for (const [index, button] of [...el.clubSpectator.querySelectorAll('button')].entries()) {
        button.disabled = alternatives < 2;
        button.setAttribute('aria-label', `观战${index ? '下一位' : '上一位'}${melee ? '飞行员' : '队友'}`);
      }
    }
  }
}
