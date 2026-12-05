import * as T from 'three';
import { $, scene } from '../core/renderer.js';
import { angle } from '../core/math.js';
import { rig } from '../models/aircraft.js';
import { flightState, viewState } from '../state/session.js';
import { challenge, courses } from '../state/challenge.js';
import { makeRing, lightRing } from '../effects/course-lights.js';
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

let selected = 0, lastIndex = -1, lastStatus = 'idle';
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

function startChallenge(regionIndex = selected) {
  if (clubActive()) return;
  selected = regionIndex;
  const { start, gates } = courses[selected];
  relaunch();
  flightState.mode = 'manual';
  flightState.playing = true;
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
  gates.forEach(({ normal: [x, y, z] }, i) => {
    rings[i].userData.passedAt = -Infinity;
    rings[i].rotation.set(-Math.asin(y), Math.atan2(x, z), 0, 'YXZ');
  });
  challenge.start(gates);
  lastIndex = -1;
  lastStatus = challenge.status;
  $('navDialog').close();
  $('toolsMenu').open = false;
  $('notice').classList.remove('visible');
  placeMap(rig.position, flightState.clock);
  resetSmoke();
  release();
  updateChallenge();
}

function exitChallenge() {
  if (clubActive() || challenge.status === 'idle') return;
  challenge.status = 'idle';
  updateChallenge();
  feedback('已返回自由飞行');
}

function updateChallenge() {
  const { index, gates, status } = challenge;
  const active = status === 'active';
  const visible = status !== 'idle';
  const changed = status !== lastStatus;
  document.body.classList.toggle('hasCourse', visible);
  hud.hidden = !visible;
  courseGroup.visible = active || status === 'complete';
  if (changed) {
    lastStatus = status;
    refresh();
  }
  if (!visible) return;
  hud.dataset.state = status;
  hud.dataset.passed = String(index);
  $('challengeTitle').textContent = `${courses[selected].name} · ${index}/${gates.length}`;
  $('challengeTime').textContent = `${challenge.elapsed.toFixed(1)} 秒`;
  if (active) {
    const { offset: [dx, dy, dz], returning } = gateAim(rig.position.toArray(), gates[index]);
    heading.copy(forward).applyQuaternion(rig.quaternion);
    const bearing = angle(Math.atan2(dx, -dz) - Math.atan2(heading.x, -heading.z));
    arrow.style.setProperty('--bearing', `${bearing}rad`);
    const destination = returning ? '绕回环前' : `第 ${index + 1} 环`;
    const turn = Math.abs(bearing) < 0.16 ? '' : (bearing < 0 ? '左转 · ' : '右转 · ');
    const altitude = Math.abs(dy) < 1.6 ? '保持高度' : `${dy > 0 ? '升' : '降'} ${Math.round(Math.abs(dy) * 8)} m`;
    guide.textContent = `${destination} · ${Math.round(Math.hypot(dx, dy, dz) * 8)} m · ${turn}${altitude}`;
  } else guide.textContent = status === 'complete' ? '六环完成！可重开或继续自由飞行' : `${challenge.reason} · 本次已结束`;
  if (courseGroup.visible) {
    rings.forEach((ring,i) => {
      lightRing(ring,flightState.clock,active && i >= index && i < index + 3,i === index);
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

function stepChallenge(from, dt) {
  if (challenge.status !== 'active') return;
  if (!airborne()) challenge.end(flightState.mode === 'crashed' ? '碰撞' : '已离机');
  else {
    const previous = challenge.index;
    challenge.update(from.toArray(), rig.position.toArray(), dt);
    for (let i = previous; i < challenge.index; i++) {
      rings[i].userData.passedAt = flightState.clock;
      playSound(i === challenge.gates.length - 1 ? 'win' : 'ring');
    }
  }
}

function bindChallenge() {
  courses.forEach(({ name }, i) => {
    const button = document.createElement('button');
    button.textContent = `${regions[i].name} · ${name}`;
    button.onclick = () => startChallenge(i);
    $('challengeChoices').append(button);
  });
  $('challengeMenu').onclick = () => openNavigation(true);
  $('challengeRestart').onclick = () => startChallenge();
  $('challengeExit').onclick = exitChallenge;
  $('crashRestart').onclick = () => {
    if (flightState.mode !== 'crashed') return;
    $(challenge.status === 'idle' ? 'restartFlight' : 'challengeRestart').click();
  };
}
export { bindChallenge, exitChallenge, startChallenge, stepChallenge, updateChallenge };
