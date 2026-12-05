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
import { bake } from '../core/mesh-batching.js';
import { makeWeaponStations } from './wing-stores.js';

const skyFill = new T.HemisphereLight(0xe8f4ff, 0x78abc4, 1.74);
scene.add(skyFill);

const sun = new T.DirectionalLight(0xffecd4, 2.6);

sun.position.set(30, 53, 33);

scene.add(sun);

const rig = group(scene),
  jet = group(rig);

// Clear lacquer on the painted skins, with a duller exhaust shroud.
const skin = [ivory, red, navy, dark, brass].map((c, index) => mat(c, {
  roughness: [.43, .44, .43, .67, .36][index], metalness: .14,
}));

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
).userData.livery = true;

oval(jet, -4.23, 0.08, 0, 0.04, 0.255, 0.279, dark);

const movingSurfaces = [];
const controlHinges = group(jet);
const smallFitting = new T.CylinderGeometry(1, 1, 1, 6);
const fittingAxis = new T.Vector3(0, 1, 0);

function straightFitting(parent, from, to, radius, color) {
  const start = new T.Vector3().fromArray(from);
  const direction = new T.Vector3().fromArray(to).sub(start);
  const piece = mesh(parent, smallFitting, color);
  piece.position.copy(start).addScaledVector(direction, .5);
  piece.scale.set(radius, direction.length(), radius);
  piece.quaternion.setFromUnitVectors(fittingAxis, direction.normalize());
}

function wing(side, tail = false) {
  const span = tail ? 2.3 : 4.55,
    root = tail ? -2.72 : 0.16,
    stations = [0, 0.12, 0.42, 0.57, 0.63, 0.75, 0.87, 0.96, 1],
    pos = [],
    idx = [],
    paintGroups = [];
  const chord = tail ? 1.35 : 2.55;
  const profile = [
    [0.54, 0],
    [0.25, 0.095],
    [-0.46, 0.048],
    [-0.53, 0],
    [-0.4, -0.045],
    [0.32, -0.058],
  ];
  function wingPoint(s, a, b) {
    const x = root - (tail ? 1.42 : 2.32) * s,
      y = (tail ? 0.24 : -0.12) + s * 0.12,
      z = side * (0.23 + span * s),
      w = chord * (1 - 0.74 * s) * (s === 1 ? 0.78 : 1);
    return [x + a * w, y + b * (tail ? 0.55 : 1) * (1 - s * 0.65), z];
  }
  const start = tail ? 0.12 : 0.42, stop = 0.87;
  const pivot = group(jet);
  pivot.name = `${side < 0 ? '左' : '右'}${tail ? '升降舵' : '副翼'}`;
  pivot.position.fromArray(wingPoint(start, -0.43, 0.0015));
  const axis = new T.Vector3().fromArray(wingPoint(stop, -0.43, 0.0015))
    .sub(pivot.position).normalize().multiplyScalar(side);
  const paint = [ivory, red, navy];
  const trim = new T.Group();
  stations.forEach((s, i) => {
    for (const [a, b] of profile) pos.push(...wingPoint(s, a, b));
    if (!i) return;
    const sweep = s > start && s <= stop;
    const band = s === 0.63 || s === 0.87 ? 0 : s === 1 ? 2 : 1;
    const offset = idx.length;
    for (let j = 0; j < 6; j++) {
      if (sweep && j === 3) continue;
      const a = (i - 1) * 6 + j,
        b = (i - 1) * 6 + ((j + (sweep && j === 2 ? 2 : 1)) % 6);
      idx.push(a, b, b + 6, a, b + 6, a + 6);
    }
    paintGroups.push([offset, idx.length - offset, band]);
    if (!sweep) return;

    // The moving strip uses the same trailing vertices as the fixed wing.
    const strip = [];
    for (const at of [stations[i - 1], s]) {
      for (const [a, b] of profile.slice(2, 5)) {
        const [x, y, z] = wingPoint(at, a, b);
        strip.push(x - pivot.position.x, y - pivot.position.y, z - pivot.position.z);
      }
    }
    const faces = [0, 1, 4, 0, 4, 3, 1, 2, 5, 1, 5, 4, 2, 0, 3, 2, 3, 5];
    if (stations[i - 1] === start) faces.push(0, 2, 1);
    if (s === stop) faces.push(3, 4, 5);
    mesh(trim, geometry(strip, faces), paint[band]);
  });
  const moving = bake(trim);
  moving.userData.livery = 'vertex';
  pivot.add(moving);
  movingSurfaces.push({ pivot, axis, side: tail ? 0 : side, angle: 0 });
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
  for (const args of paintGroups) g.addGroup(...args);
  g.addGroup(idx.length - 12, 12, 2);
  const m = new T.Mesh(
    g,
    paint.map((c) =>
      mat(c, {
        side: T.DoubleSide, roughness: .53, metalness: .11,
      }),
    ),
  );
  m.name = '可分离翼面';
  m.userData.livery = true;
  jet.add(m);
  // Dark hinge channel and metal hinge caps stay on the fixed wing.
  const seamPoint = at => wingPoint(at, -0.435, 0.064);
  straightFitting(controlHinges, seamPoint(start), seamPoint(stop), tail ? .013 : .022, 0x31434c);
  for (const fraction of [.14, .52, .88]) {
    const at = T.MathUtils.lerp(start, stop, fraction);
    straightFitting(controlHinges, seamPoint(at - .022), seamPoint(at + .022), tail ? .024 : .033, 0xc4b799);
  }
  if (!tail) {
    const y = 0.045,
      s = 0.48,
      x = root - 2.32 * s,
      z = side * (0.23 + span * s);
    const badge = group(jet);
    badge.position.set(x, y, z);
    badge.rotation.x = -Math.PI / 2;
    badge.userData.wingBadge = side;
    roundel(badge, 0.38);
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

bake(controlHinges).name = '活动翼面铰链';

const weaponStations = makeWeaponStations(jet);

// A narrow paint stripe follows the changing elliptical section of the nose.
{
  const points = [], faces = [];
  const [x0, center0, height0, width0] = fuselageStations[11];
  const [x1, center1, height1, width1] = fuselageStations[12];
  for (const x of [3.22, 3.30]) {
    const t = (x - x0) / (x1 - x0);
    const center = T.MathUtils.lerp(center0, center1, t);
    const height = T.MathUtils.lerp(height0, height1, t) + 0.003;
    const width = T.MathUtils.lerp(width0, width1, t) + 0.003;
    for (let i = 0; i <= 48; i++) {
      const angle = i * (Math.PI / 24);
      points.push(x, center + height * Math.cos(angle), width * Math.sin(angle));
      if (x > 3.22 && i > 0) faces.push(i - 1, i, i + 48, i, i + 49, i + 48);
    }
  }
  mesh(jet, geometry(points, faces), ivory).userData.livery = true;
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
).userData.livery = true;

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
).userData.livery = true;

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
).userData.livery = true;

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
  oval(jet, 1.15, -0.06, side * 0.64, 0.82, 0.3, 0.21, red).userData.livery = true;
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
cockpit.name = '开放座舱';

oval(cockpit, 0.06, 0.595, 0, 1.53, 0.18, 0.655, navy);

oval(cockpit, 0.04, 0.69, 0, 1.38, 0.11, 0.58, mat(0x243843, { roughness: .92 }));

// The saddle-colored rim separates the pilot silhouette from the fuselage.
const cockpitTrim = group(cockpit);
for (const side of [-1, 1]) {
  pipe(cockpitTrim, [[-1.23,.69,side*.25],[-.91,.735,side*.46],[-.42,.75,side*.56],
    [.08,.745,side*.59],[.59,.735,side*.54],[1.03,.7,side*.40]], .039, 0xc37a43);
}
bake(cockpitTrim).name = '座舱侧缘饰条';

for (const s of [-1, 1]) oval(cockpit, -0.83, 0.8, s * 0.39, 0.23, 0.3, 0.105, 0xa65c38);

// Curved access panels follow the same skin stations as the fuselage.
const servicePanels = group(jet);
for (const side of [-1, 1]) {
  const panelPoint = (x, angle, offset = .012) => {
    const end = fuselageStations.findIndex(([at]) => at >= x);
    const [x0, y0, h0, w0] = fuselageStations[end - 1];
    const [x1, y1, h1, w1] = fuselageStations[end];
    const t = (x - x0) / (x1 - x0);
    return [x, T.MathUtils.lerp(y0, y1, t) + (T.MathUtils.lerp(h0, h1, t) + offset) * Math.cos(angle),
      side * (T.MathUtils.lerp(w0, w1, t) + offset) * Math.sin(angle)];
  };
  const positions = [];
  const faces = [];
  for (const [index, x] of [-2.26, -2.14, -1.92, -1.6, -1.27, -1.14].entries()) {
    const inset = index === 0 || index === 5 ? .13 : 0;
    positions.push(...panelPoint(x, 1.53 + inset), ...panelPoint(x, 1.94 - inset));
    if (index) {
      const a = index * 2;
      faces.push(a - 2, a - 1, a, a - 1, a + 1, a);
    }
  }
  mesh(servicePanels, geometry(positions, faces), 0x344952);
  for (const x of [-2.05, -1.86, -1.68, -1.49, -1.31]) {
    straightFitting(servicePanels, panelPoint(x, 1.59, .027), panelPoint(x - .055, 1.88, .027), .016, 0x9daa9e);
  }
}
bake(servicePanels).name = '机身侧检修板';

// Forward windscreen. The open rear keeps the pilot visible from both sides.
{
  const pos = [], idx = [], lowerEdge = [], rearFrame = [], tint = [];
  const baseTint = new T.Color(0x417d90), rimTint = new T.Color(0xc6ecf4), paneTint = new T.Color();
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
      paneTint.copy(baseTint).lerp(rimTint, Math.sin(b) ** 1.6);
      tint.push(paneTint.r, paneTint.g, paneTint.b);
      if (!i) rearFrame.push(point);
      if (i && j) {
        const d = i * (archSegments + 1) + j;
        idx.push(d - archSegments - 2, d - archSegments - 1, d, d - archSegments - 2, d, d - 1);
      }
    }
  }
  const glassGeometry = geometry(pos, idx);
  glassGeometry.setAttribute('color', new T.Float32BufferAttribute(tint, 3));
  mesh(cockpit, glassGeometry, mat(0xffffff, {
    vertexColors: true, transparent: true, opacity: .35,
    side: T.DoubleSide, depthWrite: false, roughness: .23, metalness: .17,
  })).name = '座舱挡风玻璃';
  const baseFrame = lowerEdge.concat(lowerEdge.slice(0, -1).reverse().map(([x, y, z]) => [x, y, -z]));
  pipe(cockpit, baseFrame, 0.027, navy).name = '挡风玻璃底封条';
  pipe(cockpit, rearFrame, 0.039, mat(0xe1bf86, { roughness: .34 })).name = '挡风玻璃后框';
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
fire.userData.engineFlame = true;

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

export { cockpit, fire, jet, lampMaterial, movingSurfaces, rig, skyFill, sun, weaponStations };
