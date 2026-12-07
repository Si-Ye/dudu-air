import { landforms } from './terrain.js';
import * as T from 'three';
import { V, clamp } from '../core/math.js';
import { fleet, outcrops, piers } from './harbors.js';
import { rig } from '../models/aircraft.js';
import { landmarkFloorAt, landmarkSites, nearbyLandmarks } from './landmarks.js';
import { mapDepth, mapWidth, worldDelta } from './regions.js';
import { RescueCollider } from './rescue-collision.js';
import { AIRPORT, airportPavementAt } from '../club/shared/airport.js';

const terrainRoots = landforms,
  ledgeRay = new T.Raycaster(),
  ledgeTop = V(),
  ledgeDown = V(0, -1, 0);

function terrainAt(x, z, tiled = false) {
  let y = 0;
  for (const g of terrainRoots) {
    const d = g.userData,
      dx = tiled ? worldDelta(x - d.x, mapWidth) : x - g.position.x,
      dz = tiled ? worldDelta(z - d.z, mapDepth) : z - g.position.z;
    if (Math.abs(dx) <= d.rx && Math.abs(dz) <= d.rz) {
      y = Math.max(y, d.heightAt(dx, dz));
      if (d.updateAirport && Math.abs(dx) <= AIRPORT.halfLength && Math.abs(dz) <= 55) {
        y = Math.max(y, airportPavementAt(dx, dz));
      }
    }
  }
  return y;
}

function pierFloorAt(x, z) {
  let y = 0;
  for (const p of piers) {
    const xx = (x - p.isle.position.x) / p.s,
      zz = (z - p.isle.position.z - p.start) / p.s;
    if (
      (Math.abs(xx) <= 1.09 && zz >= 0 && zz <= 13.1) ||
      (Math.abs(xx) <= 3.69 && Math.abs(zz - 13.2) <= 1.12)
    )
      y = Math.max(y, 0.83 * p.s);
  }
  return y;
}

function groundAt(x, z) {
  let y = Math.max(terrainAt(x, z), pierFloorAt(x, z));
  for (const l of outcrops) {
    if (Math.abs(x - l.g.position.x) > 31 || Math.abs(z - l.g.position.z) > 17) continue;
    l.g.updateWorldMatrix(true, true);
    ledgeRay.set(ledgeTop.set(x, 240, z), ledgeDown);
    const hit = ledgeRay.intersectObject(l.g, true)[0];
    if (hit) y = Math.max(y, hit.point.y);
  }
  return Math.max(y, landmarkFloorAt(x, z));
}

const rescueCollider = new RescueCollider(terrainAt, pierFloorAt);

function prepareRescueCollision(position, velocity, dt, airborne) {
  rescueCollider.prepare(position, velocity, dt);
  const { min, max } = rescueCollider.bounds;
  if (min.y > 210) return;
  const close = (root, width, depth) =>
    root.position.x >= min.x - width && root.position.x <= max.x + width &&
    root.position.z >= min.z - depth && root.position.z <= max.z + depth;
  const add = object => {
    if (object.isMesh && object.frustumCulled) rescueCollider.add(object);
  };
  for (const island of terrainRoots) {
    const { rx, rz } = island.userData;
    if (!close(island, rx, rz)) continue;
    if (airborne) add(island.children[0]);
    for (let i = 1; i < island.children.length; i++) island.children[i].traverseVisible(add);
  }
  for (const site of landmarkSites) {
    if (close(site.root, 100, 100)) site.root.traverseVisible(add);
  }
  for (const { g } of outcrops) {
    if (close(g, 35, 20)) g.traverseVisible(add);
  }
  for (const { g, len, solid } of fleet) {
    if (close(g, len + 2, len + 2)) rescueCollider.add(solid);
  }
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

// Equally spaced elliptical sections approximate the fuselage volume.
const fuselage = [
  [-3.6, .07, .43, .48], [-2.4, .04, .53, .62], [-1.2, .02, .65, .72],
  [0, .02, .69, .76], [1.2, .05, .65, .73], [2.4, .07, .51, .6], [3.6, .09, .26, .33],
];
const fuselageArea = fuselage.reduce((sum, [, , height, width]) => sum + height * width, 0),
  fuselageRotation = new T.Matrix4(),
  waterRotation = new T.Quaternion(),
  waterPoint = V();

function fuselageSubmerged(y, q) {
  if (y > 4.2) return false;
  const m = fuselageRotation.makeRotationFromQuaternion(q).elements;
  let wet = 0;
  for (const [x, center, height, width] of fuselage) {
    const centerY = y + x * m[1] + center * m[5],
      verticalRadius = Math.hypot(height * m[5], width * m[9]);
    if (centerY < -verticalRadius) wet += height * width;
    else if (centerY < verticalRadius && verticalRadius > 0) {
      const depth = -centerY / verticalRadius;
      const fraction = .5 + (Math.asin(depth) + depth * Math.sqrt(1 - depth * depth)) / Math.PI;
      wet += height * width * fraction;
    }
  }
  return wet >= .65 * fuselageArea;
}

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
  if (fuselageSubmerged(p.y, q)) {
    waterPoint.set(p.x, 0, p.z);
    save(0, waterPoint, true);
  } else if (fuselageSubmerged(rig.position.y, rig.quaternion)) {
    let start = 0, end = 1;
    for (let i = 0; i < 8; i++) {
      const t = (start + end) / 2;
      waterRotation.copy(q).slerp(rig.quaternion, t);
      if (fuselageSubmerged(T.MathUtils.lerp(p.y, rig.position.y, t), waterRotation)) end = t;
      else start = t;
    }
    waterPoint.copy(p).lerp(rig.position, end).setY(0);
    save(end, waterPoint, true);
  }
  for (const probe of hull) {
    hitA.copy(probe).applyQuaternion(q).add(p);
    hitB.copy(probe).applyQuaternion(rig.quaternion).add(rig.position);
    sweep.subVectors(hitB, hitA);
    const d = sweep.length();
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

export { beforeP, beforeQ, contact, groundAt, prepareRescueCollision, rescueCollider, terrainAt };
