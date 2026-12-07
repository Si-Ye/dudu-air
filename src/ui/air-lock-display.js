import { Vector3 } from 'three';
import { $, camera } from '../core/renderer.js';
import { playSound } from './feedback.js';
import './air-lock-display.css';

export const lockPhaseLabel = Object.freeze({ idle: '', candidate: '候选', acquiring: '捕获', locked: '锁定完成', lost: '暂失' });

const display = $('airLockDisplay');
const marker = $('airLockMarker'), headingMark = $('airLockHeading'), stateLabel = $('airLockState');
const point = new Vector3(), heading = new Vector3(), cameraForward = new Vector3();

export function placeAirLabel(element, worldPoint, lift = 0) {
  point.copy(worldPoint);
  point.y += lift;
  const inFront = point.sub(camera.position).dot(cameraForward) > 0;
  point.add(camera.position).project(camera);
  const visible = inFront && Math.abs(point.x) < .96 && Math.abs(point.y) < .94 && point.z < 1;
  element.hidden = !visible;
  if (!visible) return;
  element.style.left = `${50 + point.x * 50}%`;
  element.style.top = `${50 - point.y * 50}%`;
}

export function hideAirLock() { display.hidden = true; }

export function drawAirLock(lock, rig, targets, enabled) {
  if (!enabled) { hideAirLock(); return; }
  display.hidden = false;
  camera.getWorldDirection(cameraForward);
  heading.set(1, 0, 0).applyQuaternion(rig.quaternion).multiplyScalar(110).add(rig.position);
  placeAirLabel(headingMark, heading);
  const target = lock?.id && targets.find(item => item.id === lock.id && item.alive &&
    (lock.lifeId == null || item.lifeId === lock.lifeId));
  if (!target) {
    marker.hidden = true;
    marker.dataset.phase = 'idle';
    delete marker.dataset.target;
    return;
  }
  placeAirLabel(marker, target.position);
  marker.dataset.phase = lock.phase;
  marker.dataset.target = target.id;
  marker.style.setProperty('--lock-progress', lock.progress);
  const label = lockPhaseLabel[lock.phase];
  const readout = lock.phase === 'acquiring' ? `${label} ${Math.floor(lock.progress * 100)}%` : label;
  if (stateLabel.textContent !== readout) stateLabel.textContent = readout;
}

export function snapshotAirLock(pilot) {
  if (pilot?.airLock) return pilot.airLock;
  if (pilot?.lockTargetId) return {
    id: pilot.lockTargetId, progress: pilot.lockProgress,
    phase: pilot.lockProgress >= 1 ? 'locked' : 'acquiring',
  };
  return null;
}

// Only state changes sound. Resuming brief grace with a completed lock is silent.
export function playAirLockCue(previous, next, sound = playSound) {
  const sameLife = previous?.id === next?.id && previous?.lifeId === next?.lifeId;
  if (sameLife && previous?.phase === next?.phase) return;
  const restored = sameLife && previous?.phase === 'lost';
  if (next?.phase === 'acquiring' && !restored) sound('lock', null, { volume: .54 });
  else if (next?.phase === 'locked' && !restored) sound('locked');
  else if (next?.phase === 'lost' || ['cover', 'terrain', 'life'].includes(next?.reason)) {
    sound('click', null, { volume: .43 });
  }
}
