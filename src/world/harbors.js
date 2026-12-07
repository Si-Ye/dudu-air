import { geometry, group, mat, mesh, oval } from '../core/geometry.js';
import { bake, block, pole } from '../core/mesh-batching.js';
import * as T from 'three';
import { TAU, V, angle, clamp } from '../core/math.js';
import { clothWind, windAt } from './wind.js';
import {
  distantLandMaterial,
  fjordPort,
  landforms,
  mesaPort,
  random,
  rock,
  stoneGeo,
  tropicalPort,
} from './terrain.js';
import { scene } from '../core/renderer.js';
import { mapDepth, mapWidth, worldDelta } from './regions.js';
import { placeLandmarks } from './landmarks.js';
import { placeTrees } from './trees.js';

const fabrics = [];

function makeFlag(d, s) {
  const node = group(d);
  node.position.set(-0.94, 3.45, 9.72);
  node.name = '港口风旗';
  pole(d, -0.94, 2.22, 9.72, 0.049, 2.7, 0x806f54);
  const verts = [],
    indices = [],
    colors = [];
  for (let j = 0; j <= 4; j++)
    for (let i = 0; i <= 12; i++) {
      verts.push((i / 12) * 1.43, (-j / 4) * 0.55, 0);
      const col = new T.Color(i < 4 ? 0xf8df9c : 0xc64e39);
      colors.push(col.r, col.g, col.b);
      if (i && j) {
        const k = j * 13 + i;
        indices.push(k - 14, k - 13, k, k - 14, k, k - 1);
      }
    }
  const geom = geometry(verts, indices);
  geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const panel = mesh(
    node,
    geom,
    new T.MeshBasicMaterial({
      side: T.DoubleSide,
      vertexColors: true,
    }),
  );
  panel.frustumCulled = false;
  fabrics.push({
    kind: 'flag',
    root: node,
    panel,
    site: d.parent,
    local: V(node.position.x * s, 3.45 * s, d.position.z + node.position.z * s),
  });
}

function sailingRig(g, deck) {
  const rigging = group(g);
  rigging.name = '迎风船帆';
  rigging.position.set(0.3, deck + 0.34, 0);
  const pos = [],
    idx = [],
    colors = [],
    n = 10;
  for (let j = 0; j <= n; j++)
    for (let i = 0; i <= n; i++) {
      const h = j / n,
        v = i / n,
        x = -1.92 * (1 - h) * v;
      pos.push(x, 3.55 * h, 0);
      const c = new T.Color(j === 2 ? 0xd99864 : 0xffe9b5);
      colors.push(c.r, c.g, c.b);
      if (j && i) {
        let k = j * (n + 1) + i;
        idx.push(k - n - 2, k - 1, k, k - n - 2, k, k - n - 1);
      }
    }
  const geom = geometry(pos, idx);
  geom.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  const panel = mesh(
    rigging,
    geom,
    new T.MeshBasicMaterial({
      vertexColors: true,
      side: T.DoubleSide,
    }),
  );
  panel.frustumCulled = false;
  fabrics.push({
    kind: 'sail',
    root: rigging,
    panel,
    site: g,
  });
}

function fabricWeather(time, dt) {
  for (const f of fabrics) {
    const flag = f.kind === 'flag',
      pos = f.site.position,
      px = pos.x + (flag ? f.local.x : 0),
      pz = pos.z + (flag ? f.local.z : 0);
    windAt(px, flag ? f.local.y : 2, pz, time, clothWind);
    const attr = f.panel.geometry.attributes.position;
    if (flag) {
      f.root.rotation.y = -Math.atan2(clothWind.z, clothWind.x);
      const strength = clothWind.length();
      for (let j = 0; j <= 4; j++)
        for (let i = 0; i <= 12; i++) {
          const u = i / 12,
            k = j * 13 + i,
            wave = Math.sin(time * (4 + strength) - u * 8 + px * 0.017);
          attr.setXYZ(
            k,
            1.43 * u,
            -j * 0.1375 - (0.12 * u) / (0.4 + strength) + 0.035 * u * wave,
            0.14 * u * wave,
          );
        }
    } else {
      clothWind.sub(f.site.userData.boatVelocity);
      const yaw = f.site.rotation.y,
        side = clothWind.x * Math.sin(yaw) + clothWind.z * Math.cos(yaw),
        along = clothWind.x * Math.cos(yaw) - clothWind.z * Math.sin(yaw);
      const trim = clamp(Math.atan2(side, Math.abs(along) + 0.24), -1.04, 1.04);
      f.root.rotation.y += angle(trim - f.root.rotation.y) * (1 - Math.exp(-dt * 3.8));
      const fullness = clamp(side * 0.55, -0.52, 0.52);
      for (let j = 0; j <= 10; j++)
        for (let i = 0; i <= 10; i++) {
          const h = j / 10,
            u = i / 10;
          attr.setZ(
            j * 11 + i,
            (1 - h) * Math.sin(Math.PI * u) * (fullness + 0.023 * Math.sin(time * 3 - u * 6)),
          );
        }
    }
    attr.needsUpdate = true;
  }
}

const piers = [],
  fleet = [];

function dock(isle, scale) {
  const { heightAt } = isle.userData;
  let shore = 0.2;
  while (heightAt(0, shore) > 0) shore += 0.25;
  const d = group(isle),
    s = scale;
  d.name = '木栈码头';
  d.position.z = shore - 3 * s;
  d.scale.setScalar(s);
  for (let i = 0; i < 32; i++)
    block(d, 0, 0.74, (i + 0.5) * 0.41, 2.18, 0.18, 0.385, i % 3 === 0 ? 0xa57f58 : 0xbc9569);
  for (let i = 0; i < 8; i++)
    for (const sign of [-1, 1]) {
      pole(d, sign * 1.04, 0.16, i * 1.75, 0.105, 1.9, 0x74604b);
      if (i % 3 === 0) oval(d, sign * 1.18, 0.47, i * 1.75, 0.11, 0.25, 0.23, 0x3d5659);
    }
  for (let i = 0; i < 19; i++)
    block(d, (i - 9) * 0.39, 0.74, 13.2, 0.37, 0.18, 2.25, i % 3 ? 0xb49169 : 0xa17f5a);
  for (const side of [-1, 1])
    for (let i = 0; i < 3; i++) pole(d, side * (1.3 + i * 1.03), 0.15, 13.8, 0.12, 1.9, 0x80694b);
  block(d, -0.49, 1.16, 3.6, 0.72, 0.68, 0.8, 0xb48751);
  block(d, -0.44, 1.3, 4.55, 0.56, 0.94, 0.64, 0x657e78);
  pole(d, 0.86, 1.92, 6, 0.1, 2.4, 0x656b60);
  oval(d, 0.86, 3.17, 6, 0.23, 0.21, 0.23, 0xffdf98);
  // A boathouse stands on piles just inland of the gangway.
  const house = group(d);
  const localX = 3.35,
    localZ = -2.7,
    base = heightAt(localX * s, d.position.z + localZ * s) / s + 0.28;
  for (const dx of [-1.18, 1.18])
    for (const dz of [-1.05, 1.05])
      pole(house, localX + dx, base - 0.66, localZ + dz, 0.12, 1.46, 0x745c46);
  block(house, localX, base, localZ, 3, 0.22, 2.75, 0x8b7155);
  block(house, localX, base + 0.79, localZ, 2.72, 1.53, 2.44, 0xe3cea1);
  for (const side of [-1, 1]) {
    const roof = block(
      house,
      localX + side * 0.79,
      base + 1.8,
      localZ,
      1.76,
      0.13,
      2.87,
      isle.userData.biome === 2 ? 0x6d858b : 0xb75e46,
    );
    roof.rotation.z = -side * 0.31;
  }
  block(house, localX - 0.44, base + 0.62, localZ + 1.24, 0.69, 1.1, 0.06, 0x5b7771);
  block(house, localX + 0.67, base + 0.94, localZ + 1.24, 0.62, 0.52, 0.06, 0x577277);
  const boathouse = bake(house);
  boathouse.name = '岸边船屋';
  boathouse.userData.breakable = true;
  for (const [xx, zz] of [
    [-5.4, 10.2],
    [4.9, 19.1],
  ]) {
    oval(d, xx, 0.16, zz, 0.31, 0.38, 0.31, 0xba563a);
    pole(d, xx, 0.6, zz, 0.045, 0.64, 0xf3e7c5);
  }
  bake(d);
  makeFlag(d, s);
  piers.push({
    d,
    isle,
    s,
    start: d.position.z,
  });
  isle.userData.rz += 18 * s;
  return d;
}

dock(rock, 0.88);

dock(tropicalPort, 1.14);

dock(fjordPort, 0.91);

dock(mesaPort, 0.86);

function hullShape(g, len, beam, height, color, deck) {
  const v = [],
    idx = [],
    stations = [
      [-0.5, 0.61],
      [-0.4, 0.91],
      [0, 1],
      [0.3, 0.83],
      [0.47, 0.33],
      [0.52, 0.012],
    ];
  for (const [u, w] of stations) {
    for (const [width, y] of [
      [-1, 0.68],
      [-0.86, 0.18],
      [-0.41, -0.28],
      [0.41, -0.28],
      [0.86, 0.18],
      [1, 0.68],
    ])
      v.push(u * len, y * height + Math.abs(u) ** 3 * 0.65 * height, width * w * beam * 0.5);
  }
  for (let i = 1; i < stations.length; i++)
    for (let j = 0; j < 5; j++) {
      const k = (i - 1) * 6 + j;
      idx.push(k, k + 1, k + 6, k + 1, k + 7, k + 6);
    }
  idx.push(0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5);
  const h = mesh(g, geometry(v, idx), color);
  h.material.side = T.DoubleSide;
  const top = [];
  for (let i = 1; i < stations.length; i++) {
    const k = (i - 1) * 6;
    top.push(k, k + 6, k + 5, k + 5, k + 6, k + 11);
  }
  mesh(g, geometry(v, top), deck);
}

function boat(x, z, kind, yaw, travel) {
  const g = group(scene);
  g.name = ['小帆船', '近海渔船', '集装箱轮船'][kind];
  const len = [4.8, 6.3, 20][kind],
    width = [1.48, 2.0, 4.5][kind],
    h = [0.68, 1.0, 2.15][kind],
    deck = h * 0.68;
  hullShape(g, len, width, h, [0xefe1b6, 0x306d75, 0x344f5a][kind], 0xc4ad86);
  if (kind === 0) {
    pole(g, 0.3, deck + 2, 0, 0.055, 4.1, 0x705b47);
    mesh(
      g,
      geometry([0.44, deck + 3.2, 0, 1.96, deck + 0.44, 0.09, 0.46, deck + 0.69, 0], [0, 1, 2]),
      0xca684a,
    );
    block(g, -0.65, deck + 0.23, 0, 0.91, 0.45, 0.76, 0xf2e3b7);
  }
  if (kind === 1) {
    block(g, -0.55, deck + 0.63, 0, 1.9, 1.22, 1.42, 0xf8e4b8);
    block(g, -0.55, deck + 1.34, 0, 2.15, 0.17, 1.64, 0xbc5844);
    for (const side of [-1, 1])
      for (let i = 0; i < 3; i++)
        block(g, -1.12 + i * 0.54, deck + 0.88, side * 0.72, 0.39, 0.38, 0.035, 0x365967);
    pole(g, 1.34, deck + 1.12, 0, 0.065, 2.24, 0x745f44);
    for (const sign of [-1, 1])
      for (let i = 0; i < 3; i++)
        oval(g, -2 + i * 1.12, deck - 0.15, sign * 0.96, 0.23, 0.22, 0.1, 0x344c51);
  }
  if (kind === 2) {
    block(g, -6.45, deck + 1.51, 0, 3.4, 3.02, 3.25, 0xf4e7cd);
    block(g, -6.25, deck + 3.15, 0, 4, 0.54, 3.72, 0xf9f2d9);
    for (const sign of [-1, 1])
      for (let i = 0; i < 6; i++)
        block(g, -7.85 + i * 0.57, deck + 3.19, sign * 1.87, 0.42, 0.23, 0.05, 0x385f6b);
    pole(g, -7.66, deck + 3.94, 0, 0.46, 1.26, 0xc16144);
    pole(g, -7.66, deck + 4.6, 0, 0.46, 0.18, 0x415860);
    for (let i = 0; i < 4; i++)
      for (let j = -1; j <= 1; j++)
        for (let k = 0; k < (i === 3 ? 1 : 2); k++)
          block(
            g,
            -3.25 + i * 2.62,
            deck + 0.43 + k * 0.91,
            j * 1.1,
            2.47,
            0.86,
            1.02,
            [0xab604a, 0x648e8c, 0xc89250, 0x738897][(i * 3 + j + 2 + k) % 4],
          );
  }
  const solid = bake(g);
  g.userData.boatVelocity = V();
  if (kind === 0) sailingRig(g, deck);
  g.rotation.y = yaw;
  const wake = group(g);
  wake.visible = travel > 0;
  for (const sign of [-1, 1])
    mesh(
      wake,
      geometry(
        [
          -len * 0.38,
          0.035,
          width * 0.43 * sign,
          -len * 1.2,
          0.035,
          width * 0.96 * sign,
          -len * 1.8,
          0.035,
          width * 1.3 * sign,
          -len * 0.49,
          0.035,
          width * 0.45 * sign,
        ],
        [0, 1, 3, 1, 2, 3],
      ),
      new T.MeshBasicMaterial({
        color: 0xe1efe2,
        transparent: true,
        opacity: 0.59,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    );
  fleet.push({
    g,
    x,
    z,
    len,
    yaw,
    travel,
    solid,
  });
  return g;
}

boat(-33, -34, 1, 0.32, 0);

boat(-44, -34, 0, -0.58, 0);

boat(22, -21, 2, 0.07, 17);

boat(40, 12, 0, 1.1, 6);

boat(292, 10, 0, 0.35, 12);

boat(236, -5, 1, 0.78, 6);

boat(550, -29, 2, -0.22, 21);

boat(-309, 63, 1, 1.1, 10);
boat(-690, -254, 1, 0.08, 0);
boat(-621, -246, 2, -.38, 16);
boat(-721, -231, 0, -.16, 13);

// Broken ice near the mouth of the fjord, and freestanding erosion pillars
// along the sandstone coast. Use fixed local coordinates so the coast and
// its landmarks repeat as a unit.
const outcrops = [];

function seaLandmark(x, z, type) {
  const g = group(scene);
  g.name = type === 'ice' ? '浮冰带' : '海蚀石柱';
  for (let i = 0; i < (type === 'ice' ? 26 : 7); i++) {
    const dx = (random() - 0.5) * (type === 'ice' ? 48 : 25),
      dz = (random() - 0.5) * (type === 'ice' ? 21 : 8);
    const r = type === 'ice' ? 1 + random() * 2.7 : 1.4 + random() * 1.9;
    const n = 8,
      pts = [],
      idx = [],
      colors = [],
      stages =
        type === 'ice'
          ? [
              [1, -0.4, 0x7daebc],
              [0.96, 0.36, 0xc2e0e3],
              [0.7, 0.65, 0xecf4ec],
              [0, 0.66, 0xeaf2ed],
            ]
          : [
              [1.07, 0, 0xbd865b],
              [0.97, 0.22, 0xa86848],
              [0.82, 0.42, 0xbb8059],
              [0.69, 0.63, 0xc79668],
              [0.66, 0.67, 0xb57652],
              [0.44, 0.91, 0xce9b70],
              [0.33, 1, 0xe1af80],
              [0, 1.02, 0xe4bb92],
            ];
    const h = type === 'ice' ? 0.52 + random() : r * (2.6 + random() * 2.2),
      jag = Array.from(
        {
          length: n,
        },
        () => 0.84 + random() * 0.3,
      );
    for (let j = 0; j < stages.length; j++)
      for (let k = 0; k < n; k++) {
        const [sz, y, tint] = stages[j],
          a = (TAU * k) / n + i,
          p = j * n + k,
          q = j * n + ((k + 1) % n),
          c = new T.Color(tint);
        pts.push(
          dx + r * sz * jag[k] * Math.cos(a) + 0.12 * y * r,
          y * h,
          dz + r * sz * 0.81 * jag[k] * Math.sin(a),
        );
        colors.push(c.r, c.g, c.b);
        if (j) idx.push(p - n, q, p, q - n, q, p - n);
      }
    const geo = geometry(pts, idx);
    geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
    mesh(
      g,
      geo,
      mat(0xffffff, {
        vertexColors: true,
        side: T.DoubleSide,
        roughness: 0.91,
      }),
    );
  }
  bake(g);
  outcrops.push({
    g,
    x,
    z,
  });
}

seaLandmark(598, -112, 'ice');

seaLandmark(532, -160, 'ice');

seaLandmark(-307, 45, 'stone');

function nearestCoord(origin, observer, period) {
  return observer + worldDelta(origin - observer, period);
}

function placeMap(anchor, time) {
  for (const g of landforms) {
    const d = g.userData;
    g.position.x = nearestCoord(d.x, anchor.x, mapWidth);
    g.position.z = nearestCoord(d.z, anchor.z, mapDepth);
    const land = g.children[0],
      dist = Math.hypot(g.position.x - anchor.x, g.position.z - anchor.z) - Math.max(d.rx, d.rz);
    const far = dist > (land.geometry === land.userData.far ? 226 : 250);
    land.geometry = far ? land.userData.far : land.userData.near;
    land.material = far ? distantLandMaterial : land.userData.nearMaterial;
    if (g.userData.far !== far) {
      for (const item of g.children)
        if (item.isInstancedMesh && item.geometry === stoneGeo)
          item.visible = !far;
      g.userData.far = far;
    }
    placeTrees(g, anchor);
    g.userData.updateAirport?.(anchor, time);
  }
  for (const l of outcrops) {
    l.g.position.set(
      nearestCoord(l.x, anchor.x, mapWidth),
      0,
      nearestCoord(l.z, anchor.z, mapDepth),
    );
  }
  for (const [i, b] of fleet.entries()) {
    const phase = time * 0.033 + i,
      path = b.travel * Math.sin(phase),
      cross = b.travel * 0.27 * Math.cos(phase);
    b.g.position.set(
      nearestCoord(b.x + Math.cos(b.yaw) * path + Math.sin(b.yaw) * cross, anchor.x, mapWidth),
      0.02 + 0.065 * Math.sin(time * 1.43 + i),
      nearestCoord(b.z - Math.sin(b.yaw) * path + Math.cos(b.yaw) * cross, anchor.z, mapDepth),
    );
    const vp = b.travel * 0.033 * Math.cos(phase),
      vs = -b.travel * 0.27 * 0.033 * Math.sin(phase);
    b.g.userData.boatVelocity.set(
      Math.cos(b.yaw) * vp + Math.sin(b.yaw) * vs,
      0,
      -Math.sin(b.yaw) * vp + Math.cos(b.yaw) * vs,
    );
    b.g.rotation.set(
      0.022 * Math.sin(time * 1.2 + i),
      b.yaw + (b.travel ? Math.atan2(0.27 * Math.sin(phase), Math.cos(phase)) : 0),
      0.009 * Math.cos(time * 1.15 + i),
      'YXZ',
    );
  }
  placeLandmarks(anchor);
}

export { fabricWeather, fleet, nearestCoord, outcrops, piers, placeMap };
