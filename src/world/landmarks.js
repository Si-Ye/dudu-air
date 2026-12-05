import * as T from 'three';
import { scene } from '../core/renderer.js';
import { TAU } from '../core/math.js';
import { cabin, crate, cutLog, deck, footing, LandmarkSite, railing, terrainY, timber, trim } from './landmark-kit.js';
import { surface } from './materials.js';
import { mapDepth, mapWidth, worldDelta } from './regions.js';
import { addTrees, palmHeight, placeTrees } from './trees.js';
import { getGraphicsSettings } from '../ui/quality.js';
import { observatory } from './observatory-harbor.js';
import { ARCH, ATOLL_CABINS, FJORD_CABINS, LIGHTHOUSE, WAREHOUSE, lighthouseShape } from '../club/shared/cover.js';

const metal = { paint: surface.metal };
const coral = { paint: surface.coral };
const slate = { paint: surface.slate };
const snow = { paint: surface.snow };
const sandstone = { paint: surface.sandstone };
const small = { detail: true };
const taperedTower = new T.CylinderGeometry(.93, 1, 1, 16);

function siteTrees(site, species, trees) {
  const points = trees.map(([x, z, scale, yaw = x], i) =>
    [x - site.x, terrainY(x, z), z - site.z, scale, yaw, i]);
  addTrees(site.root, species, points.filter(([, y]) => y > .12));
}

function buoy(site, x, z, tint) {
  site.round(x, .24, z, .44, .32, .44, tint, metal);
  site.post(x, .63, z, .07, .63, 0xe8d9af, metal);
  site.round(x, .94, z, .11, .13, .11, tint, metal);
}

function lighthouse(site) {
  const { x, z, lowerRise, bands, colliderTopRadius, colliderBaseRadius, sides } = LIGHTHOUSE;
  const { base: y, solidHeight } = lighthouseShape(footing);
  site.post(x, y - 1.1, z, 2.22, 3.15, 0x9b9e84, coral);
  const cream = 0xe9dec0;
  const brick = 0xbb583f;
  let height = y + lowerRise;
  for (const [i, [rise, radius]] of bands.entries()) {
    const color = i % 2 ? brick : cream;
    site.part(taperedTower, x, height + rise / 2, z, radius, rise, radius, color, coral);
    height += rise;
  }
  site.post(x, height + .05, z, 1.82, .35, 0x34565a, metal);
  site.post(x, height + .73, z, 1.08, 1.35, 0xf2c978, metal);
  site.post(x, height + 1.42, z, 1.27, .22, 0x3e6367, metal);
  site.cone(x, height + 1.84, z, 1.53, .9, brick, metal);
  site.round(x, height + 2.36, z, .11, .16, .11, 0xe7b45f, metal);
  for (let i = 0; i < 12; i++) {
    const a = i * TAU / 12;
    const b = a + TAU / 12;
    const px = x + 1.64 * Math.cos(a);
    const pz = z + 1.64 * Math.sin(a);
    site.post(px, height + .47, pz, .045, .7, 0x34565a, metal);
    site.beam([px, height + .77, pz],
      [x + 1.64 * Math.cos(b), height + .77, z + 1.64 * Math.sin(b)], .065, 0x34565a, metal);
    if (i % 2 === 0) {
      site.post(x + 1.09 * Math.cos(a), height + .75, z + 1.09 * Math.sin(a),
        .065, 1.35, 0x34565a, metal);
    }
  }
  for (const step of [2.2, 5.6]) {
    site.box(x, y + step, z + 1.61, .36, .64, .12, 0x35535b, metal);
  }
  site.box(x, y + 1.12, z + 1.82, .76, 1.46, .17, 0x35535b, metal);
  site.solid(new T.CylinderGeometry(colliderTopRadius, colliderBaseRadius, solidHeight, sides),
    x, y + solidHeight / 2, z, 1, 1, 1, '撞击灯塔').userData.clubWeaponCover = true;
}

const harbor = new LandmarkSite(scene, '海风港湾·灯塔与仓栈', -37, -51);
lighthouse(harbor);
deck(harbor, -27.2, 1.76, -46, 19, 8.4, { posts: 6 });
const warehouse = cabin(harbor, WAREHOUSE.x, WAREHOUSE.z, {
  ...WAREHOUSE, wall: 0xc8ae7f, roof: 0xa65342,
});
harbor.box(-31.1, warehouse.y + 1.25, warehouse.front + .2, 2.1, 2.44, .24, 0x496e6b, metal);
harbor.box(-31.1, warehouse.y + 1.25, warehouse.front + .34, .075, 2.3, .055, 0x325150, metal);
harbor.box(-31.1, warehouse.y + 2.85, warehouse.front + .14, 3.38, .27, .18, 0xb26c4d, timber);
railing(harbor, -33.1, 1.76, -42.05, 5.65);
for (const [x, z, size] of [[-27.9, -43.55, .90], [-26.85, -43.68, .78], [-28.45, -44.52, .86]]) {
  crate(harbor, x, 1.76, z, size);
}
crate(harbor, -27.9, 2.66, -43.55, .61, 0x9e8159);
for (const x of [-33, -25.1, -21.7, -18]) {
  harbor.post(x, 2.08, -41.95, .14, .64, 0x536867, metal);
  harbor.post(x, 2.36, -41.95, .23, .11, 0x536867, metal);
}
for (const x of [-35.85, -34.35]) {
  harbor.box(x, 1.99, -42.73, .13, .48, .39, trim, { ...timber, ...small });
  harbor.box(x, 2.26, -42.91, .11, .92, .12, trim, { ...timber, ...small });
}
harbor.box(-35.1, 2.23, -42.73, 1.89, .12, .50, 0xb3885d, { ...timber, ...small });
harbor.box(-35.1, 2.59, -42.91, 1.89, .28, .10, 0xb3885d, { ...timber, ...small });
buoy(harbor, -23.8, -40.55, 0xc25b42);
buoy(harbor, -17.4, -49.3, 0xd28f52);

const craneX = -21.2, craneY = 1.76, craneZ = -47;
const cranePaint = 0xc99745, craneShadow = 0x61694b;
harbor.box(craneX, craneY + .13, craneZ, 2.3, .26, 2.16, craneShadow, metal);
for (const side of [-1, 1]) {
  const z = craneZ + side * .5;
  for (const x of [craneX - .56, craneX + .56]) harbor.box(x, craneY + 3.3, z, .25, 6.6, .25, cranePaint, metal);
  for (let i = 0; i < 4; i++) {
    const lowX = craneX + (i % 2 ? .57 : -.57);
    harbor.beam([lowX, craneY + i * 1.55 + .25, z],
      [2 * craneX - lowX, craneY + (i + 1) * 1.55 + .25, z], .15, craneShadow, metal);
  }
  harbor.beam([craneX - 2.57, craneY + 6.25, z], [craneX + 6.14, craneY + 6.25, z], .25, cranePaint, metal);
  harbor.beam([craneX - 2.57, craneY + 6.25, z], [craneX + .15, craneY + 8.19, z], .19, cranePaint, metal);
  harbor.beam([craneX + .15, craneY + 8.19, z], [craneX + 6.14, craneY + 6.25, z], .19, cranePaint, metal);
  for (let i = 1; i <= 3; i++) {
    const x = craneX + 1.55 * i;
    harbor.beam([x, craneY + 6.2, z], [x + 1.12, craneY + 8.19 - (.8 + i * .36), z], .14, craneShadow, metal);
  }
}
harbor.box(craneX - 2.05, craneY + 5.93, craneZ, 1.45, .83, 1.07, craneShadow, metal);
harbor.beam([craneX + 5.6, craneY + 6.28, craneZ], [craneX + 5.6, craneY + 2.1, craneZ], .039, 0x444747);
harbor.box(craneX + 5.6, craneY + 2.07, craneZ, .42, .25, .45, craneShadow, metal);
harbor.solidBox(craneX, craneY + 3.25, craneZ, 1.37, 6.5, 1.22, '撞击吊机');
harbor.solidBox(craneX + 1.75, craneY + 6.35, craneZ, 9, .48, 1.2, '撞击吊臂');

const atoll = new LandmarkSite(scene, '椰影环礁·渔村与椰林', 285, -12);
const atollStyles = [
  [0xd1b284, 0xb49358, 2, 2.9], [0xb89570, 0xa98b54, 2, 4.6], [0x9db899, 0xc79d5d, 1, 2.65],
];
for (const [i, spec] of ATOLL_CABINS.entries()) {
  const { x, z, width } = spec;
  const [wall, roof, windows, stairs] = atollStyles[i];
  const hut = cabin(atoll, x, z, {
    ...spec, wall, roof, windows, stairs, roofPaint: surface.timber,
  });
  atoll.box(x + width * .32, hut.y + .15, hut.front + .48, .58, .19, .53, 0xb08d65, timber);
}
deck(atoll, 287.7, 1.02, -3.64, 13.6, 2.13, { posts: 5, color: 0xb49569 });
deck(atoll, 282, 1.09, -1.2, 2.2, 5.1, { color: 0xb49569 });
railing(atoll, 291.85, 1.02, -2.62, 4.4, 0x8d7352);
const netX = 286.25, netZ = -3.45, netY = 1.02;
for (const dx of [-1.42, 1.42]) atoll.post(netX + dx, netY + 1, netZ, .08, 2, 0x876548, timber);
atoll.beam([netX - 1.48, netY + 1.93, netZ], [netX + 1.48, netY + 1.93, netZ], .07, 0x876548, timber);
for (let i = 0; i < 8; i++) {
  const xx = netX + (i / 7 - .5) * 2.65;
  const sag = Math.sin(Math.PI * i / 7) * .42;
  atoll.beam([xx, netY + 1.88, netZ], [xx + .14, netY + .77 - sag, netZ], .023, 0xc8ae88, small, true);
  if (i > 0) {
    const priorSag = Math.sin(Math.PI * (i - 1) / 7) * .42;
    for (const v of [.25, .49, .76]) {
      atoll.beam([xx - 2.65 / 7 + .14 * v, netY + 1.88 - (1.11 + priorSag) * v, netZ],
        [xx + .14 * v, netY + 1.88 - (1.11 + sag) * v, netZ], .023, 0xc8ae88, small, true);
    }
  }
}
crate(atoll, 284.08, 1.02, -4.02, .67, 0xb18d59);
crate(atoll, 284.81, 1.02, -4.01, .62, 0x94906b);

const canoeHull = new T.LatheGeometry(
  [[0, -.42], [.42, -.39], [.81, -.21], [1, .18], [.96, .29], [.86, .22], [.70, -.11], [0, -.16]]
    .map(([x, y]) => new T.Vector2(x, y)), 18,
);
for (const [x, z, yaw, tint] of [[287.4, -.31, -.18, 0xb9744e], [295.65, -.9, .40, 0x4c8580]]) {
  atoll.part(canoeHull, x, .45, z, 2.34, .87, .64, tint, { ...timber, yaw });
  atoll.solid(canoeHull, x, .45, z, 2.34, .87, .64, '撞击独木舟');
  atoll.solidRoot.children.at(-1).rotation.y = yaw;
  for (const step of [-.97, .08, .97]) {
    atoll.box(x + step * Math.cos(yaw), .58, z - step * Math.sin(yaw), .22, .07, .96,
      0xa87f57, { ...timber, yaw });
  }
}
buoy(atoll, 298.5, .56, 0xcc7157);

siteTrees(atoll, 'palm', [
  [273, -9.4, 5.6, 2.4], [301.6, -10.8, 6.1, .1], [292.1, -8.7, 4.3, 1.7],
  [282.8, -23.4, 4.8, 2.1], [289.7, -7.6, 5.4, .44],
].map(([x, z, height, yaw]) => [x, z, height / palmHeight, yaw]));
for (const [x, z, tint] of [[300, -7.7, 0xd59e62], [304, -10.1, 0x6f9d91]]) {
  const y = terrainY(x, z);
  atoll.post(x, y + 1.16, z, .08, 2.34, 0x987552, timber);
  atoll.cone(x, y + 2.32, z, 1.80, .61, tint);
  atoll.cone(x, y + 2.51, z, .93, .35, 0xe7d2a8);
  atoll.box(x + .45, y + .22, z + .06, .49, .17, 1.13, 0xac7954, { ...timber, ...small });
  for (let i = 0; i < 3; i++) {
    const px = x - .87 + .24 * i;
    const pz = z + .55 + (i % 2) * .24;
    atoll.round(px, terrainY(px, pz) + .16, pz, .18, .19, .17, 0x9b7750, small);
  }
}

const fjord = new LandmarkSite(scene, '霜杉峡湾·寒地木屋与观景台', 552, -98);
for (const [i, spec] of FJORD_CABINS.entries()) {
  const { x, z, width } = spec;
  const wall = [0x9b6d55, 0xb18864][i];
  const lodge = cabin(fjord, x, z, {
    ...spec, wall, roof: 0x55737a,
    wallPaint: surface.timber, roofPaint: surface.slate, snow: true, stairs: 4.8,
  });
  fjord.box(x - width * .28, lodge.roofY + 1.69, z - .72, .64, 1.6, .6, 0x596b6a, slate);
  fjord.box(x - width * .28, lodge.roofY + 2.51, z - .72, .79, .14, .75, 0xdde8e6, snow);
  for (let i = 0; i < 5; i++) {
    cutLog(fjord, x + width * .33 + (i % 3) * .23 - .4, lodge.y + .17 + Math.floor(i / 3) * .22,
      lodge.front + .50, .125, .60, 0);
  }
}
const lookoutX = 550.6, lookoutZ = -89.2;
const lookoutY = footing(lookoutX, lookoutZ, 7, 4.2) + .30;
deck(fjord, lookoutX, lookoutY, lookoutZ, 7, 4.2, { posts: 4, braces: true });
railing(fjord, lookoutX, lookoutY, lookoutZ + 1.94, 6.70);
for (const px of [lookoutX - 2.6, lookoutX + 2.6]) {
  const pz = lookoutZ + 1.4;
  fjord.beam([px - .82, terrainY(px - .82, pz), pz], [px + .63, lookoutY - .2, pz],
    .24, 0x655349, timber);
}
fjord.box(lookoutX - 1.1, lookoutY + .51, lookoutZ + .85, 1.54, .13, .46, 0xb58760, { ...timber, ...small });
for (const dx of [-1.64, -.56]) {
  fjord.box(lookoutX + dx, lookoutY + .25, lookoutZ + .85, .12, .50, .34, trim, small);
}
const signX = 553.1, signZ = -95.2, signY = terrainY(signX, signZ);
fjord.post(signX, signY + 1.03, signZ, .094, 2.18, 0x765c47, timber);
fjord.box(signX + .27, signY + 1.8, signZ, 1.25, .40, .17, 0x456f73, metal);
fjord.box(signX + .35, signY + 1.8, signZ + .095, .83, .085, .025, 0xe8d1ab, small);
siteTrees(fjord, 'spruce', [
  [529, -105, .93], [532.2, -107.5, 1.1], [534.4, -103.9, 1.03], [536.5, -101.6, .93],
  [531.2, -101.4, .85], [537.1, -107.8, .90], [540, -111.1, 1.12], [546.6, -108.3, .9],
  [551.8, -106.3, .9], [555.4, -104.1, .86], [559.2, -101.5, .91], [565.4, -103, 1.1],
  [567.9, -98.7, .94], [570.4, -98.9, 1.03], [567.4, -94.9, .82], [570.8, -95.2, .88],
]);
for (const [x, z, sx, sy, sz] of [
  [532.9, -87.9, 2.55, .56, 1.38], [538.4, -80.3, 2.1, .40, 1.58], [542.7, -82.6, 1.08, .38, .87],
  [529.8, -85.1, 1.28, .32, .80], [569.1, -84.1, 1.61, .5, .93], [564.9, -79.2, 1.67, .45, 1.20],
]) {
  fjord.stone(x, .15, z, sx, sy, sz, 0x9dc7d0, { ...snow, yaw: x });
  fjord.stone(x - .15, .29, z + .1, sx * .70, sy * .88, sz * .8, 0xddeded, { ...snow, yaw: x });
}

const mesa = new LandmarkSite(scene, '赭岩海峡·海蚀拱桥与矿场', -335, 28);
const archShape = new T.Shape(ARCH.outline.map(([x, y]) => new T.Vector2(x, y)));
const arch = new T.ExtrudeGeometry(archShape, {
  depth: ARCH.depth, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .58, bevelThickness: .66,
}).translate(0, 0, -ARCH.depth / 2);
const archPosition = arch.getAttribute('position');
const archUV = [];
for (let i = 0; i < archPosition.count; i++) {
  const x = archPosition.getX(i), y = archPosition.getY(i), z = archPosition.getZ(i);
  const edge = .40 * Math.sin(x * .65 + y * .09) + .23 * Math.cos(y * .6 - x * .17);
  archPosition.setZ(i, z * (1.21 - .018 * y) + edge);
  archUV.push(x / 16 + z / 24, (y + .51 * Math.sin(x * .14)) / 8.5);
}
arch.setAttribute('uv', new T.Float32BufferAttribute(archUV, 2));
arch.computeVertexNormals();
mesa.part(arch, ARCH.x, 0, ARCH.z, 1, 1, 1, 0xc6895e, sandstone);
mesa.solid(arch, ARCH.x, 0, ARCH.z, 1, 1, 1, '撞击拱岩').userData.clubWeaponCover = true;
for (const [x, z, sx, sy, sz] of [
  [-348.1, 44.9, 2.32, 3.7, 2.05], [-344.1, 37.9, 2.30, 1.31, 2.1],
  [-321.0, 39.5, 2.38, 2.41, 2.23], [-317.7, 44.7, 1.54, 2.92, 1.44],
]) {
  mesa.stone(x, sy * .55 - .15, z, sx, sy, sz, 0xc69267, sandstone);
}

const towerX = -349.5, towerZ = 17.7;
const towerBase = footing(towerX, towerZ, 3.4, 3.4);
const towerY = towerBase + 5.4;
deck(mesa, towerX, towerY, towerZ, 3.8, 3.8, { posts: 2, color: 0xb4875d });
for (const side of [-1, 1]) {
  const z = towerZ + side * 1.43;
  const x = towerX + side * 1.41;
  mesa.beam([x - 2.82 * side, footing(x - 2.82 * side, z, .3, .3) - .08, z],
    [x, towerY - .29, z], .22, 0x8b674d, timber);
  mesa.beam([x, footing(x, z, .3, .3) - .08, z],
    [x - 2.82 * side, towerY - .29, z], .19, 0x8b674d, timber);
  for (const dx of [-1.55, 1.55]) {
    mesa.post(towerX + dx, towerY + 1.18, z, .12, 2.37, 0x6d5547, timber);
  }
  railing(mesa, towerX, towerY, towerZ + side * 1.69, 3.37, 0x7b5c46);
}
mesa.cone(towerX, towerY + 2.81, towerZ, 2.72, 1.75, 0x875b46, { paint: surface.tile, yaw: .47 });
mesa.post(towerX, towerY + 3.64, towerZ, .15, .48, 0xc28450, metal);
mesa.solidBox(towerX, towerY + 2.73, towerZ, 3.47, 1.3, 3.47, '撞击瞭望塔');
for (let i = 0; i < 9; i++) {
  mesa.box(towerX + 1.64, towerY - 4.7 + i * .50, towerZ + 1.65, .67, .10, .12, 0x7c5944, { ...timber, ...small });
}

const shaftX = -337.8, shaftZ = 15.7;
const shaftY = footing(shaftX, shaftZ, 4.0, 2.7) + .21;
mesa.stone(shaftX - .54, shaftY - .89, shaftZ - 2.14, 3.8, 3.7, 2.32, 0xbc8d64, { ...sandstone, yaw: .26 });
mesa.stone(shaftX + 2.04, shaftY - 1.44, shaftZ - 1.22, 1.91, 2.24, 1.55, 0xc19469, sandstone);
deck(mesa, shaftX, shaftY, shaftZ, 4.55, 3.2, { posts: 2, color: 0x957155, braces: true });
mesa.box(shaftX, shaftY + 1.14, shaftZ - .88, 3.4, 2.28, .26, 0x72553f, timber);
mesa.box(shaftX, shaftY + 1.11, shaftZ - .68, 2.14, 2.17, .19, 0x463c37);
for (const side of [-1, 1]) {
  mesa.box(shaftX + side * 1.23, shaftY + 1.2, shaftZ - .1, .34, 2.44, .36, 0x97704f, timber);
  mesa.beam([shaftX + side * 1.95, shaftY, shaftZ + .53],
    [shaftX + side * 1.18, shaftY + 2.15, shaftZ - .12], .23, 0x806048, timber);
}
mesa.box(shaftX, shaftY + 2.44, shaftZ - .16, 3.19, .31, .62, 0x9c7452, timber);
mesa.solidBox(shaftX, shaftY + 1.18, shaftZ - .58, 3.19, 2.52, .83, '撞击矿场遗迹');
let previousRail;
for (let i = 0; i < 12; i++) {
  const z = 17.25 + i * .75;
  const x = shaftX + .072 * i + .018 * i * i;
  const floor = terrainY(x, z);
  const railStartingOnDeck = shaftY + .13 - i * .72;
  const y = Math.max(floor + .18, railStartingOnDeck);
  mesa.box(x, y - .033, z, 1.54, .115, .25, 0x89664b, timber);
  if (i > 0 && y - floor > .49) {
    for (const side of [-1, 1]) {
      const px = x + side * .53;
      const base = terrainY(px, z) - .1;
      if (y > base) mesa.post(px, (base + y) / 2, z, .096, y - base, trim, timber);
    }
  }
  const rail = [x, y + .08, z];
  if (previousRail) {
    for (const side of [-1, 1]) {
      const shift = side * .53;
      mesa.beam([previousRail[0] + shift, previousRail[1], previousRail[2]],
        [rail[0] + shift, rail[1], rail[2]], .07, 0x675b4f, metal);
    }
  }
  previousRail = rail;
}
const cartX = -336.9, cartZ = 21.17;
const cartY = Math.max(terrainY(cartX, cartZ) + .44, shaftY + .39 - 5.2 * .72);
mesa.box(cartX, cartY + .39, cartZ, 1.14, .71, 1.34, 0x997057, metal);
mesa.box(cartX, cartY + .75, cartZ, 1.18, .13, 1.40, 0x685b50, metal);
for (const side of [-1, 1]) {
  for (const dz of [-.42, .41]) {
    mesa.post(cartX + side * .59, cartY - .01, cartZ + dz, .18, .12, 0x4b4d46, { ...metal, roll: Math.PI / 2 });
  }
}
for (const [x, z, size] of [[-340.4, 16.3, .64], [-341.0, 17.05, .49], [-334.5, 18.4, .66], [-344.7, 21.2, .52]]) {
  crate(mesa, x, terrainY(x, z), z, size);
}
for (const [x, z, r] of [
  [-343, 23, .55], [-341.5, 24.2, .65], [-338, 26.3, .35], [-326.6, 20.82, .50],
  [-353.2, 23.5, .41], [-352.5, 19.2, .30], [-331.9, 19.4, .34], [-330.86, 23.0, .30],
]) {
  const y = terrainY(x, z);
  for (let i = 0; i < 5; i++) {
    const a = i * TAU / 5 + x;
    mesa.beam([x, y - .04, z], [x + Math.cos(a) * r * .5, y + r, z + Math.sin(a) * r * .5],
      .048, i % 2 ? 0xc4a164 : 0xb99959, small);
  }
}

siteTrees(mesa, 'juniper', [[-349, 24, 1.12, .2], [-351.6, 20.9, .85, 2.3], [-344.8, 25.9, .92, -.8]]);

const landmarkSites = [harbor, atoll, fjord, mesa, observatory];
for (const site of landmarkSites) site.finish();
const landmarkSize = new T.Vector3();

function placeLandmarks(anchor) {
  const { distance: selectedDistance } = getGraphicsSettings();
  for (const site of landmarkSites) {
    const dx = worldDelta(site.x - anchor.x, mapWidth);
    const dz = worldDelta(site.z - anchor.z, mapDepth);
    site.root.position.set(anchor.x + dx, 0, anchor.z + dz);
    const distance = Math.hypot(dx, anchor.y * .78, dz);
    const reach = selectedDistance === 'auto' ? 460 : selectedDistance + site.solidBounds.getSize(landmarkSize).length() * .5;
    site.root.visible = distance < reach;
    site.smallDetails.visible = distance < (site.smallDetails.visible ? 142 : 125);
    if (site.root.visible) placeTrees(site.root, anchor);
  }
}

function landmarkFloorAt(x, z) {
  let y = 0;
  for (const site of landmarkSites) {
    const dx = x - site.root.position.x, dz = z - site.root.position.z;
    const limits = site.solidBounds;
    if (dx < limits.min.x || dx > limits.max.x || dz < limits.min.z || dz > limits.max.z) continue;
    for (const floor of site.floors) {
      const edge = Math.abs(dz - floor.z) / (floor.depth / 2);
      if (edge <= 1 && Math.abs(dx - floor.x) <= floor.width / 2)
        y = Math.max(y, floor.y - edge * floor.rise);
    }
  }
  return y;
}

function nearbyLandmarks(point, nearby) {
  for (const site of landmarkSites) {
    const dx = point.x - site.root.position.x, dz = point.z - site.root.position.z;
    const { min, max } = site.solidBounds;
    if (dx >= min.x - 8 && dx <= max.x + 8 && dz >= min.z - 8 && dz <= max.z + 8)
      nearby.push(site.solidRoot);
  }
}

export { landmarkSites, landmarkFloorAt, nearbyLandmarks, placeLandmarks };
