import { actionForKey, nativeFocusKey, nativeKeyChord } from './input-bindings.js';
import { renderFlight } from '../world/flight-lighting.js';
import * as T from 'three';
import '../styles/photo.css';
import { $, camera, renderer, scene, canvas } from '../core/renderer.js';
import { rig } from '../models/aircraft.js';
import { pilot } from '../models/mascot.js';
import { rescue } from '../models/parachutist.js';
import { airborne, forward } from '../simulation/flight-context.js';
import { flightState, viewState } from '../state/session.js';
import { impact } from '../state/impact.js';
import { uiState } from '../state/ui.js';
import { release } from './input-reset.js';
import { angle, clamp } from '../core/math.js';
import { groundAt } from '../world/collision.js';
import { closeWheel } from './stunt-wheel.js';
import { stageMotion } from './orientation.js';
import { capturePhotoFrame, drawPhotoGrade, releasePhotoFrame, photoGrades } from './photo-grade.js';
import { clubActive } from '../club/client/mode.js';

const photoCamera = camera.clone();
const center = new T.Vector3(), offset = new T.Vector3(), rotation = new T.Quaternion();
const orbit = new T.Spherical();
const pointers = new Map();
const filterButtons = [], angleButtons = [];
const minRadius = 1.5, maxRadius = 110, minPhi = 0.08, maxPhi = Math.PI - minPhi;
const subjectDistances = { flight: 16, crashed: 17, landed: 5.5, parachute: 14 };
const distances = Object.values(subjectDistances);
const minZoom = minRadius / Math.max(...distances), maxZoom = maxRadius / Math.min(...distances);
const anglePresets = {
  front: [0, 1.31, 1.1],
  side: [-Math.PI / 2, 1.24, 1.0],
  rear: [Math.PI, 1.23, 1.16],
  top: [-0.67, 0.49, 1.22],
};
const storagePrefix = 'dudu-photo-angle:';
const unsavedAngles = new Map();
let savedAngles = new Map();
let subjectHeading = 0, subjectDistance = subjectDistances.flight, activeGrade = 0;
let savedPilotVisible = true, saving = false, photoSession = 0;
let cameraChanged = true, gradeChanged = true, drawnWidth = 0, drawnHeight = 0;

const aspect = () => canvas.clientWidth / (canvas.clientHeight || 1) || 1;
const frameScale = () => Math.max(1, 1.04 / aspect());

function orientPhoto() {
  offset.setFromSphericalCoords(orbit.radius * frameScale(), orbit.phi, orbit.theta + subjectHeading);
  photoCamera.position.copy(center).add(offset);
  // Keep a low preset usable if the frozen subject is next to a slope or a pier.
  for (let step = 1; step <= 5; step++) {
    const t = step / 5;
    const floor = groundAt(center.x + t * offset.x, center.z + t * offset.z);
    photoCamera.position.y = Math.max(photoCamera.position.y, center.y + (floor + 0.24 - center.y) / t);
  }
  photoCamera.up.set(0, 1, 0);
  photoCamera.lookAt(center);
}

function setGrade(index) {
  activeGrade = index;
  filterButtons.forEach((button, i) => button.setAttribute('aria-pressed', String(i === index)));
  gradeChanged = true;
}

function selectAngle(preset = '', savedName = '') {
  for (const button of angleButtons) button.setAttribute('aria-pressed', String(button.dataset.angle === preset));
  $('photoAngleList').value = savedName;
  cameraChanged = true;
}

function setAngleEditor(open) {
  $('photoAngleEditor').hidden = !open;
  $('photoAngleLibrary').setAttribute('aria-expanded', String(open));
}

function readAngles() {
  try {
    // Keys are independent so two tabs can save different names without replacing the whole list.
    const storage = localStorage, angles = new Map();
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (!key?.startsWith(storagePrefix)) continue;
      const name = key.slice(storagePrefix.length);
      if (!name || name.length > 24 || name.trim() !== name) continue;
      let shot;
      try { shot = JSON.parse(storage.getItem(key)); } catch { continue; }
      if (!shot || !Number.isFinite(shot.theta) || Math.abs(shot.theta) > Math.PI ||
          !Number.isFinite(shot.phi) || shot.phi < minPhi || shot.phi > maxPhi ||
          !Number.isFinite(shot.zoom) || shot.zoom < minZoom || shot.zoom > maxZoom ||
          !Number.isFinite(shot.fov) || shot.fov < 15 || shot.fov > 90) continue;
      angles.set(name, shot);
    }
    savedAngles = angles;
  } catch {}
  for (const [name, shot] of unsavedAngles) savedAngles.set(name, shot);
}

function updateAngleList() {
  const list = $('photoAngleList');
  const placeholder = new Option(savedAngles.size ? '选择已存角度' : '还没有已存角度', '');
  placeholder.disabled = true;
  list.replaceChildren(placeholder, ...Array.from(savedAngles.keys(), name => new Option(name, name)));
  list.value = '';
  list.disabled = !savedAngles.size;
}

function updateSaveLabel() {
  const name = $('photoAngleName').value.trim();
  $('photoAngleSave').textContent = savedAngles.has(name) ? '更新' : '保存';
  $('photoAngleSave').disabled = !name;
}

function saveAngle(event) {
  event.preventDefault();
  const input = $('photoAngleName');
  const name = input.value.trim();
  if (!name || name.length > 24) return;
  const shot = { theta: orbit.theta, phi: orbit.phi, zoom: orbit.radius / subjectDistance, fov: photoCamera.fov };
  let status = '角度已保存';
  try {
    localStorage.setItem(storagePrefix + name, JSON.stringify(shot));
    unsavedAngles.delete(name);
  } catch {
    unsavedAngles.set(name, shot);
    status = '已保存，本次会话可用';
  }
  readAngles();
  savedAngles.set(name, shot);
  updateAngleList();
  $('photoAngleList').value = name;
  $('photoAngleList').focus({ preventScroll: true });
  input.value = '';
  updateSaveLabel();
  $('photoStatus').textContent = status;
}

function restoreAngle() {
  const name = $('photoAngleList').value;
  const shot = savedAngles.get(name);
  if (!shot) return;
  orbit.set(clamp(shot.zoom * subjectDistance, minRadius, maxRadius), shot.phi, shot.theta);
  photoCamera.fov = shot.fov;
  selectAngle('', name);
  $('photoStatus').textContent = '已恢复角度';
}

function openPhoto() {
  if (clubActive()) return;
  if (uiState.photo) return;
  closeWheel();
  release();
  $('toolsMenu').open = false;
  for (const dialog of [$('guide'), $('navDialog')]) if (dialog.open) dialog.close();
  const flying = airborne(), crashed = flightState.mode === 'crashed';
  const landed = flightState.mode === 'landed', chute = flightState.mode === 'chute';
  center.copy(flying ? rig.position : crashed ? impact.pos : rescue.position);
  center.y += flying ? 0.8 : chute ? 1.6 : landed ? 0.75 : 1;
  if (flying || crashed) offset.copy(forward).applyQuaternion(rig.quaternion);
  else offset.set(0, 0, 1).applyQuaternion(pilot.getWorldQuaternion(rotation));
  subjectHeading = Math.hypot(offset.x, offset.z) > 0.03
    ? Math.atan2(offset.x, offset.z)
    : flying || crashed ? Math.PI / 2 + flightState.heading : rescue.rotation.y;
  subjectDistance = crashed ? subjectDistances.crashed : landed ? subjectDistances.landed :
    flying ? subjectDistances.flight : subjectDistances.parachute;
  photoCamera.copy(camera);
  savedPilotVisible = pilot.visible;
  if (flying && viewState.camMode === 4) {
    pilot.visible = true;
    photoCamera.position.copy(offset.set(-13, 6, 12).applyQuaternion(rig.quaternion)).add(center);
    photoCamera.fov = 40;
  }
  orbit.setFromVector3(offset.subVectors(photoCamera.position, center));
  orbit.set(clamp(orbit.radius / frameScale(), minRadius, maxRadius), clamp(orbit.phi, minPhi, maxPhi), angle(orbit.theta - subjectHeading));
  photoSession++;
  readAngles();
  updateAngleList();
  $('photoAngleName').value = '';
  updateSaveLabel();
  setAngleEditor(false);
  selectAngle();
  setGrade(0);
  uiState.photo = true;
  document.body.classList.add('photoMode');
  $('photoUI').hidden = false;
  $('photoStatus').textContent = '场景已定格';
  $('photoBack').focus({ preventScroll: true });
}

function closePhoto() {
  if (!uiState.photo) return;
  uiState.photo = false;
  for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  pointers.clear();
  releasePhotoFrame();
  pilot.visible = savedPilotVisible;
  document.body.classList.remove('photoMode');
  $('photoUI').hidden = true;
  viewState.first = true;
  release();
  $('photoButton').focus({ preventScroll: true });
}

function renderPhoto(force = false) {
  const ratio = aspect(), { width, height } = canvas;
  const newFrame = cameraChanged || photoCamera.aspect !== ratio || drawnWidth !== width || drawnHeight !== height;
  if (!force && !newFrame && !gradeChanged) return;
  if (renderer.getContext().isContextLost()) {
    if (force) throw new Error('WebGL context lost');
    return;
  }
  if (newFrame) {
    photoCamera.aspect = ratio;
    photoCamera.updateProjectionMatrix();
    orientPhoto();
    renderFlight(photoCamera);
    capturePhotoFrame();
    drawnWidth = width;
    drawnHeight = height;
    cameraChanged = false;
  }
  if (activeGrade || !newFrame) drawPhotoGrade(activeGrade);
  gradeChanged = false;
}

function zoomPhoto(factor) {
  orbit.radius = clamp(orbit.radius * factor, minRadius, maxRadius);
  selectAngle();
}

async function savePhoto() {
  if (!uiState.photo || saving) return;
  const session = photoSession;
  saving = true; $('photoShutter').disabled = true;
  try {
    // Capture only the WebGL drawing buffer. HTML overlays never enter the PNG.
    renderPhoto(true);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('无法导出画面');
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = 'dudu-air-' + new Date().toISOString().replace(/[:.]/g, '-') + '.png';
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (session === photoSession) $('photoStatus').textContent = '照片已导出 · 不含界面';
  } catch {
    if (session === photoSession) $('photoStatus').textContent = '导出失败，请再试一次';
  } finally { saving = false; $('photoShutter').disabled = false; }
}

function bindPhoto() {
  $('photoButton').onclick = openPhoto;
  $('photoBack').onclick = closePhoto;
  $('photoShutter').onclick = savePhoto;
  $('photoCloser').onclick = () => zoomPhoto(.85);
  $('photoWider').onclick = () => zoomPhoto(1/.85);
  for (const button of $('photoAngles').querySelectorAll('button[data-angle]')) {
    const preset = button.dataset.angle;
    angleButtons.push(button);
    button.onclick = () => {
      const [theta, phi, zoom] = anglePresets[preset];
      orbit.set(subjectDistance * zoom, phi, theta);
      photoCamera.fov = 35;
      selectAngle(preset);
    };
  }
  photoGrades.forEach(([id, label, low, high], i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.filter = id;
    button.textContent = label;
    button.style.setProperty('--photo-swatch', `linear-gradient(90deg, ${low}, ${high})`);
    button.onclick = () => setGrade(i);
    filterButtons.push(button);
    $('photoFilters').append(button);
  });
  $('photoAngleLibrary').onclick = () => setAngleEditor($('photoAngleEditor').hidden);
  $('photoAngleEditor').onsubmit = saveAngle;
  $('photoAngleName').oninput = updateSaveLabel;
  $('photoAngleList').onchange = restoreAngle;
  window.addEventListener('keydown', event => {
    if (!uiState.photo || event.defaultPrevented || actionForKey(event.code) !== 'Escape' || nativeKeyChord(event) || nativeFocusKey(event) ||
      (event.code !== 'Escape' && event.target.closest?.('input,select,textarea,[contenteditable]'))) return;
    event.preventDefault();
    if ($('photoAngleEditor').hidden) closePhoto();
    else {
      setAngleEditor(false);
      $('photoAngleLibrary').focus({ preventScroll: true });
    }
  });
  canvas.addEventListener('pointerdown', event => {
    if (!uiState.photo || event.button !== 0 || pointers.size >= 2) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    const pointer = pointers.get(event.pointerId);
    if (!uiState.photo || !pointer) return;
    if (pointers.size === 2) {
      const [first, second] = pointers.values();
      const other = first === pointer ? second : first;
      const previous = Math.hypot(pointer.x - other.x, pointer.y - other.y);
      const current = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (previous > 0 && current > 0) zoomPhoto(previous / current);
    } else {
      const [dx, dy] = stageMotion(event.clientX - pointer.x, event.clientY - pointer.y);
      orbit.theta = angle(orbit.theta - dx * .007);
      orbit.phi = clamp(orbit.phi - dy * .006, minPhi, maxPhi);
      selectAngle();
    }
    pointer.x = event.clientX; pointer.y = event.clientY;
  });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(event, e => pointers.delete(e.pointerId));
  document.addEventListener('dudu-orientation-change', () => {
    for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    pointers.clear();
  });
  canvas.addEventListener('wheel', event => {
    if (!uiState.photo) return;
    event.preventDefault(); zoomPhoto(Math.exp(event.deltaY*.001));
  }, { passive: false });
  canvas.addEventListener('webglcontextrestored', () => { cameraChanged = true; });
}
export { bindPhoto, openPhoto, closePhoto, renderPhoto };
