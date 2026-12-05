import * as T from 'three';
import { group } from '../core/geometry.js';
import { TAU, V } from '../core/math.js';
import { landmarkMaterial, surface } from './materials.js';
import { landforms } from './terrain.js';
import { mapDepth, mapWidth, worldDelta } from './regions.js';
import { cabinFloor } from '../club/shared/cover.js';

const boxGeometry = new T.BoxGeometry();
const postGeometry = new T.CylinderGeometry(1, 1, 1, 10);
const conicalGeometry = new T.ConeGeometry(1, 1, 10);
const globeGeometry = new T.IcosahedronGeometry(1, 1);
const boulderGeometry = new T.IcosahedronGeometry(1, 0);
const wedge = new T.Shape().moveTo(-.5, 0).lineTo(.5, 0).lineTo(0, 1).closePath();
const gableGeometry = new T.ExtrudeGeometry(wedge, { depth: 1, bevelEnabled: false })
  .translate(0, 0, -.5)
  .rotateY(Math.PI / 2);
const physicsMaterial = new T.MeshBasicMaterial({ side: T.DoubleSide });
const paintedLandmarkMaterial = landmarkMaterial.clone();
paintedLandmarkMaterial.vertexColors = true;
paintedLandmarkMaterial.onBeforeCompile = landmarkMaterial.onBeforeCompile;
paintedLandmarkMaterial.customProgramCacheKey = landmarkMaterial.customProgramCacheKey;
const up = V(0, 1, 0);

function terrainY(x, z) {
  let y = 0;
  for (const { userData: island } of landforms) {
    const dx = worldDelta(x - island.x, mapWidth);
    const dz = worldDelta(z - island.z, mapDepth);
    if (Math.abs(dx) <= island.rx && Math.abs(dz) <= island.rz) {
      y = Math.max(y, island.heightAt(dx, dz));
    }
  }
  return y;
}

function footing(x, z, width, depth) {
  let y = 0;
  for (const a of [-.5, 0, .5]) {
    for (const b of [-.5, 0, .5]) y = Math.max(y, terrainY(x + a * width, z + b * depth));
  }
  return y;
}

function batchInstances(parent, batches) {
  for (const [shape, parts] of batches) {
    // Reuse index and vertex buffers. The material selector is per instance per batch.
    const geometry = new T.BufferGeometry();
    geometry.setIndex(shape.index);
    for (const [key, attribute] of Object.entries(shape.attributes)) geometry.setAttribute(key, attribute);
    const paint = new Float32Array(parts.length * 3);
    const material = shape.hasAttribute('color') ? paintedLandmarkMaterial : landmarkMaterial;
    const instances = new T.InstancedMesh(geometry, material, parts.length);
    parts.forEach(({ transform, tint, atlas }, i) => {
      instances.setMatrixAt(i, transform);
      instances.setColorAt(i, tint);
      paint.set(atlas, i * 3);
    });
    geometry.setAttribute('surfacePaint', new T.InstancedBufferAttribute(paint, 3));
    instances.computeBoundingSphere();
    parent.add(instances);
  }
}

class LandmarkSite {
  constructor(scene, name, x, z) {
    this.x = x;
    this.z = z;
    this.root = group(scene);
    this.root.name = name;
    this.root.position.set(x, 0, z);
    this.smallDetails = group(this.root);
    this.smallDetails.name = name + '近景';
    this.solidRoot = group(this.root);
    this.solidRoot.visible = false;
    this.main = new Map();
    this.detail = new Map();
    this.floors = [];
  }

  part(geometry, x, y, z, sx, sy, sz, color, options = {}) {
    const { detail, yaw = 0, pitch = 0, roll = 0, rotation, paint = surface.plain, grain = [1, 1] } = options;
    const transform = new T.Matrix4().compose(
      V(x - this.x, y, z - this.z),
      rotation ?? new T.Quaternion().setFromEuler(new T.Euler(pitch, yaw, roll, 'YXZ')),
      V(sx, sy, sz),
    );
    const batches = detail ? this.detail : this.main;
    if (!batches.has(geometry)) batches.set(geometry, []);
    batches.get(geometry).push({ transform, tint: new T.Color(color), atlas: [paint, ...grain] });
  }

  box(x, y, z, width, height, depth, color, options) {
    this.part(boxGeometry, x, y, z, width, height, depth, color, options);
  }

  post(x, y, z, radius, height, color, options) {
    this.part(postGeometry, x, y, z, radius, height, radius, color, options);
  }

  cone(x, y, z, radius, height, color, options) {
    this.part(conicalGeometry, x, y, z, radius, height, radius, color, options);
  }

  round(x, y, z, sx, sy, sz, color, options) {
    this.part(globeGeometry, x, y, z, sx, sy, sz, color, options);
  }

  stone(x, y, z, sx, sy, sz, color, options) {
    this.part(boulderGeometry, x, y, z, sx, sy, sz, color, options);
  }

  beam(start, end, width, color, options = {}, round = false) {
    const a = V(...start);
    const b = V(...end);
    const delta = b.clone().sub(a);
    const length = delta.length();
    const center = a.lerp(b, .5);
    this.part(round ? postGeometry : boxGeometry, center.x, center.y, center.z, width, length, width, color, {
      ...options, rotation: new T.Quaternion().setFromUnitVectors(up, delta.divideScalar(length)),
    });
  }

  solid(geometry, x, y, z, sx, sy, sz, label, pitch = 0) {
    const shape = new T.Mesh(geometry, physicsMaterial);
    shape.position.set(x - this.x, y, z - this.z);
    shape.scale.set(sx, sy, sz);
    shape.rotation.x = pitch;
    shape.userData.hitLabel = label;
    this.solidRoot.add(shape);
    return shape;
  }

  solidBox(x, y, z, width, height, depth, label, pitch = 0) {
    return this.solid(boxGeometry, x, y, z, width, height, depth, label, pitch);
  }

  floor(x, y, z, width, depth, rise = 0) {
    this.floors.push({ x: x - this.x, y, z: z - this.z, width, depth, rise });
  }

  finish() {
    this.root.position.set(0, 0, 0);
    this.solidBounds = new T.Box3().setFromObject(this.solidRoot);
    this.root.position.set(this.x, 0, this.z);
    batchInstances(this.root, this.main);
    batchInstances(this.smallDetails, this.detail);
    this.main.clear();
    this.detail.clear();
  }
}

const timber = { paint: surface.timber };
const trim = 0x534638;

function deck(site, x, y, z, width, depth, { color = 0x9d7855, posts = 3, braces = false } = {}) {
  site.box(x, y - .13, z, width, .26, depth, color, { ...timber, grain: [width / 3.6, depth / 2.7] });
  for (const side of [-1, 1]) {
    const pz = z + side * (depth / 2 - .34);
    let previousPost;
    for (let i = 0; i < posts; i++) {
      const px = x + (i / (posts - 1) - .5) * (width - .65);
      const base = Math.max(-.55, terrainY(px, pz) - .24);
      const top = y - .09;
      if (top > base) site.post(px, (base + top) / 2, pz, .19, top - base, trim, timber);
      if (braces && previousPost && y - Math.max(base, previousPost.base) > 1.7) {
        site.beam([previousPost.x, y - .25, pz], [px, y - 1.48, pz], .15, 0x77604a, timber);
        site.beam([previousPost.x, y - 1.48, pz], [px, y - .25, pz], .15, 0x77604a, timber);
      }
      previousPost = { x: px, base };
    }
  }
  site.floor(x, y, z, width, depth);
  site.solidBox(x, y - .13, z, width, .26, depth, '撞击平台');
}

function porchSteps(site, x, y, z, length) {
  const bottom = Math.max(.14, terrainY(x, z + length) + .02);
  const rise = y - bottom;
  if (rise < .28) return;
  const width = 1.16;
  const steps = Math.max(2, Math.ceil(rise / .39));
  const tread = length / steps;
  for (let i = 0; i < steps; i++) {
    const stepY = y - (i + 1) * rise / steps;
    const stepZ = z + (i + .5) * tread;
    site.box(x, stepY - .07, stepZ, width, .14, tread * 1.01, 0xa88663, timber);
    site.floor(x, stepY, stepZ, width, tread * 1.01);
  }
  for (const side of [-.49, .49]) {
    site.beam([x + side, y - .19, z], [x + side, bottom - .13, z + length], .18, trim, timber);
  }
  site.solidBox(x, y - rise * .5 - .12, z + length * .5, width, .19,
    Math.hypot(length, rise), '撞击台阶', Math.atan2(rise, length));
}

function cabin(site, x, z, options) {
  const {
    width, depth, height, rise = 1.25, wall, roof, roofPaint = surface.tile,
    wallPaint = surface.timber, base = 0, snow = false, windows = 2, stairs = 0,
  } = options;
  const porch = .8;
  const y = cabinFloor(x, z, width, depth, base, footing);
  deck(site, x, y, z + porch * .37, width + .55, depth + porch, { braces: stairs > 0 });
  site.box(x, y + height / 2, z, width, height, depth, wall, { paint: wallPaint, grain: [1.35, .84] });
  site.solidBox(x, y + height / 2, z, width, height, depth, '撞击建筑').userData.clubWeaponCover = true;
  const roofY = y + height;
  site.part(gableGeometry, x, roofY, z, width, rise, depth, wall, { paint: wallPaint });
  const halfDepth = depth / 2;
  const slope = Math.atan2(rise, halfDepth);
  const roofDepth = Math.hypot(halfDepth, rise) + .38;
  for (const side of [-1, 1]) {
    const panelZ = z + side * (halfDepth / 2 + .08);
    site.box(x, roofY + rise / 2, panelZ, width + .58, .19, roofDepth, roof, {
      pitch: side * slope, paint: roofPaint, grain: [width / 3, 1.2],
    });
    site.solidBox(x, roofY + rise / 2, panelZ, width + .58, .19, roofDepth, '撞击屋顶', side * slope).userData.clubWeaponCover = true;
    site.box(x, roofY - .02, z + side * (halfDepth + .12), width + .55, .13, .24, trim, timber);
    if (snow) {
      site.box(x + .08, roofY + rise * .65 + .12, z + side * halfDepth * .38, width + .38, .10,
        roofDepth * .76, 0xd8ebed, { pitch: side * slope, paint: surface.snow });
    }
  }
  site.floor(x, roofY + rise + .13, z, width + .45, depth + .4, rise + .08);
  const front = z + halfDepth;
  const steel = { paint: surface.metal };
  const doorWidth = Math.min(1.22, width * .22);
  const doorHeight = height * .72;
  site.box(x, y + doorHeight / 2, front + .045, doorWidth, doorHeight, .11, trim);
  site.box(x, y + doorHeight * .49, front + .109, doorWidth - .18, doorHeight - .11, .05, 0x457975, steel);
  site.round(x + doorWidth * .3, y + doorHeight * .48, front + .15, .045, .045, .045, 0xf5c687, { detail: true });
  for (const side of windows === 1 ? [1] : [-1, 1]) {
    const wx = x + side * width * .29;
    const wy = y + height * .61;
    const windowWidth = Math.min(.92, width * .24);
    site.box(wx, wy, front + .055, windowWidth, .73, .10, trim);
    site.box(wx, wy, front + .112, windowWidth - .16, .57, .06, snow ? 0xf6bc78 : 0x477876, steel);
    site.box(wx, wy - .015, front + .164, .065, .57, .055, 0xe4c397, { detail: true });
    site.box(wx, wy - .41, front + .16, windowWidth + .07, .10, .21, 0xddb88a, { detail: true });
  }
  for (const side of [-1, 1]) {
    site.box(x + side * (width / 2 - .07), y + height / 2, front + .015, .15, height, .12, trim, timber);
  }
  if (stairs) porchSteps(site, x, y, front + porch * .87, stairs);
  return { y, roofY, front };
}

function crate(site, x, y, z, size, color = 0xb98858) {
  const options = { paint: surface.timber, detail: true };
  site.box(x, y + size / 2, z, size, size, size, color, options);
  for (const side of [-1, 1]) {
    site.box(x + side * size * .37, y + size * .5, z + size * .52, size * .09, size, size * .09, trim, options);
    site.box(x, y + size * .5, z + side * size * .53, size * 1.02, size * .07, size * .05, trim, options);
  }
}

function railing(site, x, y, z, width, color = trim) {
  for (let i = 0; i < 4; i++) {
    site.post(x + (i / 3 - .5) * width, y + .54, z, .105, 1.14, color, timber);
  }
  site.box(x, y + 1.04, z, width + .18, .13, .20, color, timber);
  site.box(x, y + .56, z, width + .10, .10, .12, color, timber);
}

function cutLog(site, x, y, z, r, depth, yaw) {
  site.part(postGeometry, x, y, z, r, depth, r, 0x855b45,
    { paint: surface.timber, detail: true, pitch: Math.PI / 2, yaw });
  const frontX = x + Math.sin(yaw) * depth * .5;
  const frontZ = z + Math.cos(yaw) * depth * .5;
  site.part(postGeometry, frontX, y, frontZ, r * .83, .025, r * .83, 0xe3b878,
    { detail: true, pitch: Math.PI / 2, yaw });
}

export { LandmarkSite, cabin, crate, cutLog, deck, footing, railing, terrainY, timber, trim };
