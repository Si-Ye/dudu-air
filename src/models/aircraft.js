import { scene } from '../core/renderer.js';
import * as T from 'three';
import {
  brass,
  dark,
  geometry,
  group,
  ivory,
  loft,
  mat,
  mesh,
  navy,
  oval,
  pipe,
  plate,
  red,
} from '../core/geometry.js';

scene.add(new T.HemisphereLight(0xfff7e4, 0x9fc9cc, 2.2));

const sun = new T.DirectionalLight(0xffecd4, 2.6);

sun.position.set(30, 53, 33);

scene.add(sun);

const rig = group(scene),
  jet = group(rig);

const skin = [ivory, red, navy, dark, brass].map((c) => mat(c));

const fuselageStations = [
  [-4.22, 0.08, 0.31, 0.33],
  [-4.04, 0.08, 0.38, 0.4],
  [-3.84, 0.08, 0.39, 0.42],
  [-3.58, 0.07, 0.43, 0.48],
  [-2.75, 0.04, 0.5, 0.58],
  [-1.6, 0.02, 0.62, 0.7],
  [-0.6, 0.02, 0.69, 0.76],
  [0.8, 0.03, 0.7, 0.77],
  [1.6, 0.06, 0.61, 0.69],
  [2.55, 0.075, 0.49, 0.58],
  [2.63, 0.075, 0.48, 0.57],
  [3.05, 0.085, 0.4, 0.49],
  [3.83, 0.09, 0.21, 0.27],
  [4.22, 0.09, 0.035, 0.045],
  [4.25, 0.09, 0.001, 0.001],
];

loft(
  jet,
  fuselageStations,
  skin,
  (i, y) =>
    i < 2 ? 3 : i === 2 ? 2 : i === 9 ? 2 : i >= 10 ? 1 : y < -0.5 ? 2 : y < -0.14 ? 1 : 0,
);

oval(jet, -4.23, 0.08, 0, 0.04, 0.255, 0.279, dark);

function wing(side, tail = false) {
  const span = tail ? 2.3 : 4.55,
    root = tail ? -2.72 : 0.16,
    stations = [0, 0.12, 0.57, 0.63, 0.75, 0.87, 0.96, 1],
    pos = [],
    idx = [],
    geoMats = [];
  const chord = tail ? 1.35 : 2.55;
  stations.forEach((s, i) => {
    const x = root - (tail ? 1.42 : 2.32) * s,
      y = (tail ? 0.24 : -0.12) + s * 0.12,
      z = side * (0.23 + span * s),
      w = chord * (1 - 0.74 * s) * (s === 1 ? 0.78 : 1);
    const profile = [
      [0.54, 0],
      [0.25, 0.095],
      [-0.46, 0.048],
      [-0.53, 0],
      [-0.4, -0.045],
      [0.32, -0.058],
    ];
    for (const [a, b] of profile)
      pos.push(x + a * w, y + b * (tail ? 0.55 : 1) * (1 - s * 0.65), z);
    if (i) {
      for (let j = 0; j < 6; j++) {
        const a = (i - 1) * 6 + j,
          b = (i - 1) * 6 + ((j + 1) % 6);
        idx.push(a, b, b + 6, a, b + 6, a + 6);
      }
      geoMats.push(i === 4 || i === 6 ? 0 : i >= 7 ? 2 : 1);
    }
  });
  const end = (stations.length - 1) * 6;
  idx.push(
    end,
    end + 1,
    end + 2,
    end,
    end + 2,
    end + 3,
    end,
    end + 3,
    end + 4,
    end,
    end + 4,
    end + 5,
  );
  const g = geometry(pos, idx);
  geoMats.forEach((id, i) => g.addGroup(i * 36, 36, id));
  g.addGroup(geoMats.length * 36, 12, 2);
  const m = new T.Mesh(
    g,
    [ivory, red, navy].map((c) =>
      mat(c, {
        side: T.DoubleSide,
      }),
    ),
  );
  m.name = '可分离翼面';
  jet.add(m);
  if (!tail) {
    const y = 0.045,
      s = 0.48,
      x = root - 2.32 * s,
      z = side * (0.23 + span * s);
    const badge = group(jet);
    badge.position.set(x, y, z);
    badge.rotation.x = -Math.PI / 2;
    roundel(badge, 0.38);
    pipe(
      jet,
      [
        [-0.98, -0.025, side * 1.9],
        [-2.12, 0.015, side * 3.8],
        [-2.28, 0.01, side * 4.2],
      ],
      0.013,
      navy,
    );
    oval(jet, -2.21, 0.012, side * 4.75, 0.12, 0.05, 0.065, side > 0 ? 0x68d9c1 : 0xff6646);
  }
}

function roundel(p, r) {
  for (const [k, c, z] of [
    [1, navy, 0],
    [0.75, ivory, 0.005],
    [0.42, red, 0.01],
  ])
    mesh(
      p,
      new T.CircleGeometry(r * k, 50),
      mat(c, {
        side: T.DoubleSide,
      }),
      0,
      0,
      z,
    );
}

for (const sign of [-1, 1]) {
  wing(sign);
  wing(sign, true);
}

// Swept fin and painted rudder.
plate(
  jet,
  [
    [-3.9, 0.28],
    [-2.2, 0.34],
    [-2.72, 0.86],
    [-3.26, 2.03],
    [-3.97, 2.12],
    [-3.77, 0.89],
  ],
  0.14,
  navy,
);

plate(
  jet,
  [
    [-3.95, 1.91],
    [-3.22, 1.94],
    [-3.27, 2.04],
    [-3.97, 2.12],
  ],
  0.148,
  red,
);

plate(
  jet,
  [
    [-3.91, 1.78],
    [-3.16, 1.82],
    [-3.19, 1.89],
    [-3.93, 1.85],
  ],
  0.151,
  ivory,
);

function number07(parent, x, y, z, size, side) {
  const g = group(parent);
  g.position.set(x, y, z);
  g.scale.setScalar(size);
  if (side < 0) g.rotation.y = Math.PI;
  const pieces = [
    [
      [0, 0],
      [0.085, 0.085],
      [0.085, 0.61],
      [0, 0.7],
    ],
    [
      [0.05, 0.73],
      [0.12, 0.64],
      [0.4, 0.64],
      [0.47, 0.73],
    ],
    [
      [0.43, 0.61],
      [0.51, 0.7],
      [0.51, 0],
      [0.43, 0.085],
    ],
    [
      [0.05, -0.025],
      [0.46, -0.025],
      [0.39, 0.062],
      [0.12, 0.062],
    ],
    [
      [0.64, 0.73],
      [1.15, 0.73],
      [1.1, 0.63],
      [0.64, 0.63],
    ],
    [
      [1.05, 0.61],
      [1.14, 0.61],
      [0.83, -0.025],
      [0.72, -0.025],
    ],
  ];
  for (const a of pieces) plate(g, a, 0.009, ivory);
}

for (const side of [-1, 1]) {
  number07(jet, side > 0 ? -3.71 : -3.11, 1.08, side * 0.08, 0.5, side);
  const inlet = oval(jet, 1.15, -0.06, side * 0.64, 0.82, 0.3, 0.21, red);
  oval(jet, 1.24, -0.035, side * 0.77, 0.59, 0.208, 0.12, navy);
  oval(jet, 1.32, -0.044, side * 0.837, 0.42, 0.145, 0.061, dark);
  for (let i = 0; i < 3; i++) {
    const vent = oval(
      jet,
      -2.52 + i * 0.15,
      0.12,
      side * (0.598 + i * 0.015),
      0.033,
      0.12,
      0.024,
      navy,
    );
    vent.rotation.z = -0.32;
  }
}

const cockpit = group(jet);

oval(cockpit, 0.06, 0.595, 0, 1.53, 0.18, 0.655, navy);

oval(cockpit, 0.04, 0.69, 0, 1.38, 0.11, 0.58, 0x56352a);

for (const s of [-1, 1]) oval(cockpit, -0.83, 0.8, s * 0.39, 0.23, 0.3, 0.105, 0xa65c38);

// Forward windscreen. The open rear keeps the pilot visible from both sides.
{
  const pos = [], idx = [], lowerEdge = [], rearFrame = [];
  const depthSegments = 12, archSegments = 28;
  for (let i = 0; i <= depthSegments; i++) {
    const a = (i / depthSegments) * Math.PI / 2;
    const x = 1.08 + 0.64 * Math.sin(a);
    const halfSpan = 0.59 * Math.cos(a);
    const right = fuselageStations.findIndex(([at]) => at >= x);
    const [startX, startY, startHeight, startWidth] = fuselageStations[right - 1];
    const [endX, endY, endHeight, endWidth] = fuselageStations[right];
    const t = (x - startX) / (endX - startX);
    const center = T.MathUtils.lerp(startY, endY, t);
    const height = T.MathUtils.lerp(startHeight, endHeight, t);
    const width = T.MathUtils.lerp(startWidth, endWidth, t);
    // Seat the pane and its gasket just inside the elliptical skin section.
    const sill = center + height * Math.sqrt(1 - (halfSpan / width) ** 2) - 0.015;
    const crown = Math.max(sill, 0.64 + 0.72 * Math.cos(a));
    lowerEdge.push([x, sill, halfSpan]);
    for (let j = 0; j <= archSegments; j++) {
      const b = (j / archSegments) * Math.PI;
      const point = [x, T.MathUtils.lerp(sill, crown, Math.sin(b)), halfSpan * Math.cos(b)];
      pos.push(...point);
      if (!i) rearFrame.push(point);
      if (i && j) {
        const d = i * (archSegments + 1) + j;
        idx.push(d - archSegments - 2, d - archSegments - 1, d, d - archSegments - 2, d, d - 1);
      }
    }
  }
  mesh(
    cockpit,
    geometry(pos, idx),
    mat(0xb2e6e8, {
      transparent: true,
      opacity: 0.39,
      side: T.DoubleSide,
      depthWrite: false,
      roughness: 0.16,
    }),
  ).name = '座舱挡风玻璃';
  const baseFrame = lowerEdge.concat(lowerEdge.slice(0, -1).reverse().map(([x, y, z]) => [x, y, -z]));
  pipe(cockpit, baseFrame, 0.027, navy).name = '挡风玻璃底封条';
  pipe(cockpit, rearFrame, 0.032, brass).name = '挡风玻璃后框';
}

const nozzle = new T.TorusGeometry(0.297, 0.035, 10, 60);

for (let i = 0; i < 3; i++) {
  const rim = mesh(jet, nozzle, mat(i === 0 ? 0xb78755 : 0x5c686a), -4.22 + i * 0.084, 0.08, 0);
  rim.rotation.y = Math.PI / 2;
}

const lampMaterial = mat(0xffd58a, {
  emissive: 0xffad57,
  emissiveIntensity: 0.55,
});

for (const side of [-1, 1]) {
  for (let i = 0; i < 3; i++) {
    const blade = oval(jet, 1.0 + i * 0.13, -0.01, side * 0.86, 0.028, 0.114, 0.015, 0x596569);
    blade.rotation.z = -0.24;
  }
  for (let i = 0; i < 6; i++)
    oval(jet, -1.68 + i * 0.24, 0.23, side * (0.65 + 0.01 * i), 0.019, 0.019, 0.015, 0x8d8171);
  oval(jet, -2.19, 0.035, side * 4.74, 0.08, 0.045, 0.053, lampMaterial);
}

const fire = group(jet);

fire.position.set(-4.23, 0.08, 0);

for (const [r, h, c] of [
  [0.255, 1.4, 0xff9855],
  [0.2, 0.8, 0xffe7ab],
]) {
  const cone = mesh(
    fire,
    new T.ConeGeometry(r, h, 30),
    new T.MeshBasicMaterial({
      color: c,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
    -h / 2,
    0,
    0,
  );
  cone.rotation.z = Math.PI / 2;
}

fire.visible = false;

export { cockpit, fire, jet, lampMaterial, rig, sun };
