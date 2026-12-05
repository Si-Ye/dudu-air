import * as T from 'three';
import { landforms, stoneGeo } from './terrain.js';
import { fleet, outcrops } from './harbors.js';
import { landmarkSites } from './landmarks.js';
import { staticCoverContact } from '../club/shared/cover.js';

const ray = new T.Raycaster(), direction = new T.Vector3(), hits = [];
const swap = new T.Matrix4(), tint = new T.Color();

// The map moves each island as a unit when crossing the repeating map seam.
// Keep live object references so aircraft and projectiles see the same scenery.
export function projectileContact(start, end) {
  direction.subVectors(end, start);
  const length = direction.length();
  if (!length) return null;
  ray.set(start, direction.divideScalar(length));
  ray.far = length;
  hits.length = 0;
  const seaDistance = end.y > 0 ? Infinity : start.y <= 0 ? 0 : length * start.y / (start.y - end.y);
  const cover = staticCoverContact(start, end);
  let floorDistance = Math.min(seaDistance, cover ? cover.t * length : Infinity);
  for (const island of landforms) {
    const { rx, rz, heightAt } = island.userData;
    const x = end.x - island.position.x, z = end.z - island.position.z;
    if (Math.abs(x) > rx + length || Math.abs(z) > rz + length) continue;
    const clearance = end.y - heightAt(x, z);
    if (clearance <= 0) {
      const initial = start.y - heightAt(start.x - island.position.x, start.z - island.position.z);
      const fraction = initial > 0 ? initial / (initial - clearance) : 0;
      floorDistance = Math.min(floorDistance, fraction * length);
    }
    for (const item of island.children) {
      if (item === island.children[0]) continue;
      item.updateWorldMatrix(true, true);
      ray.intersectObject(item, true, hits);
    }
  }
  for (const { g, len, solid } of fleet) {
    if (start.distanceToSquared(g.position) > (len + length + 6) ** 2) continue;
    solid.updateWorldMatrix(true, false);
    ray.intersectObject(solid, false, hits);
  }
  for (const { g } of outcrops) {
    if (start.distanceToSquared(g.position) > (40 + length) ** 2) continue;
    g.updateWorldMatrix(true, true);
    ray.intersectObject(g, true, hits);
  }
  for (const site of landmarkSites) {
    if (Math.abs(start.x - site.root.position.x) > 85 || Math.abs(start.z - site.root.position.z) > 85) continue;
    site.solidRoot.updateWorldMatrix(true, true);
    for (const collider of site.solidRoot.children) {
      if (!collider.userData.clubWeaponCover) ray.intersectObject(collider, false, hits);
    }
    for (const item of site.root.children) {
      if (!item.userData.treeSpecies) continue;
      item.updateWorldMatrix(true, false);
      ray.intersectObject(item, false, hits);
    }
  }
  if (hits.length && hits[0].distance <= floorDistance) return hits[0];
  if (floorDistance === Infinity) return null;
  return { point: ray.ray.at(floorDistance, new T.Vector3()), water: floorDistance === seaDistance };
}

export function breakScenery({ object, instanceId }) {
  if (!object) return;
  if (object.userData.breakable) {
    object.removeFromParent();
    return;
  }
  if (instanceId === undefined || (!object.userData.treeSpecies && object.geometry !== stoneGeo)) return;
  const last = object.count - 1;
  if (instanceId !== last) {
    object.getMatrixAt(last, swap);
    object.setMatrixAt(instanceId, swap);
    object.getColorAt(last, tint);
    object.setColorAt(instanceId, tint);
    object.instanceMatrix.needsUpdate = true;
    object.instanceColor.needsUpdate = true;
  }
  object.count = last;
}
