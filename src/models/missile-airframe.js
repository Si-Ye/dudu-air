import * as T from 'three';
import { ivory, mesh, navy, red } from '../core/geometry.js';
import { bake } from '../core/mesh-batching.js';

let airframe;

export function makeMissileAirframe() {
  if (airframe) return airframe.clone();

  const parts = new T.Group();
  for (const [rear, nose, length, x, color] of [
    [0.14, 0.19, 0.36, -0.50, navy],
    [0.19, 0.19, 0.76, 0.06, ivory],
    [0.194, 0.194, 0.10, 0.30, red],
    [0.19, 0.025, 0.39, 0.635, red],
  ]) {
    const shell = new T.CylinderGeometry(nose, rear, length, 14).rotateZ(-Math.PI / 2);
    mesh(parts, shell, color, x);
  }

  const fin = new T.Shape();
  fin.moveTo(-0.68, 0.12);
  fin.lineTo(-0.66, 0.41);
  fin.lineTo(-0.47, 0.40);
  fin.lineTo(-0.15, 0.12);
  fin.closePath();
  const finShape = new T.ExtrudeGeometry(fin, { depth: 0.035, bevelEnabled: false });
  finShape.translate(0, 0, -0.0175);
  for (let i = 0; i < 4; i++)
    mesh(parts, finShape, ivory).rotation.x = (i * Math.PI) / 2 + Math.PI / 4;

  airframe = bake(parts);
  airframe.name = '红白涂装弹体';
  return airframe.clone();
}
