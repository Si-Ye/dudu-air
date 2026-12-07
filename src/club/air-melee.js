import { Vector3 } from 'three';
import { $, camera, canvas } from '../core/renderer.js';
import { AirMelee, MELEE_STEP, MELEE_START } from './shared/air-melee.js';
import { ClubVisuals } from './client/visuals.js';
import { FlightTimeline } from './client/timeline.js';
import { startMeleeCombat } from './client/index.js';
import { MeleeObserver } from './melee-observer.js';
import { clearFlares, emitFlares, updateFlares } from './flares.js';
import { playSound, unlockAudio, updateFlightAudio } from './audio/manager.js';
import { getPilotProfile } from './personal/profile.js';
import { setActiveMelee, activeMelee } from './air-melee-mode.js';
import { rig } from '../models/aircraft.js';
import { keys } from '../simulation/flight-context.js';
import { flightState, viewState } from '../state/session.js';
import { padInput } from '../state/gamepad.js';
import { scenery } from '../world/scenery.js';
import { sky } from '../world/terrain.js';
import { atmosphere } from '../world/atmosphere.js';
import { mapDepth, mapWidth, regions, worldDelta } from '../world/regions.js';
import { renderFlight } from '../world/flight-lighting.js';
import { release } from '../ui/input-reset.js';
import { horizontalInput, verticalInput } from '../ui/joystick.js';
import { exitChallenge } from '../ui/challenge.js';
import { exitLockPractice } from '../ui/lock-practice.js';
import { orbitBy } from '../ui/controls.js';
import { boostLabel, buttonLabel, keyLabel, motionLabel, stickLabel } from '../ui/input-bindings.js';
import { getInputDevice } from '../ui/input-device.js';
import './air-melee.css';

const anchor = new Vector3(), aim = new Vector3(), direction = new Vector3(), soundPosition = new Vector3();
const stepMs = MELEE_STEP * 1000;
const watchKeys = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight']);
const sounds = { gun: 'gun', missile: 'missile', flare: 'flare', death: 'explosion', impact: 'explosion' };

function makePanel() {
  const panel = document.createElement('section');
  panel.id = 'meleeHud';
  panel.setAttribute('aria-labelledby', 'meleeTitle');
  panel.innerHTML = `<div class="melee-hud-head">
    <button id="meleeBack" type="button" aria-label="返回教程及训练">← 返回</button>
    <div><b id="meleeTitle">百机大战</b><small id="meleeMode" role="status"></small></div>
    <button type="button" id="meleeJoin" class="meleePrimary">加入战斗</button>
  </div>
  <div class="melee-readout"><span id="meleeCount"></span><span id="meleeFightCount"></span><span id="meleeArea"></span></div>
  <div class="melee-watch" aria-label="观战镜头">
    <button type="button" id="meleePrevious">上一架</button>
    <button type="button" id="meleeFreeView">自由视角</button>
    <button type="button" id="meleeNext">下一架</button>
  </div>
  <p id="meleeHelp"></p>`;
  document.querySelector('.stage').append(panel);
  return panel;
}

function watchHint() {
  const device = getInputDevice();
  if (device === 'touch') return '摇杆移动 · 拖动转向 · 按住升降';
  if (device === 'gamepad') return `${stickLabel(0)} 移动 · ${stickLabel(2)} 转向 · ${buttonLabel(6)}/${buttonLabel(7)} 升降`;
  const pointer = document.pointerLockElement === canvas ? '鼠标转向 · Esc 释放' : '点画面接管鼠标';
  return `${motionLabel()} 平移 · ${keyLabel('Space')} 升 · ${boostLabel()} 降 · 双击 ${keyLabel('KeyW')} 冲刺 · ${pointer}`;
}

function nearestTo(positions, origin, fallback) {
  let closest = fallback, distance = Infinity;
  for (const point of positions) {
    const next = worldDelta(point.x - origin.x, mapWidth) ** 2 + worldDelta(point.z - origin.z, mapDepth) ** 2;
    if (next < distance) { closest = point; distance = next; }
  }
  return closest;
}

class MeleeView {
  constructor() {
    this.cameraState = new ClubVisuals({ clearFlares, emitFlares, updateFlightAudio });
    this.cameraState.group.name = '百机大战';
    this.observer = new MeleeObserver();
    this.timeline = new FlightTimeline();
    this.panel = makePanel();
    $('meleeBack').onclick = () => this.leave();
    $('meleePrevious').onclick = () => this.follow(-1);
    $('meleeNext').onclick = () => this.follow(1);
    $('meleeFreeView').onclick = () => { this.freeView(); this.captureLook(); };
    $('meleeJoin').onclick = () => this.participate();
    document.addEventListener('dudu-input-reset', () => { this.forwardAt = -Infinity; });
    document.addEventListener('pointerlockchange', () => {
      if (activeMelee() === this && this.observing) this.readout(true);
    });
  }

  get observing() { return Boolean(this.battle && !this.battle.player); }
  get freeLook() { return this.observing && !this.followed; }

  openingView() {
    return nearestTo(this.battle.bots.filter(bot => bot.alive).map(bot => bot.flight), MELEE_START, MELEE_START);
  }

  enter() {
    this.battle = new AirMelee(getPilotProfile());
    setActiveMelee(this);
    this.observer.reset(this.openingView());
    this.watchFrom();
    unlockAudio();
  }

  watchFrom(previousCamera) {
    if (previousCamera) this.observer.takeCamera(previousCamera);
    this.last = null;
    this.rest = 0;
    this.paused = false;
    this.followed = null;
    this.lastRead = -Infinity;
    this.timeline.clear();
    this.timeline.add(this.battle.snapshot(), this.battle.time);
    this.panel.hidden = false;
    $('meleeAltitudeControls').hidden = false;
    document.body.dataset.melee = 'watch';
    this.cameraState.enter();
    rig.visible = false;
    release();
    this.observer.draw(camera);
    anchor.copy(camera.position);
    this.cameraState.anchor.copy(anchor);
    this.readout(true);
    if (getInputDevice() === 'gamepad') $('meleeJoin').focus({ preventScroll: true });
    else this.captureLook();
  }

  captureLook() {
    canvas.focus({ preventScroll: true });
    if (getInputDevice() === 'keyboard' && matchMedia('(pointer: fine)').matches && document.pointerLockElement !== canvas) {
      try { canvas.requestPointerLock?.()?.catch(() => {}); } catch { /* The canvas retains the manual capture gesture. */ }
    }
  }

  leave() {
    setActiveMelee(null);
    delete document.body.dataset.melee;
    this.panel.hidden = true;
    $('meleeAltitudeControls').hidden = true;
    this.battle = null;
    this.timeline.clear();
    this.cameraState.leave();
    release();
    document.dispatchEvent(new Event('melee-left'));
  }

  participate() {
    if (!this.observing) return;
    const tracked = this.battle.match.players.get(this.followed);
    const forward = camera.getWorldDirection(direction);
    const entry = tracked?.alive ? tracked.flight : {
      x: camera.position.x, y: camera.position.y, z: camera.position.z, heading: Math.atan2(-forward.z, forward.x),
    };
    const eye = camera.clone(false);
    this.panel.hidden = true;
    $('meleeAltitudeControls').hidden = true;
    document.body.dataset.melee = 'fly';
    this.cameraState.leave();
    this.timeline.clear();
    if (startMeleeCombat(this.battle, entry, previousCamera => this.watchFrom(previousCamera))) canvas.focus({ preventScroll: true });
    else this.watchFrom(eye);
  }

  freeView() {
    if (this.followed) {
      this.observer.takeCamera(camera);
      this.followed = null;
    }
    this.readout(true);
  }

  follow(direction) {
    const alive = this.timeline.latest.players.filter(bot => bot.alive);
    if (!alive.length) return this.freeView();
    const index = alive.findIndex(bot => bot.id === this.followed);
    const next = index < 0 && direction < 0 ? alive.length - 1 : (index + direction + alive.length) % alive.length;
    this.followed = alive[next].id;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
    this.readout(true);
  }

  look(dx, dy) {
    if (!this.freeLook) return false;
    this.observer.look(dx, dy);
    return true;
  }

  togglePause() { release(); this.paused = !this.paused; this.readout(true); }

  key(code) {
    if (!this.observing) return;
    if (code === 'Escape') {
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      return;
    }
    if (code === 'KeyW') {
      const now = performance.now();
      this.sprinting = now - this.forwardAt < 270;
      this.forwardAt = now;
    }
    if (watchKeys.has(code)) keys.add(code);
    else if (code === 'BracketLeft') this.follow(-1);
    else if (code === 'BracketRight' || code === 'KeyC') this.follow(1);
    else if (code === 'KeyP') this.togglePause();
    else if (code === 'KeyR') {
      this.followed = null;
      this.observer.reset(this.openingView());
      this.readout(true);
    }
  }

  gamepad(pressed, held, dt, axes) {
    if (pressed(8)) return this.leave();
    if (pressed(9)) this.togglePause();
    if (pressed(0)) return this.participate();
    if (pressed(1) || pressed(14)) this.follow(-1);
    else if (pressed(15)) this.follow(1);
    else if (pressed(2)) this.freeView();
    [padInput.x, padInput.y] = axes;
    padInput.brake = held(6);
    padInput.gun = held(7);
    padInput.boost = held(3);
    const sensitivity = this.freeLook ? 570 : 210;
    if (axes[2] || axes[3]) orbitBy(axes[2] * dt * sensitivity, axes[3] * dt * sensitivity);
  }

  readout(force = false) {
    const now = performance.now();
    if (!force && now - this.lastRead < 135) return;
    this.lastRead = now;
    const tracked = this.battle.match.players.get(this.followed);
    const mode = this.paused ? '已暂停' : tracked ? `观战中 · 跟随 ${tracked.member.name}` : '观战中 · 自由视角';
    if ($('meleeMode').textContent !== mode) $('meleeMode').textContent = mode;
    $('meleeCount').textContent = `AI ${this.battle.bots.length} · 空中 ${this.battle.bots.filter(bot => bot.alive).length} 架`;
    $('meleeFightCount').textContent = `已击落 ${this.battle.knockouts}`;
    $('meleeArea').textContent = nearestTo(regions, anchor, regions[0]).name;
    $('meleeFreeView').setAttribute('aria-pressed', String(!this.followed));
    $('meleeHelp').textContent = watchHint();
  }

  watchCamera(sampled, dt) {
    const right = horizontalInput(), forward = verticalInput();
    const climb = Number(keys.has('Space') || padInput.gun) - Number(keys.has('ShiftLeft') || keys.has('ShiftRight') || padInput.brake);
    if (this.followed && (right || forward || climb)) this.freeView();
    const followed = this.battle.match.players.get(this.followed);
    const tracked = followed?.alive && (sampled.players.find(bot => bot.id === this.followed && bot.lifeId === followed.lifeId && bot.alive) ?? followed.flight);
    if (tracked) {
      this.cameraState.position(tracked, aim);
      const azimuth = viewState.orbit + 1.2 - tracked.heading;
      const elevation = Math.max(.07, Math.min(1.38, .39 + viewState.elevation));
      const distance = 29 * viewState.zoom;
      camera.position.set(aim.x + Math.cos(azimuth) * Math.cos(elevation) * distance,
        aim.y + Math.sin(elevation) * distance, aim.z + Math.sin(azimuth) * Math.cos(elevation) * distance);
      camera.up.set(0, 1, 0);
      if (camera.fov !== 43) { camera.fov = 43; camera.updateProjectionMatrix(); }
      camera.lookAt(aim);
      anchor.copy(aim);
      this.observer.takeCamera(camera);
      return;
    }
    if (document.hasFocus()) this.observer.move(right, forward, climb, padInput.boost || this.sprinting && keys.has('KeyW'), dt);
    this.observer.draw(camera);
    anchor.copy(camera.position);
  }

  draw(now, dt) {
    const { battle, timeline, cameraState } = this;
    const elapsed = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (!this.paused && !document.hidden && document.hasFocus() && elapsed >= 0 && elapsed <= 250) {
      this.rest += elapsed;
      while (this.rest + 1e-7 >= stepMs) {
        battle.step();
        this.rest = Math.max(0, this.rest - stepMs);
        timeline.add(battle.snapshot(), battle.time);
      }
    }
    const time = battle.time + this.rest;
    const snapshot = timeline.latest, sampled = timeline.sample(time, stepMs);
    this.watchCamera(sampled, dt);
    camera.updateMatrixWorld();
    cameraState.anchor.copy(anchor);
    flightState.clock = Math.max(0, (time - stepMs) / 1000);
    const motionDt = this.paused ? 0 : dt;
    cameraState.frameStamp += motionDt;
    updateFlightAudio(camera, false);
    scenery(anchor, dt);
    sky.position.copy(camera.position);
    atmosphere(dt, anchor);
    for (const event of battle.takeEvents()) {
      cameraState.position(event, soundPosition);
      if (soundPosition.distanceToSquared(anchor) <= 390 ** 2) cameraState.queue(event);
      if (sounds[event.kind] && soundPosition.distanceToSquared(camera.position) < 150 ** 2) playSound(sounds[event.kind], event);
    }
    cameraState.drawPlayers(sampled.players, snapshot, null, true, true, true, time, motionDt);
    cameraState.drawProjectiles(sampled.projectiles, true, motionDt);
    cameraState.drawEvents(id => battle.match.players.get(id), true, null, time);
    cameraState.fx.step(motionDt);
    updateFlares(motionDt);
    renderFlight(camera, anchor);
    this.readout();
  }
}

let view;
export function startMelee() {
  if (activeMelee()) return;
  exitChallenge();
  exitLockPractice();
  view ??= new MeleeView();
  view.enter();
}
