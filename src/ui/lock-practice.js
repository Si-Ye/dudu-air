import { $, scene } from '../core/renderer.js';
import { AirTargetLock, airTargetObstruction } from '../club/shared/air-target-lock.js';
import { practiceStations, practicePosition } from '../simulation/lock-practice-path.js';
import { createPersonalAircraft } from '../models/personal-aircraft.js';
import { rig } from '../models/aircraft.js';
import { flightState, viewState } from '../state/session.js';
import { keys, velocity } from '../simulation/flight-context.js';
import { relaunch } from '../simulation/rescue.js';
import { placeMap } from '../world/harbors.js';
import { clubActive } from '../club/client/mode.js';
import { exitChallenge } from './challenge.js';
import { drawAirLock, hideAirLock, lockPhaseLabel, placeAirLabel, playAirLockCue } from './air-lock-display.js';
import { release } from './input-reset.js';
import { refresh } from './instruments.js';
import { clearTargetLock } from './target-lock.js';
import { getInputDevice, onInputDevice } from './input-device.js';
import { buttonLabel, keyLabel } from './input-bindings.js';
import './lock-practice.css';

const lock = new AirTargetLock();
const names = $('lockDrillNames');
const panel = $('lockDrillRead');
const status = $('lockDrillStatus');
const lockButton = document.querySelector('[data-hud="lock"]');
const nextButton = document.querySelector('[data-hud="nextTarget"]');
const targets = [];
let exercise = null, time = 0, started = false, next = false, latched = false, previous = null;
let eventText = '', eventUntil = 0;

export const lockPracticeActive = () => exercise !== null;

function placeTargets() {
  for (const [i, target] of targets.entries()) {
    const { model, position } = target;
    const [x, y, z] = practicePosition(exercise, i, time);
    const [nx, ny, nz] = practicePosition(exercise, i, time + .06);
    position.set(x, y, z);
    Object.assign(target, { x, y, z, alive: target.returnAt <= time });
    model.rig.visible = target.alive;
    model.rig.rotation.set(0, Math.atan2(z - nz, nx - x), Math.atan2(ny - y, Math.hypot(nx - x, nz - z)), 'YZX');
    const obstruction = target.alive && airTargetObstruction(practiceStations[exercise], target);
    target.obstruction = obstruction || null;
    target.model.animate({ time });
  }
}

function guide() {
  const device = getInputDevice();
  const keys = device === 'touch' ? '点按锁定 / 下一目标'
    : device === 'gamepad' ? `${buttonLabel(11)} 锁定 · ${buttonLabel(10)} 下一目标`
    : `按住 ${keyLabel('KeyL')} 锁定 · ${keyLabel('KeyT')} 下一目标`;
  $('lockDrillGuide').textContent = `固定观察位 · ${keys}`;
}

export function startLockPractice(kind = 'cross') {
  if (clubActive()) return;
  exitChallenge();
  release();
  exercise = kind;
  time = eventUntil = 0;
  started = next = latched = false;
  lock.clear();
  previous = null;
  if (!targets.length) {
    for (const [i, livery] of ['sunrise', 'seabreeze'].entries()) {
      const model = createPersonalAircraft();
      model.setLivery(livery);
      model.rig.name = `练习机 0${i + 1}`;
      for (const node of ['左翼挂弹', '右翼挂弹']) model.rig.getObjectByName(node).visible = false;
      scene.add(model.rig);
      targets.push({ id: `0${i + 1}`, model, position: model.rig.position, lifeId: 0 });
    }
  }
  for (const target of targets) {
    target.lifeId++;
    target.returnAt = 0;
  }
  relaunch({ fromStart: true });
  const { x, y, z, q } = practiceStations[kind];
  rig.position.set(x, y, z);
  rig.quaternion.fromArray(q);
  flightState.actualSpeed = 0;
  velocity.set(0, 0, 0);
  viewState.camMode = 4;
  viewState.oldView = 3;
  viewState.first = true;
  placeMap(rig.position, flightState.clock);
  placeTargets();
  $('notice').classList.remove('visible');
  $('toolsMenu').open = false;
  clearTargetLock();
  document.body.classList.add('hasLockDrill');
  $('lockDrillTitle').textContent = kind === 'cover' ? '灯塔遮挡训练' : '双目标锁定训练';
  panel.hidden = lockButton.hidden = nextButton.hidden = false;
  lockButton.disabled = nextButton.disabled = false;
  $('lockDrillCross').setAttribute('aria-pressed', String(kind === 'cross'));
  $('lockDrillCover').setAttribute('aria-pressed', String(kind === 'cover'));
  guide();
  refresh();
}

export function exitLockPractice() {
  if (!exercise) return;
  exercise = null;
  lock.clear();
  for (const target of targets) target.model.rig.visible = false;
  hideAirLock();
  names.hidden = panel.hidden = lockButton.hidden = nextButton.hidden = true;
  document.body.classList.remove('hasLockDrill');
  release();
  relaunch({ fromStart: true });
}

export function lockPracticeControl(code) {
  if (!exercise) return false;
  if (code === 'KeyR') $('lockDrillReplay').click();
  if (code === 'KeyL') keys.add(code);
  if (code === 'KeyT') next = true;
  return !['KeyC', 'KeyF', 'KeyH', 'Space'].includes(code);
}

export function lockPracticePad(pressed) {
  if (!exercise) return;
  if (pressed(11)) latched = !latched;
  if (pressed(10)) next = true;
}

export function stepLockPractice(dt) {
  const active = latched || keys.has('KeyL');
  started ||= active || next;
  if (started) {
    time += dt;
    placeTargets();
  }
  lock.update(practiceStations[exercise], targets, { active, next, ms: dt * 1000 });
  next = false;
  const current = lock.view();
  if (['cover', 'terrain'].includes(current.reason)) {
    eventText = `${previous?.id ?? ''} 遮挡 · 锁定解除`;
    eventUntil = time + 2;
  }
  playAirLockCue(previous, current);
  previous = current;
}

export function renderLockPractice() {
  names.hidden = Boolean(document.querySelector('dialog[open]'));
  drawAirLock(lock, rig, targets, !names.hidden);
  for (const [i, target] of targets.entries()) {
    const tag = names.children[i];
    if (!target.alive || target.obstruction) tag.hidden = true;
    else placeAirLabel(tag, target.position, 4);
  }
  const active = latched || keys.has('KeyL');
  lockButton.setAttribute('aria-pressed', String(active));
  panel.dataset.phase = lock.phase;
  panel.dataset.target = lock.id ?? '';
  const readout = time < eventUntil ? eventText
    : lock.id ? `${lock.id} ${lockPhaseLabel[lock.phase]}` : active ? '搜索练习机' : '锁定后开始演示';
  if (status.textContent !== readout) status.textContent = readout;
}

export function bindLockPractice() {
  $('lockDrillCross').onclick = () => { startLockPractice('cross'); started = true; };
  $('lockDrillCover').onclick = () => startLockPractice('cover');
  $('lockDrillReplay').onclick = () => { startLockPractice(exercise); started = true; };
  $('lockDrillRespawn').onclick = () => {
    const target = targets.find(item => item.id === lock.id) ?? targets[0];
    target.lifeId++;
    target.returnAt = time + .9;
    started = true;
    lock.clear('life');
    placeTargets();
    eventText = `${target.id} 复飞 · 锁定解除`;
    eventUntil = time + 1.4;
  };
  $('lockDrillExit').onclick = exitLockPractice;
  lockButton.addEventListener('click', () => { if (exercise) latched = !latched; });
  nextButton.addEventListener('click', () => { if (exercise) next = true; });
  document.addEventListener('dudu-input-reset', () => {
    if (!exercise) return;
    latched = next = false;
    lock.clear();
    previous = null;
  });
  for (const event of ['dudu-bindings-change', 'dudu-gamepad-labels'])
    document.addEventListener(event, guide);
  onInputDevice(guide);
}
