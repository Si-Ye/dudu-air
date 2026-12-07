import { scene } from '../core/renderer.js';
import * as T from 'three';
import { geometry, group, mat, mesh } from '../core/geometry.js';
import { palettes } from './regions.js';
import { skyShader, skyUniforms } from './daylight-sky.js';
import { createSea } from './water.js';
import { clamp } from '../core/math.js';
import { createIslandSurface, ISLAND_SPECS } from '../club/shared/terrain.js';
import { AIRPORT } from '../club/shared/airport.js';
import { meadowDistance } from '../club/shared/observatory.js';
import { terrainMaterial } from './materials.js';
import { addTrees } from './trees.js';
import { makeAirport } from './airport.js';

// Coastal terrain, water and clouds are procedurally built in world space.
scene.fog = new T.FogExp2(0xc8e1dd, 0.0031);

const sky = mesh(
  scene,
  new T.SphereGeometry(1000, 32, 24),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: { ...skyUniforms, flightLighting:{value:0} },
    vertexShader: `
varying vec3 direction;
void main() {
  direction = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`,
    fragmentShader: `
varying vec3 direction;
uniform float flightLighting;
${skyShader}
void main() {
  vec3 color = daylightSky(normalize(direction), cameraPosition, flightLighting, 1.);
  gl_FragColor = vec4(color, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
  }),
);

const sea = createSea(scene, sky);

// Preserve the original seed at the first island so trees and rocks stay in place.
let rng = 2636351409;

function random() {
  rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
  return rng / 4294967296;
}

const landforms = [],
  pi2 = Math.PI * 2;
const landMaterials = palettes.map((_, biome) => terrainMaterial(biome));
const distantLandMaterial = mat(0xffffff, { vertexColors: true, side: T.DoubleSide, metalness: 0, roughness: 0.99 });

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
  [-711, -383, -618, -322], [-674, -323, -643, -272],
  [AIRPORT.x - 140, AIRPORT.z - 14, AIRPORT.x + 140, AIRPORT.z + 13],
  [AIRPORT.x - 120, AIRPORT.z + 8, AIRPORT.x + 120, AIRPORT.z + 25],
  [AIRPORT.x - 58, AIRPORT.z + 22, AIRPORT.x + 59, AIRPORT.z + 56],
];

function clearOfBuildings(x, z, margin = 0) {
  return meadowDistance(x, z) > margin + 2 && !buildingPlots.some(([left, back, right, front]) =>
    x >= left - margin && x <= right + margin && z >= back - margin && z <= front + margin);
}

const treeSpecies = ['broadleaf', 'palm', 'spruce', 'juniper', 'juniper'];
const shorelineMaterial = new T.MeshBasicMaterial({
  vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide,
  forceSinglePass: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
});
shorelineMaterial.onBeforeCompile = shader => {
  shader.vertexShader = 'varying vec3 coastPosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
    #include <project_vertex>
    coastPosition = (modelMatrix * vec4(transformed, 1.)).xyz;
  `);
  shader.fragmentShader = 'varying vec3 coastPosition;\n' + shader.fragmentShader;
  shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
    #include <color_fragment>
    diffuseColor.a *= 1. - smoothstep(68., 155., distance(cameraPosition, coastPosition));
  `);
};
const surfBands = [
  [0, 0xa5dacf, .66], [.85, 0xe0eee0, .88], [2.2, 0x63b9b4, .53], [5.5, 0x3f9eaa, 0],
];

const reefBands = [
  [0, 0x9be4d1, .90], [2.5, 0x8ee4cd, .94], [7.5, 0x62d5bd, .90],
  [13.5, 0x41afba, .64], [19.2, 0x237c92, 0],
];

function addShoreline(root, edge, seed, biome) {
  const bands = biome === 1 ? reefBands : surfBands;
  const positions = [], indices = [], colors = [];
  for (const [ring, [distance, hex, alpha]] of bands.entries()) {
    const color = new T.Color(hex);
    for (const [index, [x, z]] of edge.entries()) {
      const wave = .83 + .17 * Math.cos(index * .28 + seed);
      const scale = 1 + distance * wave / Math.hypot(x, z);
      positions.push(x * scale, .035, z * scale);
      colors.push(color.r, color.g, color.b, alpha * wave);
      if (!ring) continue;
      const low = (ring - 1) * edge.length;
      const a = low + index, b = low + (index + 1) % edge.length;
      indices.push(a, b, b + edge.length, a, b + edge.length, a + edge.length);
    }
  }
  const ribbon = geometry(positions, indices);
  ribbon.setAttribute('color', new T.Float32BufferAttribute(colors, 4));
  const shoreline = mesh(root, ribbon, shorelineMaterial);
  shoreline.name = '浅滩水线';
}

function makeIsland(x, z, rx, rz, h, biome, seed) {
  const root = group(scene);
  root.position.set(x, 0, z);
  const { cols, rows, edge, heightAt, samples } = createIslandSurface(rx, rz, h, biome, seed);
  const positions = [], indices = [], colors = [], surfaceLevels = [];
  const ramp = palettes[biome],
    paint = new T.Color();
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j < cols; j++) {
      const [xx, y, zz, n, fine] = samples[i * cols + j];
      const u = xx / rx;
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
  // Close the gap below the beach lip. Both LODs meet the sea on the exact same polyline.
  const shore = rows * cols, skirt = positions.length / 3, skirtIndices = [];
  for (const [j,[x,z]] of edge.entries()) {
    const color = (shore+j)*3, next = (j+1)%cols;
    positions.push(x,positions[color+1],z, x,-.45,z);
    for(let i=0;i<2;i++) {
      colors.push(colors[color],colors[color+1],colors[color+2]);
      surfaceLevels.push(0);
    }
    const a=skirt+2*j, b=skirt+2*next;
    skirtIndices.push(a,b,a+1,b,b+1,a+1);
  }
  indices.push(...skirtIndices);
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
      if (i === rows) {
        coarseIndex.push(k,next,next+outer);
        for (let s=0;s<4;s++) coarseIndex.push(k,shore+(j+s+1)%cols,shore+(j+s)%cols);
      } else coarseIndex.push(k, next + outer, k + outer, k, next, next + outer);
    }
  coarseIndex.push(...skirtIndices);
  coarse.setIndex(coarseIndex);
  geo.computeBoundingSphere();
  coarse.boundingSphere = geo.boundingSphere.clone();
  land.userData = {
    near: geo,
    far: coarse,
    nearMaterial: land.material,
  };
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
  addShoreline(root, edge, seed, biome);
  scatterRocks(root, rocks.filter(([xx, , zz]) => clearOfBuildings(x + xx, z + zz)));
  addTrees(root, treeSpecies[biome], trees.filter(([xx, , zz, scale]) =>
    clearOfBuildings(x + xx, z + zz, .44 * scale)));
  if (seed === AIRPORT.seed) root.userData.updateAirport = makeAirport(root);
  landforms.push(root);
  return root;
}

const islands = ISLAND_SPECS.map(spec => makeIsland(...spec));
const [, rock, tropicalPort, fjordPort, mesaPort] = islands;

export {
  distantLandMaterial,
  fjordPort,
  landforms,
  mesaPort,
  random,
  rock,
  sea,
  sky,
  stoneGeo,
  tropicalPort,
};
