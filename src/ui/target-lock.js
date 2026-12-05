import * as T from 'three';
import { camera } from '../core/renderer.js';
import { landforms, stoneGeo } from '../world/terrain.js';
import { fleet, outcrops } from '../world/harbors.js';
import { landmarkSites } from '../world/landmarks.js';
import { staticCoverContact } from '../club/shared/cover.js';
import { SOLO_WEAPONS } from '../club/shared/weapons.js';
import './target-lock.css';
import {playSound} from '../club/audio/manager.js';

const marker = document.createElement('div');
marker.id = 'aimMarker';
marker.hidden = true;
marker.setAttribute('aria-hidden', 'true');
marker.innerHTML = '<i></i><span></span>';
document.querySelector('.stage').append(marker);

const picker = new T.Raycaster(), center = new T.Vector2(), hits = [];
const matrix = new T.Matrix4(), local = new T.Vector3(), projected = new T.Vector3();
const pickRoots = [
  ...landforms.map(root => ({root, radius: root.children[0].geometry.boundingSphere.radius * 2 + 24})),
  ...fleet.map(boat => ({root:boat.solid, radius:boat.len + 8})),
  ...outcrops.map(item => ({root:item.g, radius:44})),
  ...landmarkSites.map(site => ({root:site.root, radius:85})),
];
const bounds = new T.Sphere();
picker.far = 155;
let candidate = null, dwell = 0, untilPick = 0, nextLockTone = 0;
const dwellTime = SOLO_WEAPONS.lockTime / 1000;

function pickScenery() {
  hits.length = 0;
  camera.updateMatrixWorld();
  picker.setFromCamera(center, camera);
  for (const {root, radius} of pickRoots) {
    if (!root.visible) continue;
    root.getWorldPosition(bounds.center);
    bounds.radius = radius;
    if (camera.position.distanceToSquared(bounds.center) > (picker.far + radius) ** 2 ||
        !picker.ray.intersectsSphere(bounds)) continue;
    root.updateWorldMatrix(true, true);
    root.traverseVisible(obj => {
      if (obj.isMesh) obj.raycast(picker, hits);
    });
  }
  let closest;
  for (const hit of hits) if (!closest || hit.distance < closest.distance) closest = hit;
  if (!closest) return null;
  const {object, instanceId, point} = closest;
  if (!(object.userData.breakable || object.userData.treeSpecies || object.geometry === stoneGeo)) return null;
  const cover = staticCoverContact(camera.position, point);
  if (cover && cover.t < .999) return null;
  local.copy(point);
  object.worldToLocal(local);
  if (instanceId !== undefined) object.getMatrixAt(instanceId, matrix);
  return { object, instanceId, matrix: instanceId === undefined ? null : matrix.clone(), local: local.clone() };
}

// Removing an instance moves the last member of its batch into the empty slot.
// Follow the selected scenery item across that swap or release it if it disappeared.
export function targetPoint(target, out) {
  if (!target?.object.parent) return false;
  const { object } = target;
  if (target.matrix) {
    if (target.instanceId < object.count) object.getMatrixAt(target.instanceId, matrix);
    if (target.instanceId >= object.count || !matrix.equals(target.matrix)) {
      let index = 0;
      while (index < object.count) {
        object.getMatrixAt(index, matrix);
        if (matrix.equals(target.matrix)) break;
        index++;
      }
      if (index === object.count) return false;
      target.instanceId = index;
    }
  }
  object.localToWorld(out.copy(target.local));
  return true;
}

export function lockedScenery() {
  return dwell >= dwellTime && targetPoint(candidate, projected) ? candidate : null;
}

export function clearTargetLock() {
  candidate = null;
  dwell = untilPick = 0;
  marker.hidden = true;
  marker.dataset.phase = 'idle';
}

export function updateTargetLock(dt, enabled) {
  if (!enabled) { if (!marker.hidden) clearTargetLock(); return; }
  marker.hidden = false;
  untilPick -= dt;
  if (untilPick <= 0) {
    untilPick = .10;
    const current = pickScenery();
    if (!current || !candidate || current.object !== candidate.object ||
        (current.matrix && !current.matrix.equals(candidate.matrix))) dwell = 0;
    candidate = current;
  }
  if (!candidate || !targetPoint(candidate, projected)) {
    candidate = null;
    dwell = 0;
    marker.dataset.phase = 'idle';
    return;
  }
  const oldDwell=dwell;
  dwell = Math.min(dwellTime, dwell + dt);
  if (oldDwell < dwellTime && dwell === dwellTime && performance.now() >= nextLockTone) {
    playSound('locked');
    nextLockTone = performance.now() + 4000;
  }
  marker.dataset.phase = dwell >= dwellTime ? 'locked' : 'acquiring';
  projected.project(camera);
  marker.style.setProperty('--aim-x', (50 + 50 * projected.x) + '%');
  marker.style.setProperty('--aim-y', (50 - 50 * projected.y) + '%');
  marker.style.setProperty('--aim-size', (32 - 10 * dwell / dwellTime) + 'px');
}
