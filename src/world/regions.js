import * as T from 'three';
import { MAP_WIDTH as mapWidth, MAP_DEPTH as mapDepth, worldDelta } from '../club/shared/world.js';
import { OBSERVATORY } from '../club/shared/observatory.js';

const regions = [
  {
    name: '海风港湾',
    x: 0,
    z: 0,
    sky: 0x4e9cc8,
    haze: 0xa6cbd8,
    water: 0x2f778e,
    sun: 0xfff0d6,
    light: [0x78abc4, [0.88, 0.39, -0.27], 0.00195, 0.19],
    bands: [0xead6ac, 0x95ae83, 0x5d896b, 0x65796f, 0xaeaea0],
  },
  {
    name: '椰影环礁',
    x: 310,
    z: 14,
    sky: 0x389fcb,
    haze: 0xa1d4d8,
    water: 0x21878f,
    sun: 0xffedcd,
    light: [0x6cbabd, [0.67, 0.65, -0.36], 0.00185, 0.15],
    bands: [0xffe4b1, 0xb6c77d, 0x4c9968, 0x527a53, 0x7e9f77],
  },
  {
    name: '霜杉峡湾',
    x: 586,
    z: -174,
    sky: 0x597dae,
    haze: 0xa0b6cf,
    water: 0x3b5977,
    sun: 0xe0edff,
    light: [0x718eaf, [0.75, 0.42, -0.50], 0.00245, 0.1],
    bands: [0xa0adab, 0x79958a, 0x577369, 0x7c8894, 0xf3f4eb],
  },
  {
    name: '赭岩海峡',
    x: -322,
    z: 47,
    sky: 0x727eab,
    haze: 0xd0a992,
    water: 0x4a667a,
    sun: 0xffbf78,
    light: [0x806f94, [-0.73, 0.2, 0.65], 0.00205, 0.42],
    bands: [0xe6c38c, 0xdba873, 0xc98358, 0xb26b4c, 0xe3b985],
  },
  {
    ...OBSERVATORY,
    sky: 0x446eaa,
    haze: 0xadbacd,
    water: 0x2b5873,
    sun: 0xffe3af,
    light: [0x728bb4, [0.55, 0.44, 0.71], 0.00180, 0.22],
    bands: [0xbac1ad, 0x839d84, 0x5f7e72, 0x647680, 0xa9b5bc],
  },
];

const palettes = regions.map((r) => r.bands.map((c) => new T.Color(c)));

const regionPaint = regions.map(r =>
  [r.sky, r.haze, r.water, r.sun, r.light[0]].map(hex => new T.Color(hex)),
);

const colorsNow = regionPaint[0].map(color => color.clone());
// V13's four retained palettes plus a matching pale northern coast for the newer region.
const classicPaint = [
  [0x69b7d7,0xc8e1dd,0x82c3c2,0xffecd4],
  [0x45bade,0xc2e6d8,0x55c8bc,0xffe8c5],
  [0x729bbf,0xc2d4df,0x6795ab,0xdbeaf9],
  [0x9eb6ce,0xf0d5ad,0x91b2ae,0xffdbb3],
  [0x81a8c8,0xc9dae0,0x78aab1,0xffefd9],
].map(palette=>palette.map(hex=>new T.Color(hex)));
export const classicColors = classicPaint[0].map(color=>color.clone());
const regionWeights = new Float64Array(regions.length);
const lightDirections = regions.map(({ light }) => new T.Vector3(...light[1]).normalize());
const daylight = {
  direction: { value: lightDirections[0].clone() },
  glow: { value: regions[0].light[3] },
};
let fogDensity = regions[0].light[2];

function blendClimate(p) {
  let closest = 0, sum = 0, best = Infinity;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    const dx = worldDelta(r.x - p.x, mapWidth), dz = worldDelta(r.z - p.z, mapDepth);
    const distance = dx * dx + dz * dz;
    if (distance < best) {
      best = distance;
      closest = i;
    }
    regionWeights[i] = 1 / (1 + distance / 7000) ** 3;
    sum += regionWeights[i];
  }

  for (const color of colorsNow) color.setRGB(0, 0, 0);
  for (const color of classicColors) color.setRGB(0, 0, 0);
  const direction = daylight.direction.value.set(0, 0, 0);
  daylight.glow.value = fogDensity = 0;
  for (let i = 0; i < regions.length; i++) {
    const w = regionWeights[i] / sum;
    const { light } = regions[i];
    for (let k = 0; k < colorsNow.length; k++) {
      const c = colorsNow[k], b = regionPaint[i][k];
      c.r += w * b.r;
      c.g += w * b.g;
      c.b += w * b.b;
    }
    direction.addScaledVector(lightDirections[i], w);
    for (let k=0;k<classicColors.length;k++) {
      const tint=classicPaint[i][k], result=classicColors[k];
      result.r+=w*tint.r;
      result.g+=w*tint.g;
      result.b+=w*tint.b;
    }
    fogDensity += light[2] * w;
    daylight.glow.value += light[3] * w;
  }
  direction.normalize();
  return closest;
}

export { blendClimate, colorsNow, daylight, fogDensity, mapDepth, mapWidth, palettes, regions, worldDelta };
