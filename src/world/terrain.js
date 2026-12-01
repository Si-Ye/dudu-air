import { scene } from '../core/renderer.js';
import * as T from 'three';
import { geometry, group, mat, mesh } from '../core/geometry.js';
import { palettes } from './regions.js';
import { clamp, wrap } from '../core/math.js';
import { terrainMaterial } from './materials.js';
import { addTrees } from './trees.js';

// Coastal terrain, water and clouds are procedurally built in world space.
scene.fog = new T.FogExp2(0xc8e1dd, 0.0031);

const sky = mesh(
  scene,
  new T.SphereGeometry(1000, 32, 24),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: {
      zen: {
        value: new T.Color(0x69b7d7),
      },
      low: {
        value: new T.Color(0xceeaed),
      },
      below: {
        value: new T.Color(0xa8d7d9),
      },
    },
    vertexShader:
      'varying vec3 dir;void main(){dir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:
      'uniform vec3 zen,low,below;varying vec3 dir;void main(){float h=normalize(dir).y;vec3 c=mix(low,zen,smoothstep(-.16,.31,h));c=mix(c,below,smoothstep(0.,.42,-h));gl_FragColor=vec4(c,1.);\n#include <colorspace_fragment>\n}',
  }),
);

const sea = mesh(
  scene,
  new T.PlaneGeometry(2600, 2600),
  new T.MeshBasicMaterial({
    color: 0x80bdc0,
  }),
);

sea.rotation.x = -Math.PI / 2;

let rng = 73561;

function random() {
  rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
  return rng / 4294967296;
}

const loops = [];

function repeat(m, x, period) {
  loops.push({
    m,
    x,
    period,
  });
  return m;
}

const waterPos = [],
  waterIdx = [];

for (let i = 0; i < 1350; i++) {
  const x = (random() - 0.5) * 520,
    z = (random() - 0.63) * 450,
    l = 1 + random() ** 2 * 7.5,
    w = 0.06 + random() * 0.22,
    k = waterPos.length / 3;
  waterPos.push(x - l, 0.03, z, x, 0.03, z - w, x + l, 0.03, z, x - 0.15, 0.03, z + w);
  waterIdx.push(k, k + 1, k + 2, k, k + 2, k + 3);
}

const surfGeo = geometry(waterPos, waterIdx),
  surfMat = new T.MeshBasicMaterial({
    color: 0xc9e2d6,
    side: T.DoubleSide,
    transparent: true,
    opacity: 0.65,
  });

for (let i = -1; i < 2; i++) {
  const m = mesh(scene, surfGeo, surfMat);
  repeat(m, i * 520, 1560);
}

const landforms = [],
  pi2 = Math.PI * 2;
const landMaterials = palettes.map((_, biome) => terrainMaterial(biome));
const distantLandMaterial = mat(0xffffff, { vertexColors: true, side: T.DoubleSide, metalness: 0, roughness: 0.99 });

function noise(x, z, seed) {
  const a = Math.floor(x),
    b = Math.floor(z);
  let u = x - a,
    v = z - b;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  function hash(i, j) {
    let h = Math.imul(i + seed, 374761393) + Math.imul(j, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  return T.MathUtils.lerp(
    T.MathUtils.lerp(hash(a, b), hash(a + 1, b), u),
    T.MathUtils.lerp(hash(a, b + 1), hash(a + 1, b + 1), u),
    v,
  );
}

const stoneGeo = new T.IcosahedronGeometry(1, 0),
  stoneMaterial = mat(0xffffff, {
    roughness: 0.99,
    metalness: 0,
  }),
  sceneryDummy = new T.Object3D();

function scatterRocks(g, items) {
  if (!items.length) return;
  const inst = new T.InstancedMesh(stoneGeo, stoneMaterial, items.length);
  items.forEach(([x, y, z, sx, sy, sz, turn, tint], i) => {
    sceneryDummy.position.set(x, y, z);
    sceneryDummy.rotation.set(0, turn, 0, 'YXZ');
    sceneryDummy.scale.set(sx, sy, sz);
    sceneryDummy.updateMatrix();
    inst.setMatrixAt(i, sceneryDummy.matrix);
    inst.setColorAt(i, new T.Color(tint));
  });
  g.add(inst);
}

// Keep the village compounds and lookout platforms clear of random vegetation.
const buildingPlots = [
  [-38.8, -63.7, -33.2, -56.3], [-36.4, -50.8, -26.5, -45.5],
  [275.5, -14.6, 281.6, -10.1], [283.9, -20.3, 290.5, -14.7],
  [293.0, -14.8, 299.2, -9.5], [298.4, -10.5, 305.9, -6.2],
  [538.8, -103, 547.2, -97.2], [558.7, -98.9, 565.4, -93.5],
  [546.6, -91.8, 554.6, -86.8],
  [-352.1, 15.0, -347.0, 20.3], [-340.8, 14, -334.8, 23.6],
];

function clearOfBuildings(x, z, margin = 0) {
  return !buildingPlots.some(([left, back, right, front]) =>
    x >= left - margin && x <= right + margin && z >= back - margin && z <= front + margin);
}

const treeSpecies = ['broadleaf', 'palm', 'spruce', 'juniper'];

function makeIsland(x, z, rx, rz, h, biome, seed) {
  const root = group(scene);
  root.position.set(x, 0, z);
  const cols = 112,
    rows = 34,
    ring = cols,
    positions = [],
    indices = [],
    colors = [],
    surfaceLevels = [],
    heights = [],
    edge = [];
  const ramp = palettes[biome],
    paint = new T.Color();
  for (let j = 0; j < cols; j++) {
    const a = (j * pi2) / cols,
      f =
        1 +
        0.12 * Math.sin(3 * a + seed) +
        0.08 * Math.cos(5 * a - seed * 0.3) +
        0.037 * Math.cos(9 * a + seed);
    edge.push([rx * Math.cos(a) * f, rz * Math.sin(a) * f]);
  }
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j < cols; j++) {
      const t = i / rows,
        xx = t * edge[j][0],
        zz = t * edge[j][1],
        u = xx / rx,
        v = zz / rz;
      const n = noise(u * 3, v * 3, seed),
        fine = noise(u * 9, v * 9, seed + 1),
        fold = 0.25 * Math.sin(u * 4 + seed * 0.6) + 0.14 * Math.cos(3 * v + seed);
      const ridge = Math.exp(-((v - fold) ** 2) * 7),
        spur = Math.exp(-((u + 0.22 * Math.sin(5 * v + seed) - 0.19) ** 2) * 14);
      let relief = 0.24 + 0.44 * ridge + 0.31 * spur + 0.42 * (n - 0.38) + 0.17 * (fine - 0.45);
      if (biome === 3) {
        const cut = Math.abs(v - 0.32 * Math.sin(3.5 * u + seed));
        relief = (0.53 + 0.38 * n + 0.17 * spur) * (0.35 + 0.65 * Math.min(1, cut * 5));
      }
      const base = Math.max(0, 1 - t ** 1.85) ** (biome === 2 ? 0.9 : 1.48);
      let elevation = h * base * relief;
      if (biome === 3) elevation += 1.8 * Math.sin(elevation * 0.89) * Math.min(1, elevation / 7);
      const y = 0.055 + Math.max(0, elevation);
      heights.push(y);
      positions.push(xx, y, zz);
      const level = clamp(y / h + (fine - 0.5) * 0.13, 0, 0.999),
        stops = biome === 2 ? [0, 0.04, 0.2, 0.43, 0.65] : [0, 0.065, 0.22, 0.57, 0.9];
      surfaceLevels.push(level);
      let band = 1;
      while (band < 4 && level > stops[band]) band++;
      paint
        .copy(ramp[band - 1])
        .lerp(ramp[band], clamp((level - stops[band - 1]) / (stops[band] - stops[band - 1]), 0, 1));
      const variation =
        0.92 + 0.12 * n + 0.06 * fine + (biome === 3 ? 0.06 * Math.sin(y * 1.46 + u * 0.8) : 0);
      colors.push(paint.r * variation, paint.g * variation, paint.b * variation);
      if (i) {
        const k = (i - 1) * cols + j,
          next = (i - 1) * cols + ((j + 1) % cols);
        indices.push(k, next + cols, k + cols, k, next, next + cols);
      }
    }
  const geo = geometry(positions, indices);
  geo.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geo.setAttribute('surfaceLevel', new T.Float32BufferAttribute(surfaceLevels, 1));
  const land = mesh(root, geo, landMaterials[biome]);
  land.name = '山体';
  // Reuse the full-resolution positions, colours and normals in the distant mesh.
  const coarse = new T.BufferGeometry(),
    coarseIndex = [];
  for (const key of ['position', 'normal', 'color', 'surfaceLevel']) coarse.setAttribute(key, geo.attributes[key]);
  for (let i = 2; i <= rows; i += 2)
    for (let j = 0; j < cols; j += 4) {
      const k = (i - 2) * cols + j,
        next = (i - 2) * cols + ((j + 4) % cols),
        outer = 2 * cols;
      coarseIndex.push(k, next + outer, k + outer, k, next, next + outer);
    }
  coarse.setIndex(coarseIndex);
  geo.computeBoundingSphere();
  coarse.boundingSphere = geo.boundingSphere.clone();
  land.userData = {
    near: geo,
    far: coarse,
    nearMaterial: land.material,
  };
  function heightAt(px, pz) {
    const angle = wrap(Math.atan2(pz / rz, px / rx), pi2),
      j = Math.min(cols - 1, Math.floor((angle * cols) / pi2)),
      k = (j + 1) % cols,
      A = edge[j],
      B = edge[k],
      det = A[0] * B[1] - B[0] * A[1];
    const alpha = ((px * B[1] - pz * B[0]) * rows) / det,
      beta = ((pz * A[0] - px * A[1]) * rows) / det,
      n = Math.max(0, alpha + beta);
    if (n > rows) return 0;
    const i = Math.min(rows - 1, Math.floor(n)),
      f = n - i,
      l = i * ring,
      m = l + ring;
    if (!i || beta <= (i + 1) * f) {
      const w = beta / (i + 1);
      return (1 - f) * heights[l + j] + (f - w) * heights[m + j] + w * heights[m + k];
    }
    const w = (beta - (i + 1) * f) / i;
    return (1 - f - w) * heights[l + j] + w * heights[l + k] + f * heights[m + k];
  }
  root.userData = {
    x,
    z,
    rx: rx * 1.3 + 2,
    rz: rz * 1.3 + 2,
    heightAt,
    biome,
    outline: edge.filter((_, j) => j % 3 === 0),
  };
  const trees = [], rocks = [];
  for (let j = 0; j < Math.min(180, Math.ceil((rx * rz) / 28) + 24); j++) {
    const a = random() * pi2,
      t = Math.sqrt(random()) * 0.96,
      xx = t * rx * Math.cos(a),
      zz = t * rz * Math.sin(a),
      y = heightAt(xx, zz),
      scale = 0.64 + random() * 0.95;
    if (!y) continue;
    if (j % 5 === 0 || biome === 3 || (biome === 2 && y / h > 0.5)) {
      rocks.push([
        xx,
        y + 0.14 * scale,
        zz,
        scale * 1.4,
        scale * 0.65,
        scale,
        random() * 4,
        biome === 3 ? 0xb88562 : biome === 2 && y / h > 0.5 ? 0xc5cdce : 0x839284,
      ]);
      if (biome === 3 && j % 13 === 3 && y / h < .46) {
        const px = xx + Math.cos(a) * 2.8 * scale;
        const pz = zz + Math.sin(a) * 2.8 * scale;
        const py = heightAt(px, pz);
        if (py > .7 && Math.abs(y - py) < 1.8) trees.push([px, py, pz, scale, a + j, j]);
      }
      continue;
    }
    if (biome !== 1 || j % 3 === 0) trees.push([xx, y, zz, scale, a + j, j]);
  }
  scatterRocks(root, rocks.filter(([xx, , zz]) => clearOfBuildings(x + xx, z + zz)));
  addTrees(root, treeSpecies[biome], trees.filter(([xx, , zz, scale]) =>
    clearOfBuildings(x + xx, z + zz, .44 * scale)));
  landforms.push(root);
  return root;
}

const coastHill = makeIsland(97, -25, 36, 21, 43, 0, 13),
  rock = makeIsland(-39, -60, 20, 13, 9, 0, 10);

const tropicalPort = makeIsland(270, -40, 66, 37, 32, 1, 19),
  fjordPort = makeIsland(554, -123, 74, 38, 75, 2, 27),
  mesaPort = makeIsland(-324, -15, 82, 40, 55, 3, 39);

for (const spec of [
  [-67, -179, 95, 54, 53, 0, 8],
  [87, -171, 72, 53, 65, 0, 14],
  [22, 164, 63, 36, 34, 0, 17],
  [352, 68, 71, 31, 38, 1, 31],
  [340, -129, 65, 34, 43, 1, 28],
  [233, 63, 22, 17, 10, 1, 20],
  [385, 9, 20, 12, 11, 1, 91],
  [511, -248, 102, 61, 110, 2, 62],
  [648, -220, 90, 66, 144, 2, 47],
  [654, -58, 68, 33, 79, 2, 53],
  [-390, 108, 90, 45, 67, 3, 23],
  [-274, 147, 77, 38, 52, 3, 71],
  [-457, -77, 78, 51, 75, 3, 43],
  [101, 347, 74, 40, 57, 0, 51],
  [391, 327, 89, 46, 65, 1, 67],
  [-124, -361, 82, 40, 62, 3, 63],
  [-584, 258, 111, 64, 98, 2, 31],
])
  makeIsland(...spec);

// Surface paint is evaluated in world space so the sea can follow the aircraft.
sea.material = new T.ShaderMaterial({
  uniforms: {
    t: {
      value: 0,
    },
    localWater: {
      value: new T.Color(0x82c3c2),
    },
  },
  vertexShader:
    'varying vec3 w;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
  fragmentShader: `
varying vec3 w;uniform float t;uniform vec3 localWater;
void main(){float d=length(cameraPosition-w);float swell=.5+.5*sin(.052*w.x+.072*w.z+.34*t);float r=sin(w.z*1.05+.46*sin(w.x*.43+t*.6)+t*.98);float breakup=smoothstep(.32,.84,sin(w.x*.28+sin(w.z*.42))*.5+.5);float line=smoothstep(.96,1.,r)*breakup/(1.+.007*d);
vec3 c=localWater*(.88+.23*swell);c+=line*.13;c=mix(c,vec3(.59,.76,.73),smoothstep(70.,660.,d)*.85);gl_FragColor=vec4(c,1.);
#include <colorspace_fragment>
}`,
});

export {
  distantLandMaterial,
  fjordPort,
  landforms,
  loops,
  mesaPort,
  random,
  rock,
  sea,
  sky,
  stoneGeo,
  tropicalPort,
};
