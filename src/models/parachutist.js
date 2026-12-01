import {
  geometry,
  group,
  ivory,
  mat,
  mesh,
  navy,
  orange,
  pipe,
  red,
} from '../core/geometry.js';
import { scene } from '../core/renderer.js';
import {
  halfSpan,
  hindLegs,
  mascotSkin,
  pilot,
  shapeField,
  skinGeo,
  yCenter,
  yellow,
} from './mascot.js';
import { TAU, V, clamp, smooth } from '../core/math.js';
import * as T from 'three';
import { block } from '../core/mesh-batching.js';
import { makeStandingLeg, poseLeg, skinGeometry } from './standing-legs.js';

const rescue = group(scene),
  canopy = group(rescue);

rescue.visible = false;

const footPair = group(pilot);

footPair.visible = false;

const standing = group(pilot);

standing.name = '直立四肢';

standing.visible = false;

const pelvis = new T.Bone();
pelvis.name = '步行骨盆';
standing.add(pelvis);

const standGeo = skinGeo.clone(),
  sp = standGeo.attributes.position;

// Draw in the lower flank for a standing silhouette. Preserve the head, back
// and shoulder surface shared by the harness and the flight character.
for (let i = 0; i < sp.count; i++) {
  const x = sp.getX(i) * halfSpan,
    y = sp.getY(i) * halfSpan + yCenter,
    z = sp.getZ(i) * halfSpan;
  const amount = smooth((0.64 - y) / 0.72) * smooth((z + 0.82) / 0.34);
  sp.setXYZ(
    i,
    (x * (1 - 0.14 * amount)) / halfSpan,
    (y - yCenter + 0.075 * amount) / halfSpan,
    (z * (1 - 0.12 * amount)) / halfSpan,
  );
}

standGeo.computeBoundingSphere();

const packCloth = mat(0xc77c46, {
    roughness: 1,
  }),
  strapMat = mat(0x5d655c, {
    roughness: 1,
  }),
  packEdge = mat(0xe9b171, {
    roughness: 0.9,
  });

const kit = group(pilot);

kit.name = '可解脱降落伞包';

kit.visible = false;

function backAt(x, y) {
  let low = -1.05,
    hi = 0;
  for (let j = 0; j < 17; j++) {
    const mid = (low + hi) / 2;
    if (shapeField(x, y, mid) > 0) low = mid;
    else hi = mid;
  }
  return low;
}

const packVerts = [],
  packIdx = [];

for (let i = 0; i <= 18; i++) {
  const a = (Math.PI * i) / 18,
    y = 0.86 + 0.218 * Math.cos(a),
    rx = 0.29 * Math.sin(a) ** 0.49;
  for (let j = 0; j < 40; j++) {
    const t = (TAU * j) / 40,
      x = rx * Math.cos(t),
      base = backAt(x, y);
    packVerts.push(x, y, base - 0.024 - Math.sin(a) ** 0.55 * (0.112 + 0.103 * Math.sin(t)));
    if (i) {
      const p = (i - 1) * 40 + j,
        q = (i - 1) * 40 + ((j + 1) % 40);
      packIdx.push(p, q, p + 40, q, q + 40, p + 40);
    }
  }
}

const packMesh = mesh(kit, geometry(packVerts, packIdx), packCloth);

packMesh.material.side = T.DoubleSide;

for (const y of [0.81, 0.94]) {
  const path = [];
  for (let j = -5; j <= 5; j++) {
    const x = j * 0.044;
    path.push([x, y, backAt(x, y) - 0.23 + 0.06 * (x / 0.24) ** 2]);
  }
  pipe(kit, path, 0.016, packEdge);
}

function skinRadius(theta, y) {
  let lo = 0,
    hi = 1.6;
  for (let j = 0; j < 18; j++) {
    const m = (lo + hi) / 2;
    if (shapeField(m * Math.sin(theta), y, m * Math.cos(theta)) < 0) lo = m;
    else hi = m;
  }
  return hi;
}

for (const side of [-1, 1]) {
  const verts = [],
    ix = [];
  for (let i = 0; i <= 44; i++) {
    const u = i / 44,
      theta = side * (2.75 - 2.22 * u),
      y = 0.74 + 0.21 * Math.sin(Math.PI * u) - 0.17 * u;
    for (const edge of [-1, 1]) {
      const yy = y + edge * 0.025,
        r = skinRadius(theta, yy) + 0.016;
      verts.push(Math.sin(theta) * r, yy, Math.cos(theta) * r);
    }
    if (i) {
      let k = i * 2;
      ix.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
  mesh(kit, geometry(verts, ix), strapMat).material.side = T.DoubleSide;
}

{
  const path = [];
  for (let i = 0; i <= 14; i++) {
    const theta = -0.53 + (1.06 * i) / 14,
      y = 0.57,
      r = skinRadius(theta, y) + 0.017;
    path.push([Math.sin(theta) * r, y, Math.cos(theta) * r]);
  }
  pipe(kit, path, 0.026, strapMat);
  const r = skinRadius(0, 0.57);
  block(kit, 0, 0.57, r + 0.022, 0.106, 0.074, 0.029, 0x927e58);
}

const legs = [],
  arms = [],
  soleMat = mat(0xe4a145, {
    roughness: 0.94,
  });

const upperLength = 0.46,
  forearmLength = 0.445,
  shoulderY = 0.71,
  shoulderZ = 0.07,
  ringRadius = 0.90,
  ringTube = 0.16;

const armProfile = [
  [0.105, 0, 0], [0.065, 0.114, 0.109], [-0.015, 0.136, 0.127],
  [-0.11, 0.137, 0.124], [-0.24, 0.121, 0.103], [-0.34, 0.105, 0.094],
  [-0.415, 0.099, 0.085], [-0.46, 0.097, 0.083], [-0.51, 0.103, 0.087],
  [-0.575, 0.100, 0.087], [-0.69, 0.087, 0.075], [-0.80, 0.071, 0.063],
  [-0.875, 0.076, 0.062], [-0.918, 0.085, 0.062], [-0.961, 0.099, 0.064],
  [-1.015, 0.100, 0.058], [-1.055, 0.071, 0.043], [-1.086, 0, 0],
];

function makeArm(side) {
  const label = side < 0 ? '左' : '右', x = side * 0.465;
  const upper = new T.Bone(), lower = new T.Bone(), paw = new T.Bone();
  upper.name = `${label}肩`;
  lower.name = `${label}肘`;
  paw.name = `${label}手腕`;
  upper.position.set(x, shoulderY, shoulderZ);
  lower.position.y = -upperLength;
  paw.position.y = -forearmLength;
  standing.add(upper);
  upper.add(lower);
  lower.add(paw);
  const geo = skinGeometry(armProfile.map(([y, rx, rz]) => ({ x, y: shoulderY + y, z: shoulderZ, rx, rz })), i => {
    const [y] = armProfile[i];
    if (y < -0.80) return [1, 2, smooth((-y - 0.80) / 0.19)];
    return [0, 1, smooth((-y - 0.33) / 0.25)];
  });
  const skeleton = new T.Skeleton([upper, lower, paw], [0, upperLength, upperLength + forearmLength]
    .map(offset => new T.Matrix4().makeTranslation(-x, offset - shoulderY, -shoulderZ)));
  const armSkin = new T.SkinnedMesh(geo, yellow);
  armSkin.name = `${label}前肢蒙皮`;
  armSkin.frustumCulled = false;
  armSkin.bind(skeleton, new T.Matrix4());
  standing.add(armSkin);
  return { side, upper, lower, paw };
}

for (const side of [-1, 1]) {
  legs.push(makeStandingLeg(standing, pelvis, side, yellow, soleMat));
  arms.push(makeArm(side));
}

const standingMotion = [pilot, pelvis,
  ...legs.flatMap(({ hip, knee, ankle, toe }) => [hip, knee, ankle, toe]),
  ...arms.flatMap(({ upper, lower, paw }) => [upper, lower, paw]),
];

const swimPawTips = arms.map(() => V());

function swimPawPositions() {
  for (const [i, arm] of arms.entries()) arm.paw.localToWorld(swimPawTips[i].set(0, -0.158, 0));
  return swimPawTips;
}

const localFoot = V(), right = V(1, 0, 0),
  wristTarget = V(), elbowPole = V(), fingers = V(),
  reach = V(), bend = V(), elbow = V(), wrist = V(),
  across = V(), lengthwise = V(), facing = V(),
  basis = new T.Matrix4(), forearmRotation = new T.Quaternion();

function armBasis(out) {
  facing.crossVectors(across, lengthwise);
  return out.setFromRotationMatrix(basis.makeBasis(across, lengthwise, facing));
}

function reachArm(arm) {
  const shoulder = arm.upper.position;
  reach.subVectors(wristTarget, shoulder);
  const distance = clamp(reach.length(), 0.22, upperLength + forearmLength - 0.006);
  reach.normalize();
  bend.copy(elbowPole).addScaledVector(reach, -elbowPole.dot(reach)).normalize();
  across.crossVectors(bend, reach).normalize();
  const along = (distance ** 2 + upperLength ** 2 - forearmLength ** 2) / (2 * distance);
  elbow.copy(shoulder).addScaledVector(reach, along)
    .addScaledVector(bend, Math.sqrt(upperLength ** 2 - along ** 2));
  wrist.copy(shoulder).addScaledVector(reach, distance);
  lengthwise.subVectors(shoulder, elbow).normalize();
  armBasis(arm.upper.quaternion);
  lengthwise.subVectors(elbow, wrist).normalize();
  armBasis(forearmRotation);
  arm.lower.quaternion.copy(arm.upper.quaternion).invert().multiply(forearmRotation);
  lengthwise.copy(fingers).normalize().negate();
  across.copy(right).addScaledVector(lengthwise, -lengthwise.x).normalize();
  armBasis(arm.paw.quaternion).premultiply(forearmRotation.invert());
}

function poseArms(pose, stride = 0, effort = 0) {
  for (const arm of arms) {
    const side = arm.side, swing = side * stride * effort;
    if (pose === 'canopy') {
      wristTarget.set(side * 0.708, 1.09, 0.177);
      elbowPole.set(side, -0.50, -0.14);
      fingers.set(0, 1, 0.15);
    } else if (pose === 'walk') {
      wristTarget.set(side * 0.72, 0.025 + 0.14 * Math.abs(swing), 0.14 + 0.30 * swing);
      elbowPole.set(side, 0, -0.44);
      fingers.set(side * 0.14, -1, 0.32 + 0.78 * swing);
    } else {
      wristTarget.set(side * 0.74, 0.19, 0.32 + 0.17 * swing);
      elbowPole.set(side, 0.16, -0.45);
      fingers.set(side * 0.12, -0.65, 0.70);
    }
    reachArm(arm);
  }
}

function poseSwimArms(phase, effort, ringHeight, lean) {
  const { lerp } = T.MathUtils;
  const extension = smooth(effort / 0.58);
  const stroke = smooth((effort - 0.31) / 0.69);
  for (const arm of arms) {
    const cycle = phase + (arm.side > 0 ? Math.PI : 0);
    const sin = Math.sin(cycle), cos = Math.cos(cycle);
    const lift = 0.297 - 0.252 * sin + 0.028 * Math.max(0, -cos) * Math.max(0, sin);
    // The wrist clears the outer edge before dipping, then returns over it.
    const radius = lerp(ringRadius, 0.98 + 0.255 * smooth((0.50 - lift) / 0.33), extension);
    const z = lerp(0.34, 0.094 + 0.31 * cos, extension);
    wristTarget.set(arm.side * Math.sqrt(radius ** 2 - z ** 2), ringHeight + lerp(ringTube + 0.075, lift, stroke), z)
      .applyAxisAngle(right, -lean);
    elbowPole.set(arm.side * 0.28, lerp(0.42, 1, extension), lerp(-0.87, 0.16, extension))
      .applyAxisAngle(right, -lean);
    const pitch = lerp(-0.08, -0.28 - 1.02 * Math.max(0, sin) - 0.25 * cos, smooth((effort - 0.21) / 0.79));
    fingers.set(0, Math.sin(pitch), Math.cos(pitch)).applyAxisAngle(right, -lean);
    reachArm(arm);
  }
}

function standMode(value) {
  standing.visible = value;
  hindLegs.visible = !value;
  mascotSkin.geometry = value ? standGeo : skinGeo;
  pelvis.rotation.set(0, 0, 0);
}

function hangingPose(time, opened) {
  poseArms(opened ? 'canopy' : 'freefall', Math.sin(time * 3), 0.6);
  for (const l of legs) {
    const sway = 0.1 * Math.sin(time * 2 + l.side);
    poseLeg(l, localFoot.set(l.side * 0.36, -0.78 + sway * 0.4, 0.07 + sway), 0.19 + 0.11 * sway);
  }
}

const canopyMats = [red, ivory, navy].map((c) =>
  mat(c, {
    side: T.DoubleSide,
    roughness: 0.84,
    metalness: 0,
  }),
);

const seams = 16,
  angular = 5,
  levels = 12,
  canopyRadius = 2.58;

function fabric(phi, theta) {
  const r = canopyRadius * Math.sin(phi),
    bulge = Math.sin(theta * seams * 0.5) ** 2;
  return [
    r * (1 + 0.034 * bulge) * Math.cos(theta),
    1.45 * Math.cos(phi) + 0.13 * bulge * Math.sin(phi),
    r * (1 + 0.034 * bulge) * Math.sin(theta),
  ];
}

for (let i = 0; i < seams; i++) {
  const p = [],
    idx = [];
  for (let j = 0; j <= levels; j++) {
    const phi = 0.115 + ((Math.PI / 2 - 0.115) * j) / levels;
    for (let k = 0; k <= angular; k++) {
      const theta = (TAU * (i + k / angular)) / seams;
      p.push(...fabric(phi, theta));
      if (j && k) {
        const d = j * (angular + 1) + k;
        idx.push(d - angular - 2, d - angular - 1, d, d - angular - 2, d, d - 1);
      }
    }
  }
  mesh(canopy, geometry(p, idx), canopyMats[i % 8 === 0 ? 2 : i % 2 ? 0 : 1]);
}

const linesPos = new Float32Array(seams * 6),
  linesGeo = new T.BufferGeometry();

linesGeo.setAttribute('position', new T.BufferAttribute(linesPos, 3).setUsage(T.DynamicDrawUsage));

const cords = new T.LineSegments(
  linesGeo,
  new T.LineBasicMaterial({
    color: 0x403c30,
  }),
);

cords.frustumCulled = false;

rescue.add(cords);

function openChute(value) {
  const t = clamp(value, 0, 1),
    w = 0.06 + 0.94 * t;
  canopy.visible = cords.visible = t > 0;
  canopy.scale.set(w, 0.08 + 0.92 * t, w);
  canopy.position.y = 2.15 + 1.35 * t;
  for (let i = 0; i < seams; i++) {
    const a = (TAU * i) / seams,
      x = Math.cos(a),
      z = Math.sin(a);
    linesPos.set(
      [
        Math.sign(x || 1) * 0.71,
        1.17,
        0.17 + z * 0.06,
        x * canopyRadius * w,
        canopy.position.y,
        z * canopyRadius * w,
      ],
      i * 6,
    );
  }
  linesGeo.attributes.position.needsUpdate = true;
}

const raft = mesh(rescue, new T.TorusGeometry(ringRadius, ringTube, 16, 64), orange, 0, -0.16, 0);

raft.rotation.x = Math.PI / 2;
raft.name = '救生圈';

raft.visible = false;

const launchOffset = pilot.position.clone(),
  restRotation = pilot.rotation.clone();

export {
  canopy,
  footPair,
  hangingPose,
  kit,
  launchOffset,
  legs,
  localFoot,
  openChute,
  pelvis,
  poseArms,
  poseLeg,
  poseSwimArms,
  raft,
  rescue,
  restRotation,
  standMode,
  standingMotion,
  swimPawPositions,
};
