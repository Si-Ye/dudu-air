import * as T from 'three';
import { TAU, V } from './math.js';

const navy = 0x203c4a,
  dark = 0x172c36,
  red = 0xe14d2d,
  orange = 0xff8850,
  ivory = 0xffedcb,
  brass = 0xe6ae61;

function group(parent) {
  const g = new T.Group();
  parent.add(g);
  return g;
}

function mat(color, options = {}) {
  return new T.MeshStandardMaterial({
    color,
    roughness: 0.61,
    metalness: 0.1,
    ...options,
  });
}

function mesh(parent, geo, material, x = 0, y = 0, z = 0) {
  const m = new T.Mesh(geo, material.isMaterial ? material : mat(material));
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const globe = new T.SphereGeometry(1, 48, 32);

const detailSphere = new T.SphereGeometry(1, 20, 14),
  rivetSphere = new T.SphereGeometry(1, 12, 8);

function oval(p, x, y, z, a, b, c, color) {
  const size = Math.max(a, b, c),
    geo = size < 0.1 ? rivetSphere : size < 0.34 ? detailSphere : globe;
  const o = mesh(p, geo, color, x, y, z);
  o.scale.set(a, b, c);
  return o;
}

function pipe(p, pts, r, color) {
  const curve = new T.CatmullRomCurve3(pts.map((v) => V(...v)));
  return mesh(p, new T.TubeGeometry(curve, Math.max(10, pts.length * 3), r, 10, false), color);
}

function plate(p, points, depth, color, z = 0) {
  const s = new T.Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return mesh(
    p,
    new T.ExtrudeGeometry(s, {
      depth,
      bevelEnabled: false,
    }),
    color,
    0,
    0,
    z - depth / 2,
  );
}

function geometry(pos, index, uv) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  if (uv) g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function loft(p, stations, materials, paint) {
  const pos = [],
    idx = [],
    uv = [],
    ids = [],
    n = 96;
  stations.forEach(([x, y, h, w], i) => {
    for (let j = 0; j <= n; j++) {
      const a = (j / n) * TAU;
      pos.push(x, y + h * Math.cos(a), w * Math.sin(a));
      uv.push((x - stations[0][0]) / (stations.at(-1)[0] - stations[0][0]), j / n);
      if (i && j) {
        const d = i * (n + 1) + j,
          b = d - n - 1;
        idx.push(b - 1, b, d - 1, b, d, d - 1);
        ids.push(paint(i - 1, Math.cos(((j - 0.5) / n) * TAU)));
      }
    }
  });
  const g = geometry(pos, idx, uv);
  g.clearGroups();
  let start = 0;
  for (let i = 1; i <= ids.length; i++) {
    if (i === ids.length || ids[i] !== ids[start]) {
      g.addGroup(start * 6, (i - start) * 6, ids[start]);
      start = i;
    }
  }
  const m = new T.Mesh(g, materials);
  p.add(m);
  return m;
}

function tapered(parent, points, radii, color) {
  const curve = new T.CatmullRomCurve3(
    points.map((p) => V(...p)),
    false,
    'catmullrom',
    0.45,
  );
  const steps = (points.length - 1) * 8,
    rings = 20,
    frames = curve.computeFrenetFrames(steps, false),
    vertices = [],
    indices = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps,
      p = curve.getPointAt(u),
      seg = Math.min(radii.length - 2, Math.floor(u * (radii.length - 1))),
      v = u * (radii.length - 1) - seg;
    const r = T.MathUtils.lerp(radii[seg], radii[seg + 1], v);
    for (let j = 0; j < rings; j++) {
      const a = (TAU * j) / rings,
        k = p
          .clone()
          .addScaledVector(frames.normals[i], r * Math.cos(a))
          .addScaledVector(frames.binormals[i], r * Math.sin(a));
      vertices.push(k.x, k.y, k.z);
      if (i) {
        const b = (i - 1) * rings + j,
          c = (i - 1) * rings + ((j + 1) % rings);
        indices.push(b, c, b + rings, c, c + rings, b + rings);
      }
    }
  }
  const start = vertices.length / 3;
  vertices.push(...points[0], ...points.at(-1));
  for (let j = 0; j < rings; j++) {
    const next = (j + 1) % rings;
    indices.push(start, next, j, start + 1, steps * rings + j, steps * rings + next);
  }
  return mesh(parent, geometry(vertices, indices), color);
}

export {
  brass,
  dark,
  geometry,
  group,
  ivory,
  loft,
  mat,
  mesh,
  navy,
  orange,
  oval,
  pipe,
  plate,
  red,
  tapered,
};
