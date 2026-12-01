import { landforms } from './terrain.js';
import * as T from 'three';
import { V, clamp } from '../core/math.js';
import { fleet, outcrops, piers } from './harbors.js';
import { rig } from '../models/aircraft.js';
import { landmarkFloorAt, nearbyLandmarks } from './landmarks.js';

const terrainRoots = landforms,
  ledgeRay = new T.Raycaster(),
  ledgeTop = V(),
  ledgeDown = V(0, -1, 0);

function groundAt(x, z) {
  let y = 0;
  for (const g of terrainRoots) {
    const d = g.userData,
      dx = x - g.position.x,
      dz = z - g.position.z;
    if (Math.abs(dx) <= d.rx && Math.abs(dz) <= d.rz) y = Math.max(y, d.heightAt(dx, dz));
  }
  for (const p of piers) {
    const xx = (x - p.isle.position.x) / p.s,
      zz = (z - p.isle.position.z - p.start) / p.s;
    if (
      (Math.abs(xx) <= 1.09 && zz >= 0 && zz <= 13.1) ||
      (Math.abs(xx) <= 3.69 && Math.abs(zz - 13.2) <= 1.12)
    )
      y = Math.max(y, 0.83 * p.s);
  }
  for (const l of outcrops) {
    if (Math.abs(x - l.g.position.x) > 31 || Math.abs(z - l.g.position.z) > 17) continue;
    l.g.updateWorldMatrix(true, true);
    ledgeRay.set(ledgeTop.set(x, 240, z), ledgeDown);
    const hit = ledgeRay.intersectObject(l.g, true)[0];
    if (hit) y = Math.max(y, hit.point.y);
  }
  return Math.max(y, landmarkFloorAt(x, z));
}

// Collision probes are swept along the flight path, including roll and pitch.
const hull = [
  V(4.12, 0.09, 0),
  V(-3.88, 0.03, 0),
  V(0, -0.65, 0),
  V(-2.18, 0.04, 4.74),
  V(-2.18, 0.04, -4.74),
  V(-3.68, 1.99, 0),
];

const hitRay = new T.Raycaster(),
  beforeP = V(),
  beforeQ = new T.Quaternion(),
  hitA = V(),
  hitB = V(),
  sweep = V();

function contact(p, q) {
  if (Math.min(p.y, rig.position.y) > 210) return null;
  const nearby = terrainRoots.filter(
    (g) =>
      Math.abs(g.position.x - rig.position.x) < g.userData.rx + 7 &&
      Math.abs(g.position.z - rig.position.z) < g.userData.rz + 7,
  );
  for (const boat of fleet)
    if (
      Math.abs(boat.g.position.x - rig.position.x) < boat.len + 7 &&
      Math.abs(boat.g.position.z - rig.position.z) < boat.len + 7
    )
      nearby.push(boat.solid);
  for (const l of outcrops)
    if (
      Math.abs(l.g.position.x - rig.position.x) < 38 &&
      Math.abs(l.g.position.z - rig.position.z) < 23
    )
      nearby.push(l.g);
  nearbyLandmarks(rig.position, nearby);
  nearby.forEach((g) => g.updateWorldMatrix(true, true));
  let best = null;
  const save = (t, point, water, normal, label) => {
    if (!best || t < best.t)
      best = {
        t,
        point: point.clone(),
        water,
        normal,
        label,
      };
  };
  for (const probe of hull) {
    hitA.copy(probe).applyQuaternion(q).add(p);
    hitB.copy(probe).applyQuaternion(rig.quaternion).add(rig.position);
    sweep.subVectors(hitB, hitA);
    const d = sweep.length();
    if (hitB.y <= 0) {
      const u = hitA.y > 0 ? clamp(hitA.y / (hitA.y - hitB.y), 0, 1) : 0;
      const pos = hitA.clone().lerp(hitB, u);
      pos.y = 0;
      save(u, pos, true);
    }
    if (d > 0.00001 && nearby.length) {
      hitRay.set(hitA, sweep.multiplyScalar(1 / d));
      hitRay.far = d + 0.015;
      const hit = hitRay.intersectObjects(nearby, true)[0];
      if (hit)
        save(
          clamp(hit.distance / d, 0, 1),
          hit.point,
          false,
          hit.face.normal.clone().transformDirection(hit.object.matrixWorld),
          hit.object.userData.hitLabel ?? (fleet.some((b) => b.solid === hit.object)
            ? '撞船失事'
            : piers.some((p) => p.d === hit.object.parent)
              ? '撞击码头'
              : undefined),
        );
    }
  }
  return best;
}

export { beforeP, beforeQ, contact, groundAt };
