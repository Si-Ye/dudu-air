import * as T from 'three';
import { geometry, mat } from '../core/geometry.js';
import { TAU } from '../core/math.js';

const material = mat(0xffffff, { vertexColors: true, side: T.DoubleSide, roughness: 1, metalness: 0 });
const lobeSource = new T.IcosahedronGeometry(1, 0).getAttribute('position');
const paint = new T.Color();

function ringSurface(shape, rings, sides, sample) {
  const start = shape.positions.length / 3;
  rings.forEach(([x, y, z, radius], row) => {
    for (let side = 0; side < sides; side++) {
      const angle = side * TAU / sides;
      const [spread, lift, tint] = sample(row, side, angle);
      shape.positions.push(x + radius * spread * Math.cos(angle), y + lift, z + radius * spread * Math.sin(angle));
      shape.colors.push(tint.r, tint.g, tint.b);
      if (row) {
        const lower = start + (row - 1) * sides + side;
        const next = start + (row - 1) * sides + ((side + 1) % sides);
        shape.indices.push(lower, lower + sides, next, next, lower + sides, next + sides);
      }
    }
  });
}

function wood(shape, points, sides, shade, light, scars = false) {
  const dark = new T.Color(shade), bright = new T.Color(light);
  ringSurface(shape, points, sides, (row, side) => {
    const stripe = .4 + .24 * Math.cos(2.2 * side + .26 * row);
    const exposure = scars && row % 2 === 1 ? stripe * .32 : stripe;
    return [1 + .07 * Math.sin(side * 2.8), 0, paint.copy(dark).lerp(bright, exposure)];
  });
}

function lobe(shape, [x, y, z, width, height, depth], shade, light) {
  const dark = new T.Color(shade), bright = new T.Color(light);
  for (let i = 0; i < lobeSource.count; i++) {
    const a = lobeSource.getX(i), b = lobeSource.getY(i), c = lobeSource.getZ(i);
    shape.indices.push(shape.positions.length / 3);
    shape.positions.push(x + a * width, y + b * height, z + c * depth);
    paint.copy(dark).lerp(bright, .46 + b * .31 + a * .09 - c * .09);
    shape.colors.push(paint.r, paint.g, paint.b);
  }
}

function broadleaf(shape, close) {
  const trunk = [
    [0, -.22, 0, .235], [.035, .44, .018, .165], [0, 1.35, .04, .128],
    [.16, 2.26, -.02, .087], [.29, 3.3, -.13, .019],
  ];
  wood(shape, close ? trunk : [trunk[0], trunk[4]], 6, 0x6a4d3b, 0xa48361);
  const limbs = [
    [[0, 1.18, .03, .099], [-.39, 1.78, .07, .076], [-.87, 2.67, .24, .021]],
    [[.08, 1.69, .02, .085], [.49, 2.13, .27, .055], [.81, 2.82, .59, .016]],
    [[.12, 1.95, .01, .079], [.06, 2.43, -.35, .051], [-.33, 3.09, -.72, .017]],
  ];
  if (close) for (const limb of limbs) wood(shape, limb, 5, 0x74543f, 0xa58462);
  const pads = [
    [[-.69, 2.79, .22, .97, .70, .78], 0x477450, 0x7da767],
    [[.26, 3.57, -.15, 1.08, .73, 1.0], 0x548252, 0x93b779],
    [[.79, 2.88, .52, .83, .61, .71], 0x4b754b, 0x83ac6c],
    [[-.33, 3.18, -.68, .80, .59, .72], 0x4c7850, 0x8eac64],
    [[.35, 3.06, .68, .68, .54, .65], 0x5b8650, 0x9bba79],
  ];
  for (const [pad, shade, light] of (close ? pads : pads.slice(0, 3))) lobe(shape, pad, shade, light);
}

function spruce(shape, close) {
  const trunk = [[0, -.25, 0, .21], [0, .73, .012, .133], [.02, 2.0, 0, .089], [.055, 4.23, .035, .014]];
  wood(shape, close ? trunk : [trunk[0], trunk[3]], 6, 0x53453b, 0x8d7666);
  if (close) {
    for (let i = 0; i < 3; i++) {
      const a = i * TAU / 3 + .4;
      const x = Math.cos(a), z = Math.sin(a);
      wood(shape, [[0, .94, 0, .073], [x * .34, 1.19, z * .34, .05], [x * .85, 1.36, z * .85, .014]],
        4, 0x524940, 0x897963);
    }
  }
  const green = new T.Color(0x396254), fresh = new T.Color(0x6d9380), frost = new T.Color(0xcadad5);
  for (let tier = 0; tier < 3; tier++) {
    const y = 1.11 + tier * .95;
    const radius = 1.37 - tier * .27;
    const rings = [
      [0, y + .13, 0, .18 * radius], [0, y, 0, radius],
      [.025, y + .28, .025, .76 * radius], [.04, y + .76, .026, .46 * radius],
      [.064, y + 1.88 - tier * .05, .04, .024],
    ];
    ringSurface(shape, close ? rings : [rings[0], rings[1], rings[4]], close ? 8 : 5, (row, side, a) => {
      if (!close && row === 2) row = 4;
      const drape = row >= 1 && row <= 2 ? (side % 2 ? .13 : -.14) : 0;
      const dusting = row >= 2 ? .48 + .4 * Math.cos(2 * a + tier * 1.5) : .04;
      paint.copy(green).lerp(fresh, Math.min(.9, .17 + row * .18)).lerp(frost, dusting);
      return [1 + .09 * Math.cos(a * 3 + tier), drape, paint];
    });
  }
}

const palmHeight = 4.25;

function frond(shape, [x, y, z], angle, length, width, lift, sag, close, blade, vein) {
  const ts = close ? [0, .13, .24, .31, .46, .51, .66, .73, .86, 1] : [0, .22, .48, .73, 1];
  const start = shape.positions.length / 3;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const leaf = new T.Color(blade), midrib = new T.Color(vein);
  ts.forEach((t, i) => {
    const taper = Math.max(.014, Math.sin(Math.PI * t) ** .86);
    const serration = close && (i === 3 || i === 5 || i === 7) ? .53 : 1;
    const spread = taper * width * serration;
    const distance = t * length;
    const up = lift * Math.sin(Math.PI * t) - sag * t * t;
    for (let vertex = -1; vertex <= 1; vertex++) {
      const edge = vertex * spread;
      shape.positions.push(x + cosine * distance - sine * edge, y + up - Math.abs(edge) * .8,
        z + sine * distance + cosine * edge);
      const tint = vertex === 0 ? midrib : leaf;
      shape.colors.push(tint.r, tint.g, tint.b);
    }
    if (i) {
      const j = start + i * 3;
      shape.indices.push(j - 3, j - 2, j, j, j - 2, j + 1, j - 2, j - 1, j + 1, j + 1, j - 1, j + 2);
    }
  });
}

function palm(shape, close) {
  const crown = [.72, palmHeight, .16];
  const trunk = [[0, -.18, 0, .194]];
  for (let i = 1; i <= (close ? 13 : 3); i++) {
    const t = i / (close ? 13 : 3);
    const y = t * palmHeight;
    trunk.push([crown[0] * t ** 1.7, y, crown[2] * t, .16 - .069 * t + (close && i % 2 === 1 ? .007 : 0)]);
  }
  wood(shape, trunk, close ? 6 : 5, 0x7a6045, 0xc1a579, close);
  const count = close ? 9 : 7;
  for (let i = 0; i < count; i++) {
    const a = i * TAU / count + .13 * Math.sin(i * 3);
    frond(shape, crown, a, 2.06 + .31 * Math.sin(i * 1.7), .28 + .04 * Math.cos(i * 2),
      .65 + .14 * Math.sin(i), .47 + .27 * Math.cos(i * 2.2), close,
      i % 2 ? 0x427746 : 0x609252, i % 2 ? 0x83ab64 : 0x92b969);
  }
  if (close) {
    frond(shape, crown, .79, 1.18, .19, .56, -.55, false, 0x609052, 0x9dbd71);
    frond(shape, crown, 3.6, 1.28, .22, .58, -.39, false, 0x689b56, 0xa7c778);
  }
  for (let i = 0; i < (close ? 3 : 1); i++) {
    const a = i * TAU / 3 + .35;
    lobe(shape, [crown[0] + .16 * Math.cos(a), palmHeight - .19, crown[2] + .16 * Math.sin(a), .13, .18, .13],
      0x7d6038, 0xbe9d5c);
  }
}

function juniper(shape, close) {
  const trunk = [[0, -.23, 0, .225], [.02, .32, .04, .175], [.31, .78, .12, .118],
    [.60, 1.26, .04, .073], [.86, 1.91, -.11, .029]];
  wood(shape, close ? trunk : [trunk[0], trunk[2], trunk[4]], 6, 0x674b38, 0xac8657);
  const forks = [
    [[.16, .55, .1, .109], [-.25, .94, -.04, .075], [-.48, 1.59, -.49, .026]],
    [[.33, .78, .11, .089], [.71, 1.02, .41, .059], [1.05, 1.47, .58, .028]],
    [[.41, .91, .08, .085], [.29, 1.50, -.01, .052], [.11, 1.88, .1, .014]],
  ];
  for (const fork of (close ? forks : [forks[0], forks[1]])) wood(shape, fork, 5, 0x6a4937, 0xb79463);
  const pads = [
    [.92, 1.88, -.19, .77, .47, .58], [-.50, 1.60, -.43, .63, .39, .51],
    [1.08, 1.49, .57, .62, .36, .50], [.29, 2.04, .13, .56, .36, .51],
  ];
  for (const pad of (close ? pads : pads.slice(0, 3))) lobe(shape, pad, 0x576d3e, 0x9caa61);
}

const designs = { broadleaf, palm, spruce, juniper };
const speciesNames = { broadleaf: '海岸阔叶树', palm: '环礁椰树', spruce: '覆雪云杉', juniper: '耐旱杜松' };
const modelCache = new Map();
const batchesByParent = new WeakMap();
const node = new T.Object3D();
const observer = new T.Vector3();
const tints = [0xf1f2e7, 0xe2e8dc, 0xffffff, 0xe3eddc, 0xf2e9da].map(hex => new T.Color(hex));

function model(species) {
  if (!modelCache.has(species)) {
    const variants = [true, false].map(close => {
      const shape = { positions: [], indices: [], colors: [] };
      designs[species](shape, close);
      const tree = geometry(shape.positions, shape.indices);
      tree.setAttribute('color', new T.Float32BufferAttribute(shape.colors, 3));
      tree.computeBoundingBox();
      tree.computeBoundingSphere();
      return tree;
    });
    modelCache.set(species, variants);
  }
  return modelCache.get(species);
}

function treeBatch(parent, species, trees) {
  const [near, far] = model(species);
  const mesh = new T.InstancedMesh(near, material, trees.length);
  mesh.name = speciesNames[species];
  mesh.userData.treeSpecies = species;
  trees.forEach(([x, y, z, scale, yaw, variant], i) => {
    const spread = .88 + .055 * (variant % 5);
    node.position.set(x, y, z);
    node.rotation.set(0, yaw, ((variant % 3) - 1) * .033, 'YXZ');
    node.scale.set(scale * spread, scale, scale * (1.075 - (spread - .88) * .68));
    node.updateMatrix();
    mesh.setMatrixAt(i, node.matrix);
    mesh.setColorAt(i, tints[variant % tints.length]);
  });
  mesh.computeBoundingBox();
  const nearBounds = mesh.boundingBox.clone();
  mesh.geometry = far;
  mesh.computeBoundingBox();
  mesh.boundingBox.union(nearBounds);
  mesh.boundingSphere = mesh.boundingBox.getBoundingSphere(new T.Sphere());
  parent.add(mesh);
  const batches = batchesByParent.get(parent) ?? [];
  batches.push({ mesh, near, far, trees });
  batchesByParent.set(parent, batches);
}

// Split large forests so a low pass near one edge only loads the local detail.
function addTrees(parent, species, trees) {
  if (!trees.length) return;
  if (trees.length <= 56) {
    treeBatch(parent, species, trees);
    return;
  }
  const bounds = new T.Box3();
  for (const [x, y, z] of trees) bounds.expandByPoint(observer.set(x, y, z));
  const axis = bounds.max.x - bounds.min.x >= bounds.max.z - bounds.min.z ? 0 : 2;
  const sorted = trees.slice().sort((a, b) => a[axis] - b[axis]);
  const middle = sorted.length >> 1;
  treeBatch(parent, species, sorted.slice(0, middle));
  treeBatch(parent, species, sorted.slice(middle));
}

function placeTrees(parent, anchor) {
  const batches = batchesByParent.get(parent);
  if (!batches) return;
  observer.subVectors(anchor, parent.position);
  for (const { mesh, near, far, trees } of batches) {
    const distance = mesh.boundingBox.distanceToPoint(observer);
    mesh.visible = distance < (mesh.visible ? 445 : 420);
    if (!mesh.visible) continue;
    const limit = mesh.geometry === near ? 35 : 27;
    const detailed = distance < limit && trees.some(([x, y, z]) =>
      (x - observer.x) ** 2 + (y + 2 - observer.y) ** 2 + (z - observer.z) ** 2 < limit ** 2);
    mesh.geometry = detailed ? near : far;
  }
}

export { addTrees, palmHeight, placeTrees };
