import * as T from 'three';
import { $, scene } from '../core/renderer.js';
import { angle } from '../core/math.js';
import { flightState, navigationState, viewState } from '../state/session.js';
import { velocity } from '../simulation/flight-context.js';
import { relaunch } from '../simulation/rescue.js';
import { RunwayFlight, runwayGates } from '../simulation/runway-flight.js';
import { runwayLessons } from '../club/shared/airport.js';
import { localAirport, MAP_DEPTH, MAP_WIDTH, worldDelta } from '../club/shared/world.js';
import { clubActive } from '../club/client/mode.js';
import { fire, rig } from '../models/aircraft.js';
import { contact, beforeP, beforeQ } from '../world/collision.js';
import { placeMap } from '../world/harbors.js';
import { exitChallenge } from './challenge.js';
import { exitLockPractice } from './lock-practice.js';
import { clearTargetLock } from './target-lock.js';
import { pilotFlightInput } from './joystick.js';
import { GROUND, KMH_PER_UNIT, METRES_PER_UNIT } from '../club/shared/flight-tuning.js';
import { getInputDevice, onInputDevice } from './input-device.js';
import { buttonLabel, keyLabel } from './input-bindings.js';
import { release } from './input-reset.js';
import { refresh } from './instruments.js';
import { playSound } from './feedback.js';
import './runway-training.css';

const panel = $('runwayHud'), brake = $('runwayBrake'), nextGate = new T.Mesh(
  new T.RingGeometry(.964, 1, 64),
  new T.MeshBasicMaterial({ color: 0xffd281, transparent: true, opacity: .75, depthWrite: false, side: T.DoubleSide }),
);
nextGate.name = '起落航线引导门';
nextGate.visible = false;
scene.add(nextGate);
let lesson, shownPhase, shownGate, paintedAt = 0;
const phaseLabel = {
  taxi: '地面滑跑', climb: '离地爬升', circuit: '绕场飞行', approach: '最后进近',
  enroute: '航路飞行', rollout: '接地滚行', complete: '训练完成', failed: '需要重试',
};
const metric = (value, digits = 0) => Number(value).toFixed(digits);

export const runwayActive = () => Boolean(lesson);
export const runwayDone = () => Boolean(lesson?.done);

function setPose(pose) {
  rig.position.set(pose.x, pose.y, pose.z);
  rig.quaternion.fromArray(pose.q);
}

export function startRunway(mode, approach = false) {
  if (clubActive() || !Object.hasOwn(runwayLessons, mode)) return;
  exitLockPractice();
  exitChallenge();
  release();
  lesson = new RunwayFlight(mode);
  if (approach) lesson.restart(true);
  relaunch({ fromStart: true });
  navigationState.destination = navigationState.arrived = null;
  setPose(lesson.pose);
  velocity.set(0, 0, 0);
  syncFlight(lesson.pose);
  $('toolsMenu').open = false;
  $('notice').classList.remove('visible');
  clearTargetLock();
  document.body.dataset.runway = mode;
  panel.hidden = brake.hidden = false;
  $('runwayTitle').textContent = runwayLessons[mode].title;
  $('runwayApproach').hidden = mode !== 'circuit';
  viewState.first = true;
  shownPhase = shownGate = null;
  fire.visible = false;
  placeMap(rig.position, flightState.clock);
  refresh();
  paintRunway(true);
}

export function restartRunway(approach = false) {
  if (lesson) startRunway(lesson.mode, approach);
}

export function exitRunway() {
  if (!lesson) return;
  lesson = null;
  delete document.body.dataset.runway;
  panel.hidden = brake.hidden = true;
  nextGate.visible = false;
  release();
  relaunch({ fromStart: true });
}

export function bindRunway() {
  $('runwayBack').onclick = () => {
    exitRunway();
    document.dispatchEvent(new Event('runway-left'));
  };
  $('runwayRetry').onclick = () => restartRunway();
  $('runwayApproach').onclick = () => restartRunway(true);
  onInputDevice(() => paintRunway(true));
  for (const event of ['dudu-bindings-change', 'dudu-gamepad-labels']) {
    document.addEventListener(event, () => paintRunway(true));
  }
}

export function stepRunway(dt) {
  if (!lesson || lesson.done) return;
  const previous = lesson.phase;
  const previousGate = lesson.gate;
  const input = pilotFlightInput();
  lesson.step(dt, input, (_before, pose) => {
    setPose(pose);
    return contact(beforeP, beforeQ);
  });
  const { pose } = lesson;
  setPose(pose);
  velocity.subVectors(rig.position, beforeP).multiplyScalar(1 / dt);
  syncFlight(pose);
  fire.visible = input.boost && !input.brake && !lesson.done && pose.mult > 1.08;
  fire.scale.x = .42 + (pose.mult - 1) * 1.28;
  if (lesson.phase !== previous) {
    refresh();
    if (lesson.phase === 'rollout') playSound('land');
    else if (lesson.phase === 'complete') playSound('win');
    else if (lesson.phase === 'failed') playSound('failed');
  }
  if (previousGate && lesson.gate !== previousGate && lesson.phase !== 'complete') playSound('ring');
}

function syncFlight(pose) {
  Object.assign(flightState, { heading: pose.heading, pitch: pose.pitch, bank: pose.roll,
    airspeed: pose.speed, actualSpeed: pose.speed, mult: pose.mult,
    grounded: pose.grounded, gear: pose.gear, gearDown: pose.gearDown });
}

export function runwayGroundQuiet() {
  if (!lesson) return false;
  const p = lesson.pose;
  const local = localAirport(p.x, p.z);
  return lesson.grounded || lesson.done || lesson.phase === 'approach' && Math.abs(local.z) < 10 &&
    Math.abs(Math.cos(p.heading)) > .94 && lesson.sink <= GROUND.touchdownSink;
}

function guideText() {
  const device = getInputDevice();
  const power = device === 'gamepad' ? buttonLabel(6) : device === 'touch' ? '加速' : keyLabel('ShiftLeft');
  const brakes = device === 'gamepad' ? buttonLabel(14) : device === 'touch' ? '减速键' : keyLabel('KeyB');
  const pitch = device === 'keyboard' ? keyLabel('KeyS') : '摇杆向后';
  switch (lesson.phase) {
    case 'taxi': return lesson.pose.speed < GROUND.rotationSpeed
      ? `${device === 'touch' ? '按住加速键' : `按住 ${power} 加速`} · 到 285 km/h 后 ${pitch} 抬轮`
      : `按住 ${pitch} 抬轮 · 保持跑道中线`;
    case 'approach': return `沿中线进近 · 250–295 km/h · 主轮接地后按 ${brakes}`;
    case 'rollout': return `保持中线，按住 ${brakes} 刹停`;
    case 'complete': return lesson.landing ? '接地与刹停完成' : '已通过离场门';
    case 'failed': return lesson.reason;
    default: return '沿引导门绕飞，微调俯仰和航向。';
  }
}

function gateText(gate) {
  if (!gate) return lesson.phase === 'enroute' ? '回场时沿跑道延伸线进近' : '';
  const { pose } = lesson;
  const dx = worldDelta(gate.center[0] - pose.x, MAP_WIDTH);
  const dz = worldDelta(gate.center[2] - pose.z, MAP_DEPTH);
  const bearing = angle(Math.atan2(-dz, dx) - pose.heading);
  const turn = Math.abs(bearing) < .14 ? '直飞' : (bearing > 0 ? '向左' : '向右') + metric(Math.abs(bearing) * 180 / Math.PI) + '°';
  return `${gate.label} · ${turn} · ${metric(Math.hypot(dx, dz) * 8)} m`;
}

function paintRunway(force = false) {
  if (!lesson || !force && shownPhase === lesson.phase && shownGate === lesson.gate && performance.now() < paintedAt + 76) return;
  paintedAt = performance.now();
  const { phase, pose, done, landing, gate } = lesson;
  if (phase !== shownPhase || gate !== shownGate) {
    panel.dataset.phase = phase;
    const index = lesson.mode === 'circuit' && !lesson.assistedRestart ? ` · ${lesson.index}/${runwayGates.length}` : '';
    $('runwayPhase').textContent = (lesson.assistedRestart ? '进近练习 · ' : '') + phaseLabel[phase] + index;
    shownPhase = phase;
    shownGate = gate;
  }
  const local = localAirport(pose.x, pose.z);
  $('runwayGuide').textContent = guideText();
  $('runwayGate').textContent = gateText(gate);
  $('runwayGate').hidden = !gate && phase !== 'enroute';
  $('runwaySpeed').textContent = metric(pose.speed * KMH_PER_UNIT) + ' km/h';
  $('runwaySink').textContent = phase === 'approach' || landing
    ? metric(Math.max(0, landing?.sink ?? lesson.sink) * METRES_PER_UNIT, 1) + ' m/s' : '—';
  $('runwayDrift').textContent = phase === 'approach' || lesson.grounded || landing
    ? metric(Math.abs(landing?.offset ?? local.z) * 8, 1) + ' m' : '—';
  $('runwayGear').textContent = lesson.gear >= .96 ? '放下' : lesson.gear <= .04 ? '收起' : lesson.gearTarget ? '放下中' : '收起中';
  $('runwayRetry').classList.toggle('runway-main-action', done);
  brake.disabled = done || !flightState.playing;
}

export function renderRunway() {
  if (!lesson) return;
  paintRunway();
  const gate = lesson.gate;
  nextGate.visible = Boolean(gate);
  if (!gate) return;
  const [x, y, z] = gate.center, [nx, , nz] = gate.normal;
  nextGate.position.set(rig.position.x + worldDelta(x - rig.position.x, MAP_WIDTH), y,
    rig.position.z + worldDelta(z - rig.position.z, MAP_DEPTH));
  nextGate.rotation.y = Math.atan2(nx, nz);
  nextGate.scale.setScalar(gate.radius);
}
