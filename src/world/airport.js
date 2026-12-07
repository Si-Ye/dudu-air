import * as T from 'three';
import { AIRPORT, AIRPORT_BUILDINGS, AIRPORT_PAVEMENT, HANGAR_GABLES, HANGAR_PARTS } from '../club/shared/airport.js';
import { windComponents } from '../club/shared/world.js';
import { group, mat, mesh } from '../core/geometry.js';

const box = new T.BoxGeometry(1, 1, 1);
const rust = mat(0xa6593c, { roughness: .82 });
const limestone = mat(0xcbbc9d, { roughness: .91 });
const ivory = mat(0xe5dfc4, { roughness: .8 });
const teal = mat(0x427a79, { metalness: .22, roughness: .57 });
const seaGlass = mat(0x40646c, { emissive: 0x0c242b, roughness: .28, metalness: .42 });
const trim = mat(0x344c53, { metalness: .31, roughness: .52 });
const steel = mat(0x8d9fa2, { metalness: .5, roughness: .55 });
const yellow = mat(0xe3bc64, { roughness: .92 });
const white = mat(0xebe6ca, { roughness: .97 });
const rubber = mat(0x343c41, { roughness: .97 });
const decorRaycast = () => {};
const shape = new T.Object3D();

function block(parent, material, x, y, z, width, height, depth, rotation = 0) {
  const item = mesh(parent, box, material, x, y, z);
  item.scale.set(width, height, depth);
  item.rotation.y = rotation;
  return item;
}

function batch(parent, material, items) {
  if (!items.length) return;
  const paint = new T.InstancedMesh(box, material, items.length);
  items.forEach(([x, y, z, w, h, d, turn = 0], i) => {
    shape.position.set(x, y, z);
    shape.scale.set(w, h, d);
    shape.rotation.set(0, turn, 0);
    shape.updateMatrix();
    paint.setMatrixAt(i, shape.matrix);
  });
  paint.raycast = decorRaycast;
  paint.computeBoundingSphere();
  parent.add(paint);
}

function asphalt(parent, rect, plane) {
  const slab = mesh(parent, new T.PlaneGeometry(rect.width, rect.depth), plane, rect.x, AIRPORT.deck, rect.z);
  slab.rotation.x = -Math.PI / 2;
  const uv = slab.geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i,
    uv.getX(i) * rect.width / 7 + rect.x / 7, uv.getY(i) * rect.depth / 7 - rect.z / 7);
  slab.name = rect.id === 'runway' ? '09／27 跑道铺装' : '机场滑行铺装';
  slab.receiveShadow = true;
}

function asphaltTexture() {
  const size = 96, data = new Uint8Array(size * size * 4);
  let seed = 931;
  for (let i = 0; i < data.length; i += 4) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const sample = 172 + (seed >>> 27) - (i % (size * 16) < size * 4 ? 3 : 0);
    data.set([sample, sample, sample, 255], i);
  }
  const texture = new T.DataTexture(data, size, size, T.RGBAFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function label(parent, text, width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ink = canvas.getContext('2d');
  ink.font = '800 92px system-ui';
  ink.textAlign = 'center';
  ink.textBaseline = 'middle';
  ink.fillStyle = '#f3e8c7';
  ink.fillText(text, 256, 66, 488);
  const texture = new T.CanvasTexture(canvas);
  texture.colorSpace = T.SRGBColorSpace;
  const sign = mesh(parent, new T.PlaneGeometry(width, height), mat(0xffffff, {
    map: texture, transparent: true, opacity: .94, depthWrite: false, roughness: .92,
    side: T.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2,
  }));
  sign.raycast = decorRaycast;
  return sign;
}

function markRunway(root, detail) {
  const y = AIRPORT.deck + .016;
  const stripes = [[0, y, -9.1, 224, .014, .18], [0, y, 9.1, 224, .014, .18]];
  for (let x = -79; x <= 79; x += 10.8) stripes.push([x, y, 0, 5.6, .015, .23]);
  for (const side of [-1, 1]) {
    for (let i = -3.5; i <= 3.5; i++) stripes.push([side * 107, y, i * 1.78, 7.4, .015, .7]);
    for (const z of [-3.3, 3.3]) stripes.push([side * 68, y, z, 8.6, .014, 1.07]);
    const number = label(root, side < 0 ? '09' : '27', 7.7, 4.4);
    number.rotation.set(-Math.PI / 2, 0, side * Math.PI / 2);
    number.position.set(side * 94, y + .009, 0);
  }
  batch(root, white, stripes);
  const seams = [];
  for (let x = -107; x <= 108; x += 13.6) seams.push([x, y - .006, 0, .038, .012, 19.8]);
  for (let i = 0; i < 18; i++) {
    const x = -89 + i * 1.12;
    seams.push([x, y, -.55 - .11 * Math.sin(i), 2.6, .010, .07], [-x, y, .65, 1.8, .010, .072]);
  }
  batch(detail, rubber, seams);
  const taxi = [[0, y, 18, 179, .015, .26], [0, y, 28, .26, .015, 20]];
  for (const x of [-87, 87]) {
    taxi.push([x, y, 13.4, .26, .015, 8.8]);
    taxi.push([x, y, 12.1, 5.6, .015, .22], [x, y, 12.68, 5.6, .015, .20]);
  }
  for (const x of [-38, -25, -12, 13, 26, 39]) {
    taxi.push([x, y, 34.5, .18, .015, 13.5], [x + 2, y, 40.2, 4.2, .015, .19]);
  }
  taxi.push([13, y, 45.35, .16, .015, 8.2], [13, y, 51.3, 8, .015, .18],
    [8.93, y, 47.5, .15, .015, 7.65], [17.07, y, 47.5, .15, .015, 7.65],
    [13, y, 29.3, .18, .015, 2.9], [6.5, y, 27.9, 13, .015, .16]);
  batch(root, yellow, taxi);
  const lightBases = [], edge = [], thresholds = [], taxiLights = [];
  const bulb = (color, glow) => mat(color, { emissive: glow, emissiveIntensity: .76, roughness: .47 });
  for (const z of [-10.9, 10.9]) for (let x = -108; x <= 108; x += 12) {
    lightBases.push([x, AIRPORT.ground + .16, z, .18, .34, .18]);
    edge.push([x, AIRPORT.ground + .36, z, .22, .122, .22]);
  }
  for (const x of [-114.4, 114.4]) for (let z = -8.1; z <= 8.2; z += 2.7) {
    thresholds.push([x, AIRPORT.ground + .34, z, .24, .17, .22]);
  }
  for (const z of [13.9, 22]) for (let x = -75; x <= 76; x += 9.4) {
    taxiLights.push([x, AIRPORT.ground + .27, z, .15, .26, .15]);
  }
  batch(detail, steel, lightBases);
  batch(root, bulb(0xffeac0, 0xffce86), edge);
  batch(root, bulb(0x7cc5a1, 0x37ae75), thresholds);
  batch(root, bulb(0x6e97d1, 0x316bd8), taxiLights);
}

function architecture(root, detail) {
  const base = AIRPORT.ground;
  const [terminal, hangar, tower] = AIRPORT_BUILDINGS;
  const station = block(root, limestone, terminal.x, base + 1.58, terminal.z, terminal.width, 3.16, terminal.depth);
  station.name = '海风岛候机站';
  block(root, teal, terminal.x, base + 3.61, terminal.z, 20.5, .78, 10.2);
  block(root, ivory, terminal.x, base + .20, terminal.z - 4.65, 19.6, .34, 1.5);
  block(root, teal, terminal.x, base + 2.53, terminal.z - 5.24, 9.7, .17, 1.93);
  const windows = [], muntins = [], corners = [];
  for (let x = terminal.x - 8; x <= terminal.x + 8; x += 2) {
    windows.push([x, base + 1.62, terminal.z - 4.51, 1.45, 1.48, .09]);
    muntins.push([x + .20, base + 1.62, terminal.z - 4.59, .065, 1.55, .09]);
  }
  for (const x of [terminal.x - 4.3, terminal.x + 4.3]) corners.push([x, base + 1.28, terminal.z - 6.11, .13, 2.53, .13]);
  const sign = label(detail, 'DUDU AIR', 6.9, 1.42);
  sign.rotation.y = Math.PI;
  sign.position.set(terminal.x, base + 3.26, terminal.z - 5.2);

  const shed = group(root);
  shed.name = '海风岛维修机库';
  for (const { x, y, z, w, h, d, angle } of HANGAR_PARTS) {
    const part = block(shed, angle ? trim : teal, x, base + y, z, w, h, d);
    part.rotation.x = angle ?? 0;
    part.userData.hitLabel = '碰到机库设施';
  }
  for (const { x, y, z, w, depth, rise } of HANGAR_GABLES) {
    const profile = new T.Shape().moveTo(-depth / 2, 0).lineTo(depth / 2, 0).lineTo(0, rise).closePath();
    const gable = mesh(shed, new T.ExtrudeGeometry(profile, { depth: w, bevelEnabled: false }), teal, x - w / 2, base + y, z);
    gable.rotation.y = Math.PI / 2;
    gable.userData.hitLabel = '碰到机库设施';
  }
  const front = hangar.z - 5.5;
  const hangarSign = label(shed, '海风岛机库 01', 6.8, .47);
  hangarSign.rotation.y = Math.PI;
  hangarSign.position.set(hangar.x, base + 4.35, front - .18);
  const beams = [], lines = [], cabinets = [];
  for (const side of [-1, 1]) {
    for (const z of [front + .23, hangar.z, hangar.z + 4.78]) {
      beams.push([hangar.x + 10.82 * side, base + 2.3, z, .22, 4.2, .24]);
    }
    beams.push([hangar.x + 8.55 * side, base + 2.2, front - .065, .16, 4.1, .21]);
    windows.push([hangar.x + 9.91 * side, base + 2.8, front - .07, 1.35, 1.17, .10]);
    lines.push([hangar.x + 5.2 * side, base + 4.58, hangar.z + .3, 5.6, .08, .15]);
    cabinets.push([hangar.x + 9.68 * side, base + .82, hangar.z + 3.9, 1.38, 1.18, 1.63]);
  }
  beams.push([hangar.x, base + 4.30, hangar.z + 2.9, 21.8, .17, .21]);
  batch(detail, steel, beams);
  batch(detail, mat(0xffeacd, { emissive: 0xffdb9e, emissiveIntensity: .65 }), lines);
  batch(detail, rust, cabinets);
  block(root, limestone, tower.x, base + 3.25, tower.z, 3.1, 6.5, 3.1).name = '塔台主体';
  block(root, ivory, tower.x, base + 6.45, tower.z, 4.9, .33, 4.9);
  block(root, seaGlass, tower.x, base + 7.45, tower.z, 4.34, 1.69, 4.34).name = '塔台观察舱';
  block(root, rust, tower.x, base + 8.44, tower.z, 4.8, .26, 4.8);
  block(root, teal, tower.x, base + 8.64, tower.z, 3.2, .18, 3.2);
  block(root, steel, tower.x - .75, base + 9.57, tower.z, .093, 2, .093);
  block(root, rust, tower.x - .75, base + 10.55, tower.z, .21, .24, .21);
  for (const side of [-1, 1]) {
    for (const i of [-1.84, -.60, .6, 1.84]) {
      muntins.push([tower.x + i, base + 7.4, tower.z + side * 2.2, .074, 1.83, .12]);
      muntins.push([tower.x + side * 2.2, base + 7.4, tower.z + i, .12, 1.83, .074]);
    }
    corners.push([tower.x, base + 6.99, tower.z + 2.37 * side, 4.77, .09, .087]);
    corners.push([tower.x + 2.37 * side, base + 6.99, tower.z, .087, .09, 4.77]);
  }
  batch(detail, seaGlass, windows);
  batch(detail, trim, muntins);
  batch(detail, steel, corners);
  const bollards = [], markers = [];
  for (let x = -32; x <= -16; x += 2.4) bollards.push([x, base + .44, 40.9, .125, .71, .125]);
  for (const x of [-50, 51]) for (let z = 31; z < 45; z += 2.3) markers.push([x, base + .38, z, .48, .57, .35]);
  batch(detail, yellow, bollards);
  batch(detail, rust, markers);
  block(detail, steel, -43, base + .48, 43.7, 3.12, .84, 1.58);
  block(detail, trim, -43, base + .93, 43.7, 3.23, .11, 1.67);
}

export function makeAirport(island) {
  const root = group(island);
  root.name = AIRPORT.name;
  const detail = group(root);
  const gravel = mat(0x94918a, { roughness: .99 });
  block(root, gravel, 0, AIRPORT.ground - .12, 0, 232, .29, 22.3).name = '跑道道肩';
  const grain = asphaltTexture();
  const runway = mat(0x555e60, { roughness: .97, metalness: 0, map: grain });
  const concrete = mat(0x777d76, { roughness: .97, metalness: 0, map: grain });
  AIRPORT_PAVEMENT.forEach(rect => asphalt(root, rect, rect.id === 'runway' ? runway : concrete));
  markRunway(root, detail);
  architecture(root, detail);
  block(root, steel, 44, AIRPORT.ground + 1.75, -14, .091, 3.6, .091).name = '跑道风向杆';
  const sock = group(root);
  sock.name = '条纹风向袋';
  sock.position.set(44, AIRPORT.ground + 3.53, -14);
  for (let i = 0; i < 5; i++) {
    const ring = mesh(sock, new T.CylinderGeometry(.45 - i * .071, .45 - (i + 1) * .071, .35, 12, 1, true),
      i % 2 ? ivory : rust, .175 + i * .35, 0, 0);
    ring.rotation.z = Math.PI / 2;
    ring.raycast = decorRaycast;
  }
  const wind = {};
  return (anchor, time) => {
    const range = Math.hypot(island.position.x - anchor.x, island.position.z - anchor.z);
    root.visible = range < 530;
    detail.visible = range < 155;
    if (!root.visible) return;
    windComponents(AIRPORT.x + sock.position.x, sock.position.y, AIRPORT.z + sock.position.z, time, wind);
    sock.rotation.y = -Math.atan2(wind.z, wind.x);
    sock.rotation.z = -.32 + Math.min(.24, .13 * Math.hypot(wind.x, wind.z)) + .035 * Math.sin(time * 3.8);
  };
}
