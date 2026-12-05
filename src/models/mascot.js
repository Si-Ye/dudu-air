import { dark, geometry, group, mat, mesh, navy, pipe } from '../core/geometry.js';
import { cockpit } from './aircraft.js';
import { TAU, V } from '../core/math.js';
import { makeMascotSurface, setMascotBlink } from './mascot-assets.js';
import * as T from 'three';

// Local +Z points forward. The animated stance keeps the yoke, limbs and gear anchors.
const pilot = group(cockpit);
pilot.userData.pilot = true;

pilot.position.set(-0.18, 0.58, 0);

pilot.rotation.y = Math.PI / 2;

const yellow = mat(0xedaf25, { metalness: 0, roughness: .52 });

pilot.scale.set(0.79, 0.96, 0.91);

const hindLegs = group(pilot);

hindLegs.name = '坐姿后肢';

hindLegs.scale.set(0.72, 0.88, 0.92);

const head = group(pilot);
head.name = '飞行员头部';

head.position.set(0, 1.255, -0.020);

const mascotSkin = makeMascotSurface(false);
pilot.add(mascotSkin);

function createStandingMascot() {
  const figure = pilot.clone(false);
  figure.name = '完整站姿';
  figure.position.set(0, 0.99, 0);
  figure.rotation.set(0, 0, 0);
  figure.scale.setScalar(1);
  const mount = head.clone(false);
  mount.position.y = 1.145;
  mount.userData.standingMascot = true;
  figure.add(makeMascotSurface(true), mount);
  return figure;
}

const flightArms = group(pilot),
  relaxedArms = group(pilot);

flightArms.name = '握杆前爪';

relaxedArms.name = '抱腹前爪';

relaxedArms.visible = false;

function seatedPaw(parent, side, stations) {
  const centers = new T.CatmullRomCurve3(stations.map(([x, y, z]) => V(side * x, y, z)));
  const profile = new T.CatmullRomCurve3(stations.map(([, , , width, depth]) => V(width, depth)),
    false, 'catmullrom', 0.38);
  const count = 36, sides = 24, vertices = [], indices = [];
  const frames = centers.computeFrenetFrames(count, false);
  const center = V(), radius = V(), point = V();
  for (let i = 0; i <= count; i++) {
    const t = centers.getUtoTmapping(i / count);
    centers.getPoint(t, center);
    profile.getPoint(t, radius);
    for (let j = 0; j < sides; j++) {
      const theta = TAU * j / sides;
      point.copy(center).addScaledVector(frames.normals[i], Math.max(0, radius.x) * Math.cos(theta))
        .addScaledVector(frames.binormals[i], Math.max(0, radius.y) * Math.sin(theta));
      vertices.push(point.x, point.y, point.z);
      if (!i) continue;
      const a = (i - 1) * sides + j, b = (i - 1) * sides + (j + 1) % sides;
      indices.push(a, b, a + sides, b, b + sides, a + sides);
    }
  }
  const paw = mesh(parent, geometry(vertices, indices), yellow);
  paw.userData.clothing = 'seatedArm';
  paw.name = side < 0 ? '左前爪' : '右前爪';
}

for (const side of [-1, 1]) {
  // The widened palm curls over the yoke at its original contact point.
  seatedPaw(flightArms, side, [
    [0.25, 0.73, 0.06, 0, 0], [0.40, 0.718, 0.17, 0.148, 0.137],
    [0.51, 0.68, 0.35, 0.138, 0.123], [0.490, 0.66, 0.51, 0.114, 0.102],
    [0.422, 0.662, 0.610, 0.096, 0.087], [0.355, 0.655, 0.690, 0.101, 0.094],
    [0.330, 0.624, 0.735, 0.087, 0.076], [0.315, 0.582, 0.752, 0, 0],
  ]);
  seatedPaw(relaxedArms, side, [
    [0.25, 0.70, 0.047, 0, 0], [0.43, 0.664, 0.153, 0.148, 0.135],
    [0.554, 0.52, 0.319, 0.141, 0.127], [0.549, 0.395, 0.454, 0.118, 0.106],
    [0.453, 0.339, 0.555, 0.100, 0.089], [0.370, 0.35, 0.622, 0.113, 0.091],
    [0.305, 0.381, 0.649, 0.086, 0.070], [0.266, 0.405, 0.662, 0, 0],
  ]);

  // A seated hind leg has a broad hip, a low heel and an upturned toe.
  const profile = [
    [-0.44, -0.032, 0, 0],
    [-0.375, -0.050, 0.162, 0.177],
    [-0.235, -0.078, 0.266, 0.265],
    [-0.040, -0.126, 0.29, 0.291],
    [0.14, -0.167, 0.247, 0.235],
    [0.29, -0.21, 0.201, 0.181],
    [0.46, -0.222, 0.192, 0.168],
    [0.60, -0.213, 0.190, 0.155],
    [0.697, -0.193, 0.144, 0.121],
    [0.754, -0.170, 0, 0],
  ];
  const centers = new T.CatmullRomCurve3(
      profile.map(([z, y]) => V(z, y, 0)),
      false,
      'catmullrom',
      0.44,
    ),
    radii = new T.CatmullRomCurve3(
      profile.map((p) => V(p[2], p[3], 0)),
      false,
      'catmullrom',
      0.44,
    ),
    v = [],
    ix = [],
    n = 36;
  for (let k = 0; k <= 44; k++) {
    const u = k / 44,
      c = centers.getPoint(u),
      r = radii.getPoint(u);
    for (let l = 0; l < n; l++) {
      const theta = (TAU * l) / n,
        dx = r.x * Math.cos(theta),
        dy = r.y * Math.sin(theta);
      v.push(side * (0.41 + 0.16 * u) + dx, c.y + dy, c.x);
      if (k) {
        const a = (k - 1) * n + l,
          b = (k - 1) * n + ((l + 1) % n);
        ix.push(a, b, b + n, a, b + n, a + n);
      }
    }
  }
  const leg = mesh(hindLegs, geometry(v, ix), yellow);
  leg.userData.clothing = 'seatedLeg';
  leg.name = side < 0 ? '左后腿与脚掌' : '右后腿与脚掌';
}

const stick = pipe(
  pilot,
  [
    [0, 0.17, 0.98],
    [0, 0.42, 0.81],
    [0, 0.64, 0.69],
  ],
  0.038,
  navy,
);

const grip = pipe(
  pilot,
  [
    [-0.38, 0.68, 0.69],
    [-0.26, 0.6, 0.72],
    [0, 0.61, 0.72],
    [0.26, 0.6, 0.72],
    [0.38, 0.68, 0.69],
  ],
  0.044,
  dark,
);

function animateMascot(t) {
  pilot.rotation.z = 0;
  pilot.rotation.y = Math.PI / 2;
  pilot.position.y = 0.58 + 0.007 * Math.sin(t * 1.65);
  const blink = Math.abs(((t + 0.7) % 5.15) - 3);
  setMascotBlink(blink < .095 ? 1 - blink / .095 : 0);
}

cockpit.attach(stick);

cockpit.attach(grip);

export {
  animateMascot,
  createStandingMascot,
  flightArms,
  hindLegs,
  mascotSkin,
  pilot,
  relaxedArms,
  stick,
  yellow,
};
