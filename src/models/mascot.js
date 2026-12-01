import { dark, geometry, group, mat, mesh, navy, pipe } from '../core/geometry.js';
import { cockpit } from './aircraft.js';
import { TAU, V, clamp } from '../core/math.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import * as T from 'three';

// Local +Z points forward. The belly, throat, muzzle and ear roots form a single skin.
const pilot = group(cockpit);

pilot.position.set(-0.18, 0.58, 0);

pilot.rotation.y = Math.PI / 2;

const yellow = mat(0xffce28, {
    metalness: 0,
    roughness: 0.87,
  }),
  white = mat(0xfff9e9, {
    metalness: 0,
    roughness: 0.57,
  });

const chestnut = mat(0x874728, {
    metalness: 0,
    roughness: 0.78,
  }),
  chocolate = mat(0x542813, {
    metalness: 0,
    roughness: 0.58,
  });

pilot.scale.set(0.79, 0.96, 0.91);

const hindLegs = group(pilot);

hindLegs.name = '坐姿后肢';

hindLegs.scale.set(0.72, 0.88, 0.92);

const head = group(pilot);

head.position.set(0, 1.19, -0.022);

head.rotation.set(0.015, 0, 0, 'YXZ');

head.updateMatrix();

const hInv = head.matrix.clone().invert().elements;

function ell(x, y, z, rx, ry, rz) {
  return (Math.sqrt((x / rx) ** 2 + (y / ry) ** 2 + (z / rz) ** 2) - 1) * Math.min(rx, ry, rz);
}

function melt(a, b, r) {
  const k = Math.max(0, r - Math.abs(a - b)) / r;
  return Math.min(a, b) - k * k * r * 0.25;
}

function faceField(x, y, z) {
  let d = ell(x, y - 0.01, z + 0.035, 0.408, 0.385, 0.331);
  d = melt(d, ell(x, y + 0.095 + 0.38 * (z - 0.17), z - 0.185, 0.371, 0.245, 0.335), 0.143);
  d = melt(d, ell(x, y + 0.195 + 0.14 * (z - 0.345), z - 0.345, 0.31, 0.183, 0.255), 0.115);
  for (const side of [-1, 1]) {
    const angle = side * (side < 0 ? 0.26 : 0.38),
      co = Math.cos(angle),
      si = Math.sin(angle),
      height = y - 0.458,
      dx = x - side * 0.29;
    const cross = dx * co - height * si,
      along = dx * si + height * co;
    d = melt(d, ell(cross, along, z + 0.078, 0.145, 0.355, 0.085), 0.135);
  }
  return d;
}

// One quadratic centerline gives the tail a continuous bend and taper.
function tailField(x, y, z) {
  const side = 0.13, rise = 0.44, span = 1.18;
  y -= 0.38;
  z += 0.39;
  const cubic = 2 * (side * side + rise * rise);
  const linear = span * span - 2 * (side * x + rise * y);
  const depth = span * z;
  let t = clamp(-z / span, 0, 1);
  // Project onto the centerline without joining discrete capsules.
  for (let i = 0; i < 2; i++)
    t = clamp(t - ((cubic * t * t + linear) * t + depth) / (3 * cubic * t * t + linear), 0, 1);
  const t2 = t * t, radius = 0.16 - 0.115 * t;
  return Math.sqrt((x - side * t2) ** 2 + (y - rise * t2) ** 2 + (z + span * t) ** 2) - radius;
}

function shapeField(x, y, z) {
  const taper = 1 - 0.135 * clamp((y - 0.28) / 0.6, -1, 1);
  const belly = ell(x / taper, y - 0.28, z - 0.085, 0.76, 0.65, 0.675);
  const neck = ell(x, y - 0.88, z + 0.112, 0.35, 0.535, 0.33);
  let d = melt(belly, neck, 0.205);
  if (y > 0.42) {
    const a = hInv;
    d = melt(
      d,
      faceField(
        a[0] * x + a[4] * y + a[8] * z + a[12],
        a[1] * x + a[5] * y + a[9] * z + a[13],
        a[2] * x + a[6] * y + a[10] * z + a[14],
      ),
      0.17,
    );
  }
  if (z < -0.20 && y > 0.02 && y < 1.02 && Math.abs(x) < 0.37)
    d = melt(d, tailField(x, y, z), 0.14);
  return d;
}

// Extract the surface once. Flight and camera movement reuse its GPU buffers.
const res = 104,
  halfSpan = 1.66,
  yCenter = 0.91,
  volume = new MarchingCubes(res, yellow, false, false, 60000);

volume.isolation = 0;

for (let k = 0, i = 0; k < res; k++)
  for (let j = 0; j < res; j++)
    for (let n = 0; n < res; n++, i++) {
      const x = ((2 * n) / res - 1) * halfSpan,
        y = yCenter + ((2 * j) / res - 1) * halfSpan,
        z = ((2 * k) / res - 1) * halfSpan;
      // Conservative empty-space bounds include the full tail and ear tips.
      // Preserve the 104³ surface sampling, but skip expensive field work far away.
      volume.field[i] = Math.abs(x) > 1.02 || y < -0.5 || y > 2.16 || z < -1.64 || z > 0.95
        ? -1 : -shapeField(x, y, z);
    }

volume.update();

const skinGeo = new T.BufferGeometry();

for (const name of ['position', 'normal']) {
  const attr = volume.geometry.getAttribute(name);
  skinGeo.setAttribute(name, new T.BufferAttribute(attr.array.slice(0, volume.count * 3), 3));
}

// Warm reflected shadow where the lower jaw overhangs the throat.
const pos = skinGeo.attributes.position,
  norm = skinGeo.attributes.normal,
  tints = new Float32Array(pos.count * 3);

const furGold = new T.Color(0xffcf38),
  furCream = new T.Color(0xffeab0),
  furShade = new T.Color();

for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i) * halfSpan,
    y = pos.getY(i) * halfSpan + yCenter,
    z = pos.getZ(i) * halfSpan;
  const a = hInv,
    hy = a[1] * x + a[5] * y + a[9] * z + a[13],
    hz = a[2] * x + a[6] * y + a[10] * z + a[14];
  const cavity =
    Math.exp(-((hy + 0.31) ** 2) / 0.041 - (hz - 0.28) ** 2 / 0.1) *
    clamp(0.32 - norm.getY(i), 0, 1);
  const patch = (x / 0.615) ** 2 + ((y - 0.3) / 0.549) ** 2;
  const bellyMix = clamp((1.08 - patch) * 4.8, 0, 1) * clamp((z - 0.13) * 4.3, 0, 1);
  const velvet = 1 + 0.008 * Math.sin(57 * x + 19 * y) * Math.sin(32 * z - 47 * y);
  furShade.copy(furGold).lerp(furCream, bellyMix).multiplyScalar(velvet);
  tints[i * 3] = furShade.r * (1 - 0.06 * cavity);
  tints[i * 3 + 1] = furShade.g * (1 - 0.19 * cavity);
  tints[i * 3 + 2] = furShade.b * (1 - 0.31 * cavity);
}

skinGeo.setAttribute('color', new T.BufferAttribute(tints, 3));

const skinMaterial = mat(0xffffff, {
  metalness: 0,
  roughness: 0.89,
  vertexColors: true,
});

const mascotSkin = mesh(pilot, skinGeo, skinMaterial, 0, yCenter, 0);

mascotSkin.scale.setScalar(halfSpan);

volume.geometry.dispose();

const noseGeo = new T.SphereGeometry(1, 48, 32),
  coords = noseGeo.attributes.position;

const rounded = (v) => Math.sign(v) * Math.pow(Math.abs(v), 0.98);

for (let i = 0; i < coords.count; i++)
  coords.setXYZ(i, rounded(coords.getX(i)), rounded(coords.getY(i)), rounded(coords.getZ(i)));

noseGeo.computeVertexNormals();

const nose = mesh(head, noseGeo, chestnut, 0, -0.167, 0.57);

nose.scale.set(0.177, 0.128, 0.095);

nose.rotation.x = -0.2;

// Each eye follows the local snout surface on both sides of the brow.
const eyes = [];

function eyeSurface(parent, side, cx, cy, rx, ry, layer, material) {
  const verts = [],
    idx = [],
    rings = 9,
    sectors = 44;
  for (let j = 0; j <= rings; j++)
    for (let i = 0; i < sectors; i++) {
      const f = j / rings,
        theta = (TAU * i) / sectors,
        dx = cx + rx * f * Math.cos(theta),
        dy = cy + ry * f * Math.sin(theta),
        x = side * 0.159 + dx,
        y = 0.131 + dy;
      let lo = 0,
        hi = 0.82;
      for (let k = 0; k < 15; k++) {
        const z = (lo + hi) / 2;
        if (faceField(x, y, z) > 0) hi = z;
        else lo = z;
      }
      const bulge = 0.018 * Math.max(0, 1 - (dx / 0.093) ** 2 - (dy / 0.11) ** 2);
      verts.push(dx, dy, hi + 0.006 + bulge + layer);
      if (j) {
        const c = (j - 1) * sectors + i,
          d = (j - 1) * sectors + ((i + 1) % sectors);
        idx.push(c, c + sectors, d + sectors, c, d + sectors, d);
      }
    }
  return mesh(parent, geometry(verts, idx), material);
}

for (const side of [-1, 1]) {
  const socket = group(head);
  socket.position.set(side * 0.159, 0.131, 0);
  socket.name = '眼睛';
  eyes.push(socket);
  eyeSurface(socket, side, 0, 0, 0.092, 0.105, 0, white);
  eyeSurface(socket, side, -side * 0.01, 0.006, 0.055, 0.068, 0.0025, chocolate);
  eyeSurface(socket, side, -0.018 - side * 0.009, 0.031, 0.015, 0.017, 0.0047, mat(0xfff9e5));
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
  paw.name = side < 0 ? '左前爪' : '右前爪';
}

for (const side of [-1, 1]) {
  // The widened palm curls over the yoke at its original contact point.
  seatedPaw(flightArms, side, [
    [0.25, 0.73, 0.06, 0, 0], [0.42, 0.715, 0.20, 0.133, 0.125],
    [0.52, 0.67, 0.41, 0.120, 0.110], [0.455, 0.66, 0.57, 0.099, 0.095],
    [0.396, 0.664, 0.635, 0.080, 0.077], [0.353, 0.656, 0.691, 0.099, 0.094],
    [0.330, 0.624, 0.735, 0.085, 0.076], [0.315, 0.582, 0.752, 0, 0],
  ]);
  seatedPaw(relaxedArms, side, [
    [0.25, 0.70, 0.047, 0, 0], [0.44, 0.664, 0.153, 0.135, 0.128],
    [0.554, 0.52, 0.319, 0.129, 0.117], [0.549, 0.395, 0.454, 0.104, 0.104],
    [0.453, 0.339, 0.555, 0.081, 0.082], [0.371, 0.35, 0.623, 0.112, 0.088],
    [0.306, 0.381, 0.649, 0.083, 0.068], [0.271, 0.404, 0.658, 0, 0],
  ]);

  // A seated hind leg has a broad hip, a low heel and an upturned toe.
  const profile = [
    [-0.44, -0.032, 0.005, 0.005],
    [-0.375, -0.056, 0.157, 0.172],
    [-0.235, -0.078, 0.266, 0.265],
    [-0.040, -0.126, 0.29, 0.291],
    [0.14, -0.171, 0.227, 0.23],
    [0.29, -0.217, 0.173, 0.169],
    [0.46, -0.225, 0.176, 0.161],
    [0.60, -0.215, 0.183, 0.153],
    [0.707, -0.190, 0.121, 0.116],
    [0.753, -0.170, 0.005, 0.005],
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
  const first = v.length / 3;
  v.push(
    side * 0.41,
    profile[0][1],
    profile[0][0],
    side * 0.57,
    profile.at(-1)[1],
    profile.at(-1)[0],
  );
  for (let l = 0; l < n; l++) {
    const next = (l + 1) % n;
    ix.push(first, next, l, first + 1, 44 * n + l, 44 * n + next);
  }
  const leg = mesh(hindLegs, geometry(v, ix), yellow);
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
  for (const eye of eyes) eye.scale.y = blink < 0.095 ? 0.18 + (0.82 * blink) / 0.095 : 1;
}

cockpit.attach(stick);

cockpit.attach(grip);

export {
  animateMascot,
  flightArms,
  halfSpan,
  hindLegs,
  mascotSkin,
  pilot,
  relaxedArms,
  shapeField,
  skinGeo,
  stick,
  yCenter,
  yellow,
};
