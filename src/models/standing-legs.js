import * as T from 'three';
import { geometry, group } from '../core/geometry.js';
import { TAU, V, smooth } from '../core/math.js';

const thighLength = 0.52,
  shinLength = 0.53,
  ankleHeight = 0.13,
  hipHeight = 0.025,
  hipDepth = -0.025,
  hipWidth = 0.37,
  heel = -0.115,
  ball = 0.249,
  softLimit = thighLength + shinLength - 0.055,
  maxReach = thighLength + shinLength - 0.022;

const sides = 24;

function skinGeometry(rings, influences, upwards = false) {
  const vertices = [], indices = [], joints = [], weights = [];
  for (const [i, { x, y, z, rx, rz }] of rings.entries()) {
    const [a, b, weight] = influences(i);
    for (let j = 0; j < sides; j++) {
      const theta = TAU * j / sides;
      vertices.push(x + rx * Math.cos(theta), y, z + rz * Math.sin(theta));
      joints.push(a, b, 0, 0);
      weights.push(1 - weight, weight, 0, 0);
      if (!i) continue;
      const p = (i - 1) * sides + j, q = (i - 1) * sides + (j + 1) % sides;
      if (upwards) indices.push(p, p + sides, q, q, p + sides, q + sides);
      else indices.push(p, q, p + sides, q, q + sides, p + sides);
    }
  }
  const geo = geometry(vertices, indices);
  geo.setAttribute('skinIndex', new T.Uint16BufferAttribute(joints, 4));
  geo.setAttribute('skinWeight', new T.Float32BufferAttribute(weights, 4));
  return geo;
}

function makeStandingLeg(standing, pelvis, side, fur, soleMaterial) {
  const x = hipWidth * side, z = hipDepth;
  const hip = new T.Bone(), knee = new T.Bone(), ankle = new T.Bone(), toe = new T.Bone();
  const label = side < 0 ? '左' : '右';
  hip.name = `${label}髋`;
  knee.name = `${label}膝`;
  ankle.name = `${label}踝`;
  toe.name = `${label}前掌`;
  hip.position.set(x, hipHeight, z);
  knee.position.y = -thighLength;
  ankle.position.y = -shinLength;
  toe.position.set(0, -ankleHeight, ball);
  pelvis.add(hip);
  hip.add(knee);
  knee.add(ankle);
  ankle.add(toe);

  const ankleY = hipHeight - thighLength - shinLength;
  // Rest-pose inverses stay in the standing model's space, including when
  // this skeleton is reparented from the cockpit to the parachute or studio.
  const inverse = (x, y, z) => new T.Matrix4().makeTranslation(-x, -y, -z);
  const skeleton = new T.Skeleton([pelvis, hip, knee, ankle, toe], [
    new T.Matrix4(), inverse(x, hipHeight, z), inverse(x, hipHeight - thighLength, z),
    inverse(x, ankleY, z), inverse(x, ankleY - ankleHeight, z + ball),
  ]);
  const bind = (name, geo, material) => {
    const skin = new T.SkinnedMesh(geo, material);
    skin.name = name;
    skin.frustumCulled = false;
    skin.bind(skeleton, new T.Matrix4());
    standing.add(skin);
    return skin;
  };

  // Rings around the knee blend the two links. Most of the thigh and shin
  // retain their own volume as the joint rotates.
  const profiles = [
    [0.15, 0, 0], [0.105, 0.164, 0.158], [0.035, 0.218, 0.204],
    [-0.08, 0.231, 0.216], [-0.22, 0.215, 0.18], [-0.36, 0.177, 0.145],
    [-0.42, 0.159, 0.14], [-0.47, 0.153, 0.141], [-0.52, 0.145, 0.138],
    [-0.57, 0.145, 0.136], [-0.62, 0.146, 0.137], [-0.71, 0.143, 0.132],
    [-0.81, 0.132, 0.122], [-0.90, 0.116, 0.107], [-0.98, 0.103, 0.097],
    [-1.045, 0.09, 0.081], [-1.09, 0.043, 0.041], [-1.12, 0, 0],
  ];
  const legGeometry = skinGeometry(profiles.map(([y, rx, rz]) => ({ x, y: hipHeight + y, z, rx, rz })), i => {
    const y = profiles[i][0];
    if (y > 0) return [1, 0, smooth(y / 0.24)];
    if (y < -0.81) return [2, 3, smooth((-y - 0.81) / 0.27)];
    return [1, 2, smooth((-y - 0.37) / 0.30)];
  });
  const legSkin = bind('连续后腿', legGeometry, fur);

  // The floor ring has a flat tread with rounded edges. Its endpoints are
  // the heel-strike and push-off pivots used by the surface gait.
  const footProfiles = [
    [0, 0, 0.07, 0.07], [0, 0.111, heel, ball], [0.012, 0.131, -0.13, 0.28],
    [0.03, 0.148, -0.143, 0.326], [0.063, 0.162, -0.153, 0.372],
    [0.10, 0.163, -0.157, 0.386], [0.133, 0.154, -0.152, 0.371],
    [0.164, 0.135, -0.139, 0.329], [0.19, 0.115, -0.119, 0.253],
    [0.211, 0.103, -0.103, 0.164], [0.237, 0.091, -0.089, 0.102],
    [0.257, 0.058, -0.059, 0.063], [0.272, 0, 0, 0],
  ];
  const pawGeometry = skinGeometry(footProfiles.map(([y, rx, back, front]) => ({
    x, y: ankleY - ankleHeight + y, z: z + (front + back) / 2, rx, rz: (front - back) / 2,
  })), () => [3, 4, 0], true);
  const { position, skinWeight } = pawGeometry.attributes;
  for (let i = 0; i < position.count; i++) {
    const toeWeight = smooth((position.getZ(i) - z - 0.18) / 0.16);
    skinWeight.setXY(i, 1 - toeWeight, toeWeight);
  }
  const seam = 3 * sides * 6;
  pawGeometry.addGroup(0, seam, 0);
  pawGeometry.addGroup(seam, pawGeometry.index.count - seam, 1);
  bind(`${label}掌蒙皮`, pawGeometry, [soleMaterial, fur]);

  const foot = group(ankle);
  foot.name = `${label}脚掌`;
  foot.position.y = -ankleHeight;
  return { side, hip, knee, ankle, toe, foot, legSkin };
}

const axis = V(), bend = V(), across = V(), kneePoint = V(), anklePoint = V(),
  tangent = V(), face = V(), right = V(1, 0, 0),
  basis = new T.Matrix4(), child = new T.Quaternion(), absoluteKnee = new T.Quaternion(), pitch = new T.Quaternion();

function jointFacing(out, start, end) {
  tangent.subVectors(start, end).normalize();
  face.crossVectors(across, tangent);
  return out.setFromRotationMatrix(basis.makeBasis(across, tangent, face));
}

function poseLeg(leg, target, rotation, toePitch = 0) {
  const hip = leg.hip.position;
  axis.subVectors(target, hip);
  const length = axis.length();
  // The ankle stays below the hip. Keeping the axis away from the forward
  // pole prevents the knee plane from degenerating and flipping on bad goals.
  axis.y = Math.min(axis.y, -0.02 - 0.36 * Math.hypot(axis.x, axis.z));
  axis.normalize();
  const margin = maxReach - softLimit;
  const distance = length > softLimit
    ? softLimit + margin * (1 - Math.exp((softLimit - length) / margin))
    : Math.max(0.10, length);
  bend.set(leg.side * 0.09, 0, 1).normalize();
  bend.addScaledVector(axis, -bend.dot(axis)).normalize();
  across.crossVectors(bend, axis).normalize();
  const along = (distance * distance + thighLength * thighLength - shinLength * shinLength) / (2 * distance);
  kneePoint.copy(hip).addScaledVector(axis, along)
    .addScaledVector(bend, Math.sqrt(Math.max(0, thighLength * thighLength - along * along)));
  anklePoint.copy(hip).addScaledVector(axis, distance);
  jointFacing(leg.hip.quaternion, hip, kneePoint);
  jointFacing(absoluteKnee, kneePoint, anklePoint);
  leg.knee.quaternion.copy(child.copy(leg.hip.quaternion).invert().multiply(absoluteKnee));
  if (typeof rotation === 'number') rotation = pitch.setFromAxisAngle(right, rotation);
  leg.ankle.quaternion.copy(absoluteKnee.invert().multiply(rotation));
  leg.toe.quaternion.setFromAxisAngle(right, toePitch);
}

export { ankleHeight, ball, heel, hipDepth, hipHeight, hipWidth, makeStandingLeg, poseLeg, skinGeometry, softLimit };
