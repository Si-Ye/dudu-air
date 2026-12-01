import { wrap } from '../core/math.js';
import * as T from 'three';

const mapWidth = 1440,
  mapDepth = 960;

const regions = [
  {
    name: '海风港湾',
    x: 0,
    z: 0,
    sky: 0x69b7d7,
    haze: 0xc8e1dd,
    water: 0x82c3c2,
    sun: 0xffecd4,
    bands: [0xead6ac, 0x95ae83, 0x5d896b, 0x65796f, 0xaeaea0],
  },
  {
    name: '椰影环礁',
    x: 310,
    z: 14,
    sky: 0x45bade,
    haze: 0xc2e6d8,
    water: 0x55c8bc,
    sun: 0xffe8c5,
    bands: [0xffe4b1, 0xb6c77d, 0x4c9968, 0x527a53, 0x7e9f77],
  },
  {
    name: '霜杉峡湾',
    x: 586,
    z: -174,
    sky: 0x729bbf,
    haze: 0xc2d4df,
    water: 0x6795ab,
    sun: 0xdbeaf9,
    bands: [0xa0adab, 0x79958a, 0x577369, 0x7c8894, 0xf3f4eb],
  },
  {
    name: '赭岩海峡',
    x: -322,
    z: 47,
    sky: 0x9eb6ce,
    haze: 0xf0d5ad,
    water: 0x91b2ae,
    sun: 0xffdbb3,
    bands: [0xe6c38c, 0xdba873, 0xc98358, 0xb26b4c, 0xe3b985],
  },
];

const worldDelta = (n, p) => wrap(n + p / 2, p) - p / 2;

const palettes = regions.map((r) => r.bands.map((c) => new T.Color(c)));

const regionPaint = regions.map((r) =>
  ['sky', 'haze', 'water', 'sun'].map((k) => new T.Color(r[k])),
);

const colorsNow = Array.from(
    {
      length: 4,
    },
    () => new T.Color(),
  ),
  regionWeights = new Float32Array(4);

export { colorsNow, mapDepth, mapWidth, palettes, regionPaint, regionWeights, regions, worldDelta };
