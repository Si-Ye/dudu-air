import * as T from 'three';
import { scene } from '../core/renderer.js';
import { OBSERVATORY, observatoryCover, observatoryHarborProfile } from '../club/shared/observatory.js';
import { crate, footing, LandmarkSite, terrainY } from './landmark-kit.js';
import { surface } from './materials.js';

export const observatory = new LandmarkSite(scene, OBSERVATORY.name, OBSERVATORY.x, OBSERVATORY.z);
const site = observatory;
const cream = 0xe6e0ce, stone = 0xa8a797, graphite = 0x313d42;
const steel = 0x64747a, blue = 0x4f7780, glass = 0x273f49, red = 0xb66043;
const metal = { paint: surface.metal }, detail = { detail: true };
const timber = { paint: surface.timber }, coral = { paint: surface.coral };
const cement = { paint: surface.slate };
const cylinder = new T.CylinderGeometry(1, 1, 1, 32);
const tapered = new T.CylinderGeometry(.77, 1, 1, 12);
const lifeRing = new T.TorusGeometry(.34, .085, 7, 18);
const gold = 0xd7a650, bronze = 0x825437, offWhite = 0xece3cf;
const domeRadius = 14.2, domeRise = 11.1, halfSlit = 3.2;

function domePoint(offset, angle) {
  const r = Math.sqrt(Math.max(0, 1 - (offset / domeRadius) ** 2));
  return [offset, Math.sin(angle) * r * domeRise, Math.cos(angle) * r * domeRadius];
}

// Two real half-shells leave an unobstructed meridian slot between their edges.
function domeShell() {
  const positions = [], normals = [], uvs = [], indices = [];
  const bays = 11, curve = 32, stride = curve + 1;
  for (const sign of [-1, 1]) {
    const start = positions.length / 3;
    for (let i = 0; i <= bays; i++) {
      const u = i / bays;
      const x = sign * (halfSlit + (domeRadius - halfSlit) * Math.sin(u * Math.PI / 2));
      for (let j = 0; j <= curve; j++) {
        const point = domePoint(x, j * Math.PI / curve);
        positions.push(...point);
        const normal = new T.Vector3(point[0] / domeRadius ** 2, point[1] / domeRise ** 2,
          point[2] / domeRadius ** 2).normalize();
        normals.push(normal.x, normal.y, normal.z);
        uvs.push(u, j / curve);
      }
    }
    for (let i = 0; i < bays; i++) {
      for (let j = 0; j < curve; j++) {
        const a = start + i * stride + j, b = a + stride;
        if (i === bays - 1) {
          if (sign > 0) indices.push(a, b, a + 1);
          else indices.push(a, a + 1, b);
        } else if (sign > 0) {
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        } else {
          indices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
  }
  const shell = new T.BufferGeometry();
  shell.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  shell.setAttribute('normal', new T.Float32BufferAttribute(normals, 3));
  shell.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  shell.setIndex(indices);
  return shell;
}

const mainShell = domeShell();
const signGlyphs = {
  V: ['101', '101', '101', '101', '010'],
  I: ['111', '010', '010', '010', '111'],
  S: ['111', '100', '111', '001', '111'],
  T: ['111', '010', '010', '010', '010'],
  O: ['111', '101', '101', '101', '111'],
  R: ['110', '101', '110', '101', '101'],
  P: ['110', '101', '110', '100', '100'],
  E: ['111', '100', '110', '100', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['110', '001', '010', '100', '111'],
};

function paintSign(label, x, y, z, size) {
  for (const [i, letter] of [...label].entries()) {
    const pixels = signGlyphs[letter];
    if (!pixels) continue;
    for (const [row, line] of pixels.entries()) {
      for (const [column, pixel] of [...line].entries()) {
        if (pixel === '1') {
          site.box(x + (4 * (i - (label.length - 1) / 2) + column - 1) * size, y + (2 - row) * size,
            z, size * .98, size * .98, .02, offWhite, detail);
        }
      }
    }
  }
}

function ring(x, y, z, radius, height, tint, options = metal) {
  site.part(cylinder, x, y, z, radius, height, radius, tint, options);
}

function slab(x, y, z, width, depth, tint, label, depthOfSlab = .8) {
  site.box(x, y - depthOfSlab / 2, z, width, depthOfSlab, depth, tint, cement);
  if (label) site.solidBox(x, y - depthOfSlab / 2, z, width, depthOfSlab, depth, label);
  site.floor(x, y, z, width, depth);
}

function concretePier(x, y, z, width = 1.2, tint = stone) {
  const bottom = Math.max(-3.8, terrainY(x, z) - .6);
  if (y <= bottom) return;
  site.box(x, (y + bottom) / 2, z, width, y - bottom, width, tint, cement);
}

function berthBollard(x, y, z) {
  site.post(x, y + .08, z, .36, .16, graphite, metal);
  site.post(x, y + .35, z, .18, .54, graphite, metal);
  site.box(x, y + .68, z, .66, .16, .32, gold, metal);
}

function dockLight(x, y, z) {
  site.post(x, y + 1.46, z, .07, 2.92, graphite, metal);
  site.box(x, y + 2.85, z + .18, .24, .12, .48, graphite);
  site.box(x, y + 2.79, z + .32, .19, .05, .19, 0xeddfa4, detail);
}

function signpost(x, y, z, color = blue) {
  for (const side of [-1, 1]) site.box(x + side * .68, y + .81, z, .11, 1.62, .13, graphite, metal);
  site.box(x, y + 1.4, z, 1.63, .76, .18, color, metal);
  for (const [dx, sy, width] of [[-.13, 1.54, .91], [.03, 1.34, .61], [-.12, 1.2, .83]]) {
    site.box(x + dx, y + sy, z + .102, width, .055, .032, offWhite, detail);
  }
}

function handrails(x, start, end, width) {
  const [startZ, startY] = start, [endZ, endY] = end;
  for (const sign of [-1, 1]) {
    const side = x + sign * width / 2;
    site.beam([side, startY + 1.08, startZ], [side, endY + 1.08, endZ], .12, steel);
    site.beam([side, startY + .56, startZ], [side, endY + .56, endZ], .07, graphite, detail);
    const count = Math.ceil((endZ - startZ) / 3.5);
    for (let i = 0; i <= count; i++) {
      const z = T.MathUtils.lerp(startZ, endZ, i / count);
      const y = T.MathUtils.lerp(startY, endY, i / count);
      site.box(side, y + .54, z, .13, 1.08, .13, graphite);
    }
  }
}

function telescope(x, y, z) {
  const angle = .65;
  const orientation = { pitch: Math.PI / 2 - angle };
  const instrument = (distance, radius, length, color) => {
    ring(x, y + Math.sin(angle) * distance, z + Math.cos(angle) * distance,
      radius, length, color, orientation);
  };
  ring(x, y - 2.3, z, 4.4, 1, graphite);
  ring(x, y - 1.85, z, 3.8, 2.1, steel);
  for (const sign of [-1, 1]) {
    site.box(x + sign * 2.5, y - 1.1, z, .62, 3.8, 2.3, blue, metal);
    site.post(x + sign * 2.55, y + .1, z, 1.02, .5, red, { roll: Math.PI / 2 });
  }
  instrument(-2.1, 2.25, 2.9, graphite);
  instrument(1.7, 2.08, 5.9, cream);
  instrument(5.55, 2.42, 2.4, steel);
  instrument(6.76, 2.34, .22, graphite);
  instrument(6.89, 1.94, .1, 0x537d89);
  instrument(6.95, .73, .07, 0x233943);
  for (const [dx, dy] of [[-.75, .43], [.75, .43], [0, -.86]]) {
    site.beam([x, y + 4.25, z + 5.57], [x + dx * 1.94, y + 4.25 + dy * 1.3, z + 5.57 - dy * 1.3],
      .09, graphite, detail);
  }
}

function mainBuilding() {
  const x = site.x - 11, z = site.z - 8, radius = 14.8;
  const base = footing(x, z, 29, 29) + .45;
  const spring = base + 13.4;
  ring(x, base - 2.6, z, radius, 7.2, stone, cement);
  ring(x, base + 3.85, z, 13.8, 8.5, cream, coral);
  ring(x, base + .82, z, 14.38, 1.55, 0x6d7168, cement);
  ring(x, base + 1.69, z, 14.52, .23, offWhite, cement);
  ring(x, base + 8.5, z, 14.8, .8, graphite);
  ring(x, base + 10.7, z, 13.3, 3.65, cream, coral);
  ring(x, spring - .53, z, 14.66, 1, steel);
  ring(x, spring + .12, z, 13.5, .26, graphite);
  site.part(mainShell, x, spring, z, 1, 1, 1, cream);
  telescope(x, spring + 1.5, z + .5);
  for (const sign of [-1, 1]) {
    for (const offset of [halfSlit, 5.8, 8.4, 10.65, 12.55]) {
      for (let i = 0; i < 16; i++) {
        const point = j => domePoint(sign * offset, j * Math.PI / 16)
          .map((value, k) => value + [x, spring + .03, z][k]);
        site.beam(point(i), point(i + 1), offset === halfSlit ? .36 : .12,
          offset === halfSlit ? graphite : 0xbec2b8, offset === halfSlit ? metal : detail);
      }
    }
  }
  for (let i = 0; i < 22; i++) {
    const angle = i * Math.PI / 11, dx = Math.sin(angle), dz = Math.cos(angle);
    site.box(x + dx * 13.25, base + 10.25, z + dz * 13.25, 1.85, 1.1, .49, glass,
      { yaw: angle });
    site.box(x + dx * 13.47, base + 9.57, z + dz * 13.47, 2.03, .13, .33, steel,
      { yaw: angle, detail: true });
  }
  for (const degrees of [-146, -112, -75, -41, 41, 75, 112, 146, 180]) {
    const angle = T.MathUtils.degToRad(degrees), dx = Math.sin(angle), dz = Math.cos(angle);
    site.box(x + dx * 13.69, base + 4.74, z + dz * 13.69, .79, 5.45, .53, stone, { yaw: angle });
    site.box(x + dx * 13.94, base + 6.46, z + dz * 13.94, .67, .2, .14, red, { yaw: angle });
  }
  const deckY = base + .44;
  slab(x, deckY, z + 15.6, 15, 3.4, graphite, '撞击天文台门前平台');
  site.box(x, base + 2.6, z + 13.68, 4.7, 5.25, .65, graphite);
  site.box(x, base + 2.48, z + 14.04, 3.35, 4.6, .28, blue);
  site.box(x, base + 2.55, z + 14.22, .14, 4.36, .16, steel, detail);
  site.box(x, base + 5.3, z + 14.62, 7.4, .36, 2.2, red, metal);
  for (const sign of [-1, 1]) {
    site.box(x + sign * 3.11, base + 2.37, z + 14.77, .24, 4.68, .22, graphite, metal);
    site.box(x + sign * 2.83, base + 3.45, z + 14.82, .15, .44, .17, 0xeddfa4, detail);
    site.box(x + sign * 5.3, base + .64, z + 16.51, 2.9, .42, .22, steel, metal);
  }
  const badgeZ = z + 13.86;
  site.box(x, base + 6.81, badgeZ, 2.65, 1.1, .3, blue, metal);
  site.beam([x - .65, base + 6.48, badgeZ + .17], [x - .03, base + 7.15, badgeZ + .17], .105, offWhite);
  site.beam([x - .03, base + 7.15, badgeZ + .17], [x + .62, base + 6.48, badgeZ + .17], .105, offWhite);
  site.box(x + .45, base + 7.05, badgeZ + .17, .16, .16, .05, gold);
}

function visitorCenter() {
  const x = site.x + 18, z = site.z + 4;
  const y = footing(x, z, 26, 15) + .5;
  slab(x, y, z, 27.5, 17.8, stone, '撞击游客中心平台', 2.2);
  site.box(x, y + 3, z - .95, 25, 5.6, 13.1, cream, coral);
  site.box(x, y + 5.9, z, 28, .74, 17.2, graphite, metal);
  site.box(x - 2, y + 6.69, z - 1.45, 17.5, 1.07, 13.65, steel, metal);
  site.box(x - 2, y + 7.33, z - 1.45, 18.5, .26, 14.2, graphite, metal);
  for (const dx of [-5.7, .25]) {
    site.box(x + dx, y + 7.9, z - 4.4, 3.6, .95, 2.21, steel, metal);
    site.box(x + dx, y + 8.43, z - 4.4, 3.8, .17, 2.4, cream, metal);
    for (let i = 0; i < 4; i++) {
      site.box(x + dx, y + 7.62 + i * .16, z - 3.27, 2.92, .062, .14, graphite, detail);
    }
  }
  site.box(x, y + 2.91, z + 5.7, 22.3, 4.11, .48, glass);
  for (let i = -5; i <= 5; i++) {
    const px = x + i * 2.06;
    site.box(px, y + 2.97, z + 5.99, .17, 4.25, .14, steel);
    if (i % 2 === 0) site.box(px + .82, y + 4.21, z + 5.98, 1.53, .59, .1, 0x638590, detail);
  }
  site.box(x, y + 4.8, z + 5.99, 22.4, .18, .12, steel);
  for (const dx of [-11.7, -4.1, 4.1, 11.7]) {
    site.box(x + dx, y + 2.77, z + 7.57, .43, 5.54, .43, red, metal);
  }
  for (const sign of [-1, 1]) {
    site.box(x + sign * 9.1, y + .52, z + 8.16, 3.8, .3, .84, 0xa58260, timber);
    for (const dx of [-1.28, 1.28]) {
      site.box(x + sign * 9.1 + dx, y + .22, z + 8.16, .2, .46, .65, graphite, detail);
    }
  }
  const plazaZ = z + 11.1;
  slab(x + 2.2, y - .07, plazaZ, 20.3, 4.65, 0xb9ad93, '撞击游客观景前庭', .65);
  site.box(x + 2.2, y + .08, plazaZ + 2.18, 20.3, .35, .3, stone, cement);
  for (const dx of [-6.1, 10.2]) {
    const planter = x + dx;
    site.box(planter, y + .33, plazaZ, 2.68, .74, 1.52, graphite, cement);
    site.box(planter, y + .71, plazaZ, 2.46, .13, 1.37, bronze, cement);
    for (const [spread, size, tint] of [[-.8,.44,0x6f7147],[-.1,.61,0x848354],[.72,.54,0x67704d]]) {
      site.round(planter + spread, y + .79 + size * .34, plazaZ, size, size * .67, size, tint, detail);
    }
  }
  signpost(x - 9.9, y, plazaZ - 1.1);
  site.box(x + 4.1, y + 5.36, z + 6.26, 6.7, .57, .33, blue, metal);
  paintSign('VISITOR', x + 4.1, y + 5.36, z + 6.44, .079);
}

function radioDish(x, y, z) {
  site.post(x, y + 1.9, z, .57, 3.8, graphite);
  const profile = Array.from({ length: 13 }, (_, i) => {
    const u = i / 12;
    return new T.Vector2(u * 5.1, u * u * 1.72);
  });
  const dish = new T.LatheGeometry(profile, 24);
  site.part(dish, x, y + 4.15, z, 1, 1, 1, cream, { pitch: .61, yaw: .3 });
  site.part(dish.clone().scale(-1, 1, 1), x, y + 4.01, z, 1, 1, 1, steel,
    { pitch: .61, yaw: .3 });
  const center = new T.Vector3(x, y + 4.15, z);
  const axis = new T.Quaternion().setFromEuler(new T.Euler(.61, .3, 0, 'YXZ'));
  const receive = new T.Vector3(0, 3.7, 0).applyQuaternion(axis).add(center);
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;
    const rim = new T.Vector3(Math.cos(angle) * 4.82, 1.61, Math.sin(angle) * 4.82)
      .applyQuaternion(axis).add(center);
    site.beam(rim.toArray(), receive.toArray(), .17, graphite);
  }
  site.round(receive.x, receive.y, receive.z, .42, .65, .42, blue);
}

function maintenance() {
  const x = site.x - 31, z = site.z + 15, y = footing(x, z, 16, 12) + .3;
  slab(x, y, z + 1.4, 18.3, 15.2, stone, '撞击运维车间平台', 1.2);
  site.box(x, y + 2.95, z, 16.4, 5.9, 11.5, blue, metal);
  for (const sign of [-1, 1]) {
    site.box(x, y + 6.32, z + sign * 2.83, 17.15, .29, 6.18, graphite,
      { pitch: sign * .18, paint: surface.metal });
  }
  site.box(x, y + 6.83, z, 17.2, .29, .28, cream, metal);
  for (const dx of [-4.18, 4.18]) {
    site.box(x + dx, y + 2.17, z + 5.82, 6.4, 4.33, .18, graphite);
    for (let row = 0; row < 8; row++) {
      site.box(x + dx, y + .28 + row * .49, z + 5.97, 5.97, .41, .12, row % 3 ? steel : 0x59676d, detail);
    }
  }
  for (const [dx, dz, scale] of [[-7.7, 7.4, 1.32], [-6.2, 7.2, .85], [7.1, 7.8, 1.26]]) {
    crate(site, x + dx, y, z + dz, scale);
  }
  const plantX = x - 11.4, plantZ = z + 2;
  const plantY = footing(plantX, plantZ, 5.8, 7.8) + .25;
  slab(plantX, plantY, plantZ, 5.8, 7.8, stone, '撞击运维设备台', 1);
  ring(plantX + .8, plantY + 1.33, plantZ - 1.24, 1.21, 2.65, 0x9b9d91);
  ring(plantX + .8, plantY + 2.65, plantZ - 1.24, 1.21, .19, graphite);
  for (const height of [.43, 2.27]) ring(plantX + .8, plantY + height, plantZ - 1.24, 1.26, .13, steel);
  site.solidBox(plantX + .8, plantY + 1.33, plantZ - 1.24, 2.42, 2.65, 2.42, '撞击储水罐');
  site.box(plantX - .83, plantY + .6, plantZ + 1.88, 2.52, 1.21, 1.3, gold, metal);
  site.box(plantX - .83, plantY + .64, plantZ + 2.54, 2.21, .71, .1, graphite);
  for (let i = 0; i < 6; i++) site.box(plantX - 1.76 + .37 * i, plantY + .64, plantZ + 2.61, .16, .58, .04, steel, detail);
  site.solidBox(plantX - .83, plantY + .6, plantZ + 1.88, 2.52, 1.21, 1.3, '撞击设备配电柜');
  site.beam([plantX + .8, plantY + 2.89, plantZ - 1.24], [x - 8.16, plantY + 2.89, plantZ - 1.24], .18, steel, metal, true);
  site.beam([x - 8.22, plantY + 2.89, plantZ - 1.24], [x - 8.22, y + 5.43, plantZ - 1.24], .18, steel, metal, true);
  for (const dx of [-4.18, 4.18]) {
    site.box(x + dx, y + 4.7, z + 5.97, 6.63, .41, .43, gold, metal);
    site.box(x + dx, y + 4.71, z + 6.2, 1.42, .32, .051, blue);
    paintSign(dx < 0 ? 'OPS 1' : 'OPS 2', x + dx, y + 4.71, z + 6.231, .052);
  }
  for (const dx of [-7.9, -.05, 7.9]) {
    site.box(x + dx, y + 4.94, z + 5.84, .31, .2, .45, graphite);
    site.box(x + dx, y + 4.84, z + 6.04, .25, .06, .18, offWhite, detail);
  }
  const antennaX = site.x + 11, antennaZ = site.z - 22;
  const antennaY = footing(antennaX, antennaZ, 13, 12) + .36;
  slab(antennaX, antennaY, antennaZ, 13.5, 12.1, stone, '撞击射电天线平台');
  radioDish(antennaX, antennaY, antennaZ);
}

function shorelineTrail() {
  const points = [[3, 44], [7, 41], [14, 36], [16, 31], [13, 26], [5, 20], [-3, 16], [-11, 9]]
    .map(([dx, dz]) => {
      const x = site.x + dx, z = site.z + dz;
      return [x, footing(x, z, 2.8, 1.5) + .32, z];
    });
  points.at(-1)[1] = footing(site.x - 11, site.z - 8, 29, 29) + .89;
  for (const [index, side, width] of [[2, 1, 6.45], [4, 1, 7.9], [6, -1, 6.2]]) {
    const [x, y, z] = points[index];
    const landingX = x + side * (width / 2 + (index === 4 ? 1.08 : .45));
    const landingZ = z + (index === 4 ? -1.32 : .6);
    slab(landingX, y, landingZ, width, 4.9, 0xb7af98, '撞击山坡转折平台', .63);
    const retainingY = y - .63;
    for (const dx of [-width * .18, width * .12, width * .37]) {
      concretePier(landingX + side * dx, retainingY, landingZ + 1.84, 1.26);
    }
    for (let column = 0; column < 3; column++) {
      const wallX = landingX + side * (column - .5) * width / 4;
      const wallZ = landingZ + 2.02;
      const wallBase = terrainY(wallX, wallZ) - .14;
      if (retainingY <= wallBase) continue;
      site.box(wallX, (wallBase + retainingY) / 2, wallZ, width / 4 - .045,
        retainingY - wallBase, .6, column % 2 ? 0x989786 : stone, cement);
    }
    const outsideX = landingX + side * width * .46, frontZ = landingZ + 2.27;
    const insideX = landingX - side * width * .37;
    site.beam([outsideX, y + .97, landingZ - 2.12], [outsideX, y + .97, frontZ], .13, graphite);
    site.beam([insideX, y + .97, frontZ], [outsideX, y + .97, frontZ], .13, graphite);
    for (const [postX, postZ] of [[outsideX, landingZ - 2.12], [outsideX, frontZ], [insideX, frontZ]]) {
      site.box(postX, y + .49, postZ, .13, .98, .13, graphite);
    }
    site.box(landingX + side * .95, y + .49, landingZ + 1.21, 1.86, .28, .52, bronze, timber);
    for (const dx of [-.61,.61]) site.box(landingX + side * .95 + dx, y + .19, landingZ + 1.21, .18, .42, .38, graphite);
    signpost(landingX + side * width * .31, y, landingZ - 1.32);
  }
  for (let i = 1; i < points.length; i++) {
    const [x, y, z] = points[i - 1], [endX, endY, endZ] = points[i];
    const dx = endX - x, dy = endY - y, dz = endZ - z;
    const run = Math.hypot(dx, dz), yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, run);
    const orientation = { yaw, pitch, paint: surface.slate };
    site.box(x + dx / 2, y + dy / 2 - .16, z + dz / 2, 2.8, .31,
      Math.hypot(run, dy) + .35, 0xb3ad94, orientation);
    for (const sign of [-1, 1]) {
      const curbX = sign * 1.35 * dz / run, curbZ = -sign * 1.35 * dx / run;
      site.beam([x + curbX, y + .035, z + curbZ],
        [endX + curbX, endY + .035, endZ + curbZ], .11, steel, detail);
    }
    if (i < points.length - 1) ring(endX, endY - .1, endZ, 1.44, .25, 0xb3ad94, cement);
    const steps = Math.ceil(run / .75);
    for (let j = 0; j < steps; j++) {
      const t = (j + .5) / steps;
      site.floor(x + dx * t, y + dy * t, z + dz * t, 1.8, 1.8);
    }
  }
}

function serviceBoat(x, z, dockY) {
  const profile = new T.Shape().moveTo(-.52, -.38).lineTo(-.52, .38).lineTo(-.31, .44)
    .lineTo(.23, .42).quadraticCurveTo(.4, .36, .55, 0).quadraticCurveTo(.4, -.36, .23, -.42)
    .lineTo(-.31, -.44).closePath();
  const hull = new T.ExtrudeGeometry(profile, { depth: 1, bevelEnabled: true, bevelSize: .035,
    bevelThickness: .14, bevelSegments: 2, curveSegments: 7 }).rotateX(-Math.PI / 2);
  site.part(hull, x, -.48, z, 9.6, 1.14, 3.8, 0x374b51);
  site.part(hull, x, .77, z, 9.82, .27, 3.99, 0xb85a3b);
  site.part(hull, x, 1.0, z, 9.03, .12, 3.5, 0xc3a980, timber);
  site.box(x + .8, 1.81, z, 2.43, 1.46, 2.13, offWhite, metal);
  site.box(x + .8, 2.61, z, 2.75, .23, 2.39, red, metal);
  site.box(x + 2.02, 2.01, z, .055, .63, 1.72, glass);
  for (const side of [-1, 1]) {
    site.box(x + .79, 2.05, z + side * 1.07, 1.7, .58, .06, glass);
    site.box(x + .8, 2.05, z + side * 1.11, .07, .63, .04, offWhite, detail);
    site.box(x - 3.65, 1.33, z + side * 1.29, 1.2, .31, .14, steel, metal);
  }
  site.post(x + .31, 3.03, z, .035, .88, graphite);
  site.box(x + .31, 3.37, z, .39, .075, .07, offWhite, detail);
  site.box(x - 2.1, 1.38, z + .37, 1.49, .49, .87, steel, metal);
  const shoreZ = z - 2.48;
  for (const sign of [-1, 1]) {
    const shoreX = x + sign * 3.75, boatX = x + sign * 4.22;
    site.post(shoreX, dockY + .21, shoreZ, .13, .42, graphite, metal);
    site.box(shoreX, dockY + .42, shoreZ, .48, .085, .19, graphite, metal);
    site.beam([shoreX, dockY + .53, shoreZ], [boatX, 1.48, z - 1.57], .055, bronze, detail, true);
  }
}

function cargoStation(x, y, z) {
  site.box(x, y + .07, z, 4.8, .18, 2.9, bronze, timber);
  for (const dx of [-1.83, 0, 1.83]) site.box(x + dx, y + .15, z, .14, .09, 2.89, stone, detail);
  site.box(x - .94, y + .54, z + .43, 1.78, .83, 1.26, 0x4f6b70, metal);
  site.box(x - .94, y + 1.02, z + .43, 1.87, .16, 1.34, steel);
  for (const dx of [-.48,.48]) site.box(x - .94 + dx, y + .7, z + 1.079, .13, .26, .05, gold, detail);
  site.solidBox(x - .94, y + .54, z + .43, 1.78, .83, 1.26, '撞击港务储运箱');
  ring(x + 1.08, y + .64, z + .26, .52, .84, bronze, { roll: Math.PI / 2 });
  for (const dx of [-.41,.41]) {
    ring(x + 1.08 + dx, y + .64, z + .26, .59, .13, steel, { roll: Math.PI / 2 });
  }
  crate(site, x - .06, y + .12, z - .74, .63, 0x9c795c);
}

function bridgeDeck(profiles, pierEdge) {
  const positions = [], tints = [], uv = [];
  const startZ = profiles[0][0], bottom = .65;
  const lanes = [-3.4, -2.8, -2.66, 2.66, 2.8, 3.4];
  const paint = new T.Color();
  function quad(a, b, c, d, color) {
    paint.setHex(color);
    for (const [point, u, v] of [[a, 0, 0], [b, 0, 1], [c, 1, 1], [a, 0, 0], [c, 1, 1], [d, 1, 0]]) {
      positions.push(point[0], point[1], point[2] - startZ);
      tints.push(paint.r, paint.g, paint.b);
      uv.push(u, v);
    }
  }
  for (let i = 1; i < profiles.length; i++) {
    const [z, y] = profiles[i - 1], [lastZ, lastY] = profiles[i];
    const endZ = Math.min(lastZ, pierEdge);
    const rise = (lastY - y) / (lastZ - z);
    const stations = [z];
    for (let joint = 1; joint < 5; joint++) {
      const line = z + (endZ - z) * joint / 5;
      stations.push(line - .065, line + .065);
    }
    stations.push(endZ);
    for (let row = 1; row < stations.length; row++) {
      const a = stations[row - 1], b = stations[row];
      const low = y + (a - z) * rise, high = y + (b - z) * rise;
      for (let lane = 1; lane < lanes.length; lane++) {
        const left = lanes[lane - 1], right = lanes[lane];
        const safetyBand = lane === 2 || lane === 4;
        const jointBand = row % 2 === 0 && lane === 3;
        const color = safetyBand ? gold : (jointBand ? 0x788481 : 0x535959);
        quad([left, low, a], [left, high, b], [right, high, b], [right, low, a], color);
      }
    }
    const endY = y + (endZ - z) * rise, left = lanes[0], right = lanes.at(-1);
    quad([left, y - bottom, z], [left, endY - bottom, endZ], [left, endY, endZ], [left, y, z], 0x535959);
    quad([right, y, z], [right, endY, endZ], [right, endY - bottom, endZ], [right, y - bottom, z], 0x535959);
    quad([right, y - bottom, z], [right, endY - bottom, endZ], [left, endY - bottom, endZ], [left, y - bottom, z], 0x414a4b);
    if (i === 1) quad([right, y, z], [right, y - bottom, z], [left, y - bottom, z], [left, y, z], 0x535959);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new T.Float32BufferAttribute(tints, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function harborDeck() {
  const x = site.x + 3, pierZ = site.z + 87, y = 2.75;
  const profiles = observatoryHarborProfile(footing);
  // Adjacent color bands share the deck surface instead of stacking geometry over it.
  site.part(bridgeDeck(profiles, pierZ - 8.3 / 2), x, 0, profiles[0][0], 1, 1, 1, 0xffffff, metal);
  for (let i = 1; i < profiles.length; i++) {
    const start = profiles[i - 1], end = profiles[i];
    const [startZ, startY] = start, [endZ, endY] = end;
    const run = endZ - startZ, rise = endY - startY;
    for (const sign of [-1, 1]) {
      site.beam([x + sign * 3.32, startY - .26, startZ],
        [x + sign * 3.32, endY - .26, endZ], .25, steel, metal);
    }
    const samples = Math.ceil(run / .6);
    for (let sample = 0; sample < samples; sample++) {
      const t = (sample + .5) / samples;
      site.floor(x, startY + rise * t, startZ + run * t, 6.8, run / samples + .03);
    }
    handrails(x, start, end, 6.1);
    for (const sign of [-1, 1]) {
      const side = x + sign * 3.12;
      concretePier(side, startY - .66, startZ, 1, stone);
      site.beam([side, startY - .63, startZ], [side, endY - 2.78, endZ], .24, steel);
      site.beam([side, startY - 2.78, startZ], [side, endY - .63, endZ], .24, steel);
    }
  }
  slab(x, y, pierZ, 24, 8.3, stone, null, 1.05);
  for (const side of [-1, 1]) {
    for (const dx of [-10.7, -4.3, 4.3, 10.7]) concretePier(x + dx, y - .95, pierZ + side * 3.12, 1.45);
    site.box(x + side * 8.2, y + .28, pierZ + 3.05, 6.1, .56, .34, graphite);
    site.post(x + side * 10.1, y + .74, pierZ + 3.07, .29, 1.35, steel);
    for (let i = 0; i < 3; i++) {
      site.box(x + side * (7.2 + i * 1.65), y + .63, pierZ + 2.94, .23, .29, .2, 0xcdb36c, detail);
    }
  }
  const gx = x - 8.2, gz = pierZ - .65;
  for (const side of [-1, 1]) {
    site.box(gx + side * 1.58, y + 2.45, gz, .29, 4.9, .32, red, metal);
    site.beam([gx + side * 1.58, y + .18, gz - 1.13], [gx + side * 1.58, y + 3.81, gz], .21, steel);
  }
  site.box(gx, y + 4.91, gz, 4.82, .48, .76, red, metal);
  site.box(gx, y + 4.63, gz, 4.75, .12, .81, graphite, metal);
  site.box(gx + .18, y + 4.52, gz, .68, .31, .69, gold, metal);
  site.beam([gx + .14, y + 4.62, gz], [gx + .14, y + 2.18, gz], .07, graphite, detail);
  site.box(gx + .14, y + 2.02, gz, .27, .39, .28, graphite, detail);
  cargoStation(x - 8.3, y, pierZ - 2.24);
  cargoStation(x + 8.1, y, pierZ - .27);
  for (const dx of [-10.15, -.95, 7.65]) berthBollard(x + dx, y, pierZ + 3.56);
  for (const dx of [-10.9, 10.5]) {
    dockLight(x + dx, y, pierZ - 2.97);
    site.box(x + dx, y + .23, pierZ + 3.9, .65, .54, .25, graphite, metal);
  }
  const safetyX = x + 6, safetyZ = pierZ + 2.54;
  site.box(safetyX, y + .86, safetyZ, .18, 1.72, .22, steel);
  site.part(lifeRing, safetyX, y + 1.17, safetyZ + .18, 1, 1, 1, red);
  for (const side of [-1, 1]) {
    site.box(safetyX + side * .27, y + 1.36, safetyZ + .22, .12, .13, .11, offWhite, detail);
  }
  const markerX = x + 4.17, markerZ = pierZ - 1.64;
  for (const dx of [-.68, .68]) site.box(markerX + dx, y + .81, markerZ, .11, 1.62, .13, graphite, metal);
  site.box(markerX, y + 1.4, markerZ, 1.63, .76, .18, red, metal);
  paintSign('PIER 1', markerX, y + 1.4, markerZ + .107, .054);
  for (let i = 0; i < 7; i++) {
    site.box(x - 4.65 + i * 1.57, y + .018, pierZ + 3.17, .93, .036, .14, gold, { yaw: -.38 });
  }
  serviceBoat(x - 5, pierZ + 6.1, y);
}

mainBuilding();
visitorCenter();
maintenance();
shorelineTrail();
harborDeck();
for (const { x, y, z, radius, width, height, depth, pitch, label } of observatoryCover(footing)) {
  const solid = radius
    ? site.solid(cylinder, x, y, z, radius, height, radius, label)
    : site.solidBox(x, y, z, width, height, depth, label, pitch);
  solid.userData.clubWeaponCover = true;
}
