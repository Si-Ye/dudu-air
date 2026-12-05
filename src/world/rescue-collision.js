import { Box3, Matrix4, Triangle } from 'three';
import { V } from '../core/math.js';

const skin = .002, walkable = .52, feet = .93;
const torso = [
  [0, .2, 0, .87], [0, 1.16, .12, .65],
  [-.25, 1.79, -.09, .28], [.27, 1.79, -.09, .28],
  [.04, .52, -.75, .25], [.08, .67, -1.07, .23], [.12, .79, -1.39, .22],
];
const hangingBody = [[0, -.62, 0, .31], ...torso];
const standingBody = [[0, -.22, 0, .44], ...torso];
const swimmingBody = [[0, -.42, 0, .76], [0, .43, 0, .71]];
const geometryBounds = new WeakMap();
const vertex = V();

function triangleBounds(geometry) {
  let bounds = geometryBounds.get(geometry);
  if (bounds) return bounds;
  const positions = geometry.attributes.position, index = geometry.index;
  const vertices = index?.count ?? positions.count;
  bounds = new Float32Array(vertices * 2);
  const box = new Box3();
  for (let i = 0; i + 2 < vertices; i += 3) {
    box.makeEmpty();
    for (let j = i; j < i + 3; j++) box.expandByPoint(vertex.fromBufferAttribute(positions, index ? index.getX(j) : j));
    box.min.toArray(bounds, i * 2);
    box.max.toArray(bounds, i * 2 + 3);
  }
  geometryBounds.set(geometry, bounds);
  return bounds;
}

// The character is covered by overlapping swept spheres. A sphere can reach a
// triangle by its face, by an edge, or by a vertex even when its centre ray misses.
const closest = V(), normal = V(), edge = V(), offset = V(), along = V(), across = V(), side = V();
function enterSphere(displacement, relative, radius) {
  const a = displacement.lengthSq();
  const b = relative.dot(displacement);
  const discriminant = b * b - a * (relative.lengthSq() - radius * radius);
  return a > 1e-12 && b < 0 && discriminant >= 0 ? (-b - Math.sqrt(discriminant)) / a : Infinity;
}

function sweepSphere(triangle, face, center, delta, radius, hit, shoe) {
  const save = (time, direction, point, depth = 0) => {
    if (!(time >= 0 && time < hit.time) || direction.dot(delta) >= -1e-8) return;
    hit.time = time;
    hit.normal.copy(direction);
    hit.point.copy(point);
    hit.depth = depth;
    hit.shoe = shoe;
  };
  triangle.closestPointToPoint(center, closest);
  normal.subVectors(center, closest);
  const distance = normal.length();
  if (distance < radius) {
    if (distance > 1e-8) normal.divideScalar(distance);
    else normal.copy(face).multiplyScalar(delta.dot(face) <= 0 ? 1 : -1);
    save(0, normal, closest, radius - distance);
    return;
  }

  const approach = delta.dot(face);
  if (Math.abs(approach) > 1e-8) {
    const sign = approach < 0 ? 1 : -1;
    normal.copy(face).multiplyScalar(sign);
    const time = (sign * radius - offset.subVectors(center, triangle.a).dot(face)) / approach;
    if (time >= 0 && time < hit.time) {
      closest.copy(center).addScaledVector(delta, time).addScaledVector(normal, -radius);
      if (triangle.containsPoint(closest)) save(time, normal, closest);
    }
  }
  const vertices = [triangle.a, triangle.b, triangle.c];
  for (let i = 0; i < 3; i++) {
    const a = vertices[i], b = vertices[(i + 1) % 3];
    offset.subVectors(center, a);
    let time = enterSphere(delta, offset, radius);
    if (time >= 0 && time < hit.time) save(time, normal.copy(offset).addScaledVector(delta, time).normalize(), a);
    edge.subVectors(b, a);
    const lengthSq = edge.lengthSq();
    if (lengthSq < 1e-10) continue;
    const t0 = offset.dot(edge) / lengthSq, t1 = delta.dot(edge) / lengthSq;
    along.copy(delta).addScaledVector(edge, -t1);
    across.copy(offset).addScaledVector(edge, -t0);
    time = enterSphere(along, across, radius);
    if (!(time >= 0 && time < hit.time)) continue;
    const fraction = t0 + time * t1;
    if (fraction < 0 || fraction > 1) continue;
    closest.copy(a).addScaledVector(edge, fraction);
    save(time, normal.copy(across).addScaledVector(along, time).normalize(), closest);
  }
}

class RescueCollider {
  constructor(terrainAt, pierAt) {
    this.terrainAt = terrainAt;
    this.pierAt = pierAt;
    this.bounds = new Box3();
    this.triangles = [];
    this.count = 0;
    this.meshBox = new Box3();
    this.localBox = new Box3();
    this.inverse = new Matrix4();
    this.instance = new Matrix4();
    this.world = new Matrix4();
    this.delta = V();
    this.center = V();
    this.hit = { normal: V(), point: V() };
  }

  prepare(position, velocity, dt) {
    this.count = 0;
    this.bounds.min.copy(position);
    this.bounds.max.copy(position);
    this.bounds.expandByPoint(this.center.copy(position).addScaledVector(velocity, dt));
    this.bounds.min.sub(this.center.set(1.8, 2.7, 1.8));
    this.bounds.max.add(this.center.set(1.8, 2.27, 1.8));
  }

  add(mesh) {
    const geometry = mesh.geometry;
    if (!geometry.attributes.position || mesh.count === 0) return;
    mesh.updateWorldMatrix(true, false);
    if (geometry.boundingBox === null) geometry.computeBoundingBox();
    if (!mesh.isInstancedMesh) {
      this.addGeometry(geometry, mesh.matrixWorld);
      return;
    }
    if (mesh.boundingBox === null) mesh.computeBoundingBox();
    if (!this.bounds.intersectsBox(this.meshBox.copy(mesh.boundingBox).applyMatrix4(mesh.matrixWorld))) return;
    // Instance deletion compacts this active prefix. Read the current index and
    // transform every time, so the removed trunk or boulder leaves no collider.
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, this.instance);
      this.world.multiplyMatrices(mesh.matrixWorld, this.instance);
      this.addGeometry(geometry, this.world);
    }
  }

  addGeometry(geometry, transform) {
    if (!this.bounds.intersectsBox(this.meshBox.copy(geometry.boundingBox).applyMatrix4(transform))) return;
    this.localBox.copy(this.bounds).applyMatrix4(this.inverse.copy(transform).invert());
    const { min, max } = this.localBox;
    const bounds = triangleBounds(geometry), positions = geometry.attributes.position, index = geometry.index;
    for (let i = 0; i < bounds.length; i += 6) {
      if (bounds[i] > max.x || bounds[i + 3] < min.x || bounds[i + 1] > max.y ||
        bounds[i + 4] < min.y || bounds[i + 2] > max.z || bounds[i + 5] < min.z) continue;
      const entry = this.triangles[this.count] ??= { triangle: new Triangle(), normal: V(), bounds: new Box3() };
      const world = entry.triangle;
      let j = i / 2;
      for (const point of [world.a, world.b, world.c]) {
        point.fromBufferAttribute(positions, index ? index.getX(j) : j).applyMatrix4(transform);
        j++;
      }
      world.getNormal(entry.normal);
      if (!entry.normal.lengthSq()) continue;
      entry.bounds.setFromPoints([world.a, world.b, world.c]);
      this.count++;
    }
  }

  floorAt(x, z, ceiling) {
    let floor = this.terrainAt(x, z);
    const deck = this.pierAt(x, z);
    if (deck <= ceiling) floor = Math.max(floor, deck);
    for (let i = 0; i < this.count; i++) {
      const { triangle, normal, bounds } = this.triangles[i];
      if (normal.y < walkable || bounds.max.y <= floor || bounds.min.y > ceiling ||
        x < bounds.min.x || x > bounds.max.x || z < bounds.min.z || z > bounds.max.z) continue;
      const a = triangle.a;
      const y = a.y - (normal.x * (x - a.x) + normal.z * (z - a.z)) / normal.y;
      if (y <= ceiling && y > floor && triangle.containsPoint(side.set(x, y, z))) floor = y;
    }
    return floor;
  }

  move(position, rotation, velocity, dt, inAir, swimming) {
    const hit = this.hit;
    const body = inAir ? hangingBody : swimming ? swimmingBody : standingBody;
    const ground = inAir ? this.terrainAt(position.x, position.z) : 0;
    if (inAir && position.y < ground + feet - skin) return ground;
    for (let remaining = dt, pass = 0; pass < 5 && remaining > 1e-6; pass++) {
      this.delta.copy(velocity).multiplyScalar(remaining);
      if (this.delta.lengthSq() < 1e-12) break;
      hit.time = 1;
      for (let part = 0; part < body.length; part++) {
        const [x, y, z, radius] = body[part];
        const center = this.center.set(x, y, z);
        if (part > 0 && !swimming) center.applyQuaternion(rotation);
        center.add(position);
        for (let i = 0; i < this.count; i++) {
          const { triangle, normal, bounds } = this.triangles[i];
          if (!spherePathNear(bounds, center, this.delta, radius, hit.time)) continue;
          sweepSphere(triangle, normal, center, this.delta, radius, hit, part === 0);
        }
      }
      if (inAir && this.delta.y < 0) {
        const seaTime = (feet - position.y) / this.delta.y;
        if (seaTime >= 0 && seaTime <= hit.time) {
          position.addScaledVector(this.delta, seaTime);
          return 0;
        }
      }
      position.addScaledVector(this.delta, hit.time);
      if (hit.time === 1) break;
      if (inAir && hit.shoe && velocity.y < 0 && hit.normal.y >= walkable) {
        const floor = this.floorAt(position.x, position.z, hit.point.y + .24);
        if (Math.abs(floor - hit.point.y) < .33) return floor;
      }
      position.addScaledVector(hit.normal, hit.depth + skin);
      velocity.addScaledVector(hit.normal, -velocity.dot(hit.normal));
      remaining *= 1 - hit.time;
    }
    return null;
  }
}

function spherePathNear({ min, max }, center, delta, radius, time) {
  const x = center.x + delta.x * time, y = center.y + delta.y * time, z = center.z + delta.z * time;
  return Math.min(center.x, x) <= max.x + radius && Math.max(center.x, x) >= min.x - radius &&
    Math.min(center.y, y) <= max.y + radius && Math.max(center.y, y) >= min.y - radius &&
    Math.min(center.z, z) <= max.z + radius && Math.max(center.z, z) >= min.z - radius;
}

export { RescueCollider };
