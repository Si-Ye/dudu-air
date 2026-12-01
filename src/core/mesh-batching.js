import * as T from 'three';
import { mat, mesh } from './geometry.js';
import { V } from './math.js';

// Bake fixed deck fittings into one coloured mesh per ship or pier.
const marineBox = new T.BoxGeometry(1, 1, 1),
  marinePole = new T.CylinderGeometry(1, 1, 1, 12);

function block(g, x, y, z, w, h, d, c) {
  const o = mesh(g, marineBox, c, x, y, z);
  o.scale.set(w, h, d);
  return o;
}

function pole(g, x, y, z, r, h, c) {
  const o = mesh(g, marinePole, c, x, y, z);
  o.scale.set(r, h, r);
  return o;
}

function bake(g) {
  const verts = [],
    norms = [],
    colors = [],
    idx = [],
    n = V(),
    v = V();
  g.updateWorldMatrix(true, true);
  const inv = g.matrixWorld.clone().invert(),
    m = new T.Matrix4(),
    normal = new T.Matrix3();
  for (const o of g.children.slice()) {
    if (!o.isMesh) continue;
    m.multiplyMatrices(inv, o.matrixWorld);
    normal.getNormalMatrix(m);
    const a = o.geometry.attributes.position,
      b = o.geometry.attributes.normal,
      off = verts.length / 3,
      c = o.material.color;
    for (let i = 0; i < a.count; i++) {
      v.fromBufferAttribute(a, i).applyMatrix4(m);
      n.fromBufferAttribute(b, i).applyNormalMatrix(normal);
      verts.push(v.x, v.y, v.z);
      norms.push(n.x, n.y, n.z);
      const rgb = o.geometry.attributes.color;
      colors.push(
        c.r * (rgb ? rgb.getX(i) : 1),
        c.g * (rgb ? rgb.getY(i) : 1),
        c.b * (rgb ? rgb.getZ(i) : 1),
      );
    }
    if (o.geometry.index) for (const k of o.geometry.index.array) idx.push(off + k);
    else for (let i = 0; i < a.count; i++) idx.push(off + i);
    g.remove(o);
  }
  const geo = new T.BufferGeometry();
  for (const [key, data] of [
    ['position', verts],
    ['normal', norms],
    ['color', colors],
  ])
    geo.setAttribute(key, new T.Float32BufferAttribute(data, 3));
  geo.setIndex(idx);
  return mesh(
    g,
    geo,
    mat(0xffffff, {
      vertexColors: true,
      roughness: 0.78,
      side: T.DoubleSide,
    }),
  );
}

export { bake, block, pole };
