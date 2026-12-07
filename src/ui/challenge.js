import * as T from 'three';
import { $, scene } from '../core/renderer.js';
import { angle } from '../core/math.js';
import { rig } from '../models/aircraft.js';
import { flightState, viewState } from '../state/session.js';
import { challenge, courses, direction, gateRadius, lighthouseCourses, lighthouseTimeLimit } from '../state/challenge.js';
import { readRaceBest, saveRaceBest, traceInterval } from '../state/race-records.js';
import { makeRing, lightRing } from '../effects/course-lights.js';
import { RaceGhost } from '../effects/race-ghost.js';
import { airborne, forward, velocity } from '../simulation/flight-context.js';
import { relaunch } from '../simulation/rescue.js';
import { gateAim } from '../simulation/ring-course.js';
import { regions, worldDelta, mapWidth, mapDepth } from '../world/regions.js';
import { placeMap } from '../world/harbors.js';
import { resetSmoke } from '../effects/trails.js';
import { release } from './input-reset.js';
import { refresh } from './instruments.js';
import { CRUISE as cruise } from '../club/shared/flight.js';
import { feedback, playSound } from './feedback.js';
import { openNavigation } from './navigation.js';
import { clubActive } from '../club/client/mode.js';
import { exitLockPractice } from './lock-practice.js';
import './challenge-race.css';

let selected = courses[0], lastIndex = -1, lastStatus = 'idle';
let best, practiceBest, trace = [], recordStatus = '';
const ghost = new RaceGhost(scene);
const tracePosition = new T.Vector3(), traceRotation = new T.Quaternion();
const courseGroup = new T.Group();
courseGroup.name = '穿环航线';
courseGroup.visible = false;
scene.add(courseGroup);
const rings = courses[0].gates.map((_,i) => makeRing(i));
courseGroup.add(...rings);
const heading = new T.Vector3();
const hud = $('challengeRead');
const guide = $('challengeGuide');
const arrow = $('challengeArrow');
const timeLabel = $('challengeTime');
const meters = value => `${Math.round(value * 8)}\u00a0m`;
const seconds = value => `${value.toFixed(2)} 秒`;
const deltaTime = value => `${value > 0 ? '+' : value < 0 ? '−' : '±'}${seconds(Math.abs(value))}`;

function startChallenge(course = selected) {
  if (clubActive()) return;
  exitLockPractice();
  selected = course;
  const timed = Boolean(course.level);
  relaunch({ fromStart: timed });
  challenge.start(course.gates, { timed });
  best = challenge.timed ? readRaceBest(course) : null;
  practiceBest = challenge.timed && course.checkpoints ? readRaceBest(course, true) : null;
  recordStatus = '';
  trace = [];
  ghost.setTrace(best?.trace);
  launchOnCourse(course.start);
  if (challenge.timed) trace.push(sample(0, rig.position, rig.quaternion));
}

function launchOnCourse(start) {
  flightState.mode = 'manual';
  flightState.playing = true;
  flightState.grounded = flightState.gearDown = false;
  flightState.gear = 0;
  flightState.heading = Math.atan2(-start.normal[2], start.normal[0]);
  flightState.pitch = Math.asin(start.normal[1]);
  flightState.bank = flightState.rollRate = flightState.pitchRate = 0;
  flightState.airspeed = flightState.actualSpeed = cruise;
  flightState.mult = 1;
  rig.position.fromArray(start.center);
  rig.rotation.set(0, flightState.heading, flightState.pitch, 'YZX');
  velocity.fromArray(start.normal).multiplyScalar(cruise);
  viewState.camMode = 3;
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  viewState.first = true;
  challenge.gates.forEach(({ normal: [x, y, z], radius }, i) => {
    rings[i].userData.passedAt = -Infinity;
    rings[i].scale.setScalar(radius / gateRadius);
    rings[i].rotation.set(-Math.asin(y), Math.atan2(x, z), 0, 'YXZ');
  });
  lastIndex = -1;
  $('raceSplits').open = false;
  $('navDialog').close();
  $('toolsMenu').open = false;
  $('notice').classList.remove('visible');
  placeMap(rig.position, flightState.clock);
  resetSmoke();
  release();
  updateChallenge();
}

function resumeCheckpoint() {
  if (clubActive() || !selected.checkpoints || challenge.status === 'idle' ||
      challenge.index === 0 || challenge.index >= selected.gates.length) return;
  relaunch({ fromStart: true });
  challenge.resumeCheckpoint();
  const center = selected.gates[challenge.index - 1].center;
  const normal = direction(center, selected.gates[challenge.index].center);
  trace.length = 0;
  ghost.setTrace(null);
  launchOnCourse({ center, normal });
}

function exitChallenge() {
  if (clubActive() || challenge.status === 'idle') return;
  challenge.status = 'idle';
  ghost.setTrace(null);
  updateChallenge();
  feedback('已返回自由飞行');
}

function updateChallenge() {
  const { index, gates, status, timed } = challenge;
  const active = status === 'active';
  const visible = status !== 'idle';
  const changed = status !== lastStatus;
  document.body.classList.toggle('hasCourse', visible);
  hud.toggleAttribute('data-race', visible && timed);
  hud.classList.toggle('practiceHud', visible && timed);
  hud.hidden = !visible;
  courseGroup.visible = active || status === 'complete';
  if (changed) {
    lastStatus = status;
    refresh();
  }
  if (!visible) return;
  hud.dataset.state = status;
  hud.dataset.passed = String(index);
  if (index !== lastIndex || changed) {
    const title = timed ? `${selected.name} ${selected.label}` : selected.name;
    $('challengeTitle').textContent = `${title} · ${index}/${gates.length}`;
    $('raceRead').hidden = !timed;
    $('raceRetry').hidden = !timed;
    $('challengeCheckpoint').hidden = !selected.checkpoints || index === 0 || index >= gates.length;
    if (timed) updateRaceRead();
  }
  const time = timed ? seconds(challenge.elapsed) : `${challenge.elapsed.toFixed(1)} 秒`;
  if (timeLabel.textContent !== time) timeLabel.textContent = time;
  if (active) {
    const { offset: [dx, dy, dz], returning } = gateAim(rig.position.toArray(), gates[index]);
    heading.copy(forward).applyQuaternion(rig.quaternion);
    const bearing = angle(Math.atan2(dx, -dz) - Math.atan2(heading.x, -heading.z));
    arrow.style.setProperty('--bearing', `${bearing}rad`);
    const destination = returning ? `漏环 · 绕回第 ${index + 1} 环` : `第 ${index + 1} 环`;
    const turn = Math.abs(bearing) < 0.16 ? '' : (bearing < 0 ? '左转 · ' : '右转 · ');
    const altitude = Math.abs(dy) < 1.6 ? '保持高度' : `${dy > 0 ? '升' : '降'} ${meters(Math.abs(dy))}`;
    const previews = Math.min(selected.previewCount ?? 0, gates.length - index - 1);
    const next = timed && previews && !returning ? ` · 后续 ${index + 2}${previews === 2 ? '、' + (index + 3) : ''}` : '';
    guide.textContent = `${destination} · ${meters(Math.hypot(dx, dy, dz))} · ${turn}${altitude}${next}`;
  } else guide.textContent = status === 'complete' ? '六环完成' : `${challenge.reason} · 本次已结束`;
  if (courseGroup.visible) {
    rings.forEach((ring,i) => {
      lightRing(ring,flightState.clock,active && i >= index && i <= index + (selected.previewCount ?? 2),i === index);
      const [x,y,z] = gates[i].center;
      ring.position.set(rig.position.x + worldDelta(x-rig.position.x,mapWidth),y,
        rig.position.z + worldDelta(z-rig.position.z,mapDepth));
    });
    courseGroup.visible = rings.some(ring => ring.visible);
  }
  arrow.hidden = !active;
  if (index !== lastIndex || changed) {
    $('challengeAnnounce').textContent = active ? `已穿过 ${index} 环，共 ${gates.length} 环` : guide.textContent;
    lastIndex = index;
  }
}

function updateRaceRead() {
  const { splits, practice, status } = challenge;
  const reference = practice ? practiceBest : best;
  const last = splits.length - 1;
  const comparison = last >= 0 && reference ? ` · 累计差 ${deltaTime(splits[last] - reference.splits[last])}` : '';
  const result = status === 'complete' && recordStatus === 'saved' ? ' · 新纪录'
    : status === 'complete' && recordStatus === 'unavailable' ? ' · 本次成绩无法保存' : '';
  const record = reference ? '最佳 ' + seconds(reference.time) : '首次计时';
  $('raceProgress').textContent = `${practice ? '检查点练习 · ' : ''}${record}${comparison}${result}`;
  const list = $('raceSplitList');
  list.replaceChildren(...splits.map((cumulative, i) => {
    const line = document.createElement('li');
    const label = document.createElement('span');
    const split = document.createElement('time');
    label.textContent = `第 ${i + 1} 环`;
    split.textContent = seconds(cumulative - (splits[i - 1] ?? 0));
    line.append(label, split);
    if (reference) {
      const difference = document.createElement('span');
      const delta = cumulative - reference.splits[i];
      difference.dataset.delta = delta < 0 ? 'ahead' : delta > 0 ? 'behind' : 'even';
      difference.textContent = deltaTime(delta);
      line.append(difference);
    }
    return line;
  }));
  const practiceRead = $('racePracticeBest');
  const savedPractice = practice && status === 'complete' && recordStatus === 'saved' ? challenge.elapsed : practiceBest?.time;
  practiceRead.hidden = !savedPractice;
  practiceRead.textContent = savedPractice ? `练习最佳 ${seconds(savedPractice)}` : '';
  $('raceSplits').hidden = !splits.length;
}

function sample(time, position, rotation) {
  return [time, ...position.toArray().map(value => Number(value.toFixed(3))),
    ...rotation.toArray().map(value => Number(value.toFixed(5)))];
}

function recordStep(from, rotation, elapsedBefore, dt) {
  const { elapsed, status, practice, splits } = challenge;
  const complete = status === 'complete';
  if (!practice && elapsed > elapsedBefore) {
    const stamp = trace[0] ? trace.length * traceInterval : 0;
    // The fixed simulation step is shorter than one trace interval.
    if (complete || elapsed + 1e-9 >= stamp) {
      const time = complete ? elapsed : stamp;
      const t = Math.min(1, (time - elapsedBefore) / dt);
      tracePosition.copy(from).lerp(rig.position, t);
      traceRotation.copy(rotation).slerp(rig.quaternion, t);
      if (time > trace.at(-1)[0]) trace.push(sample(time, tracePosition, traceRotation));
    }
  }
  if (complete) {
    recordStatus = saveRaceBest(selected, { time: elapsed, splits, trace }, practice);
    updateLighthouseChoices();
  }
}

function stepChallenge(from, rotation, dt) {
  if (challenge.status !== 'active') return;
  if (!airborne()) challenge.end(flightState.mode === 'crashed' ? '碰撞' : '已离机');
  else if (challenge.timed && flightState.mode !== 'manual') challenge.end('飞行模式已切换');
  else {
    const previous = challenge.index, elapsedBefore = challenge.elapsed;
    const duration = challenge.timed ? Math.min(dt, lighthouseTimeLimit - elapsedBefore) : dt;
    const finish = duration < dt ? tracePosition.copy(from).lerp(rig.position, duration / dt) : rig.position;
    challenge.update(from.toArray(), finish.toArray(), duration);
    if (challenge.timed && challenge.elapsed >= lighthouseTimeLimit) challenge.end('已达计时上限');
    if (challenge.timed) recordStep(from, rotation, elapsedBefore, dt);
    for (let i = previous; i < challenge.index; i++) {
      rings[i].userData.passedAt = flightState.clock;
      playSound(i === challenge.gates.length - 1 ? 'win' : 'ring');
    }
  }
}

function updateLighthouseChoices() {
  for (const [i, course] of lighthouseCourses.entries()) {
    const record = readRaceBest(course);
    const archived = readRaceBest({ ...course, rulesVersion: 1 });
    const practice = course.checkpoints && readRaceBest({ ...course, rulesVersion: 1 }, true);
    const records = $('lighthouseOptions').children[i].querySelectorAll('small');
    records[0].textContent = record ? `最佳 ${seconds(record.time)}` : '开始计时';
    records[1].hidden = !archived && !practice;
    records[1].textContent = [archived && `旧规则最佳 ${seconds(archived.time)}`,
      practice && `旧规则检查点练习 ${seconds(practice.time)}`].filter(Boolean).join(' · ');
  }
}

function bindChallenge() {
  lighthouseCourses.forEach((course, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.level = course.level;
    if (!i) button.dataset.region = '0';
    const title = document.createElement('b'), detail = document.createElement('span');
    title.textContent = course.label;
    detail.textContent = course.detail;
    button.append(title, detail, document.createElement('small'), document.createElement('small'));
    button.onclick = () => startChallenge(course);
    $('lighthouseOptions').append(button);
  });
  courses.slice(1).forEach((course, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.region = String(i + 1);
    button.textContent = `${regions[i + 1].name} · ${course.name}`;
    button.onclick = () => startChallenge(course);
    $('otherChallengeChoices').append(button);
  });
  updateLighthouseChoices();
  $('challengeMenu').onclick = () => openNavigation(true);
  $('challengeRestart').onclick = () => startChallenge();
  $('raceRetry').onclick = () => startChallenge();
  $('challengeCheckpoint').onclick = resumeCheckpoint;
  $('challengeExit').onclick = exitChallenge;
  $('crashRestart').onclick = () => {
    if (flightState.mode !== 'crashed') return;
    $(challenge.status === 'idle' ? 'restartFlight' : 'challengeRestart').click();
  };
}
const renderRaceGhost = () => ghost.draw(challenge.elapsed, rig.position, challenge.status === 'active');
export { bindChallenge, exitChallenge, renderRaceGhost, startChallenge, stepChallenge, updateChallenge };
