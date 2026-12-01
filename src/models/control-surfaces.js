import { geometry, group, mat, mesh, red } from '../core/geometry.js';
import { jet, lampMaterial } from './aircraft.js';
import * as T from 'three';
import { horizontalInput, verticalInput } from '../ui/joystick.js';
import { damp } from '../core/math.js';
import { flightState } from '../state/session.js';

const movingSurfaces = [];

for (const side of [-1, 1]) {
  const pivot = group(jet);
  pivot.position.set(-1.7, -0.03, side * 2.11);
  const w = [0, 1.75],
    pos = [],
    indices = [0, 1, 3, 0, 3, 2, 2, 3, 5, 2, 5, 4, 0, 2, 4, 0, 4, 1, 1, 4, 5, 1, 5, 3];
  for (const [rear, y] of [
    [0, 0.03],
    [-0.22, 0.01],
    [-0.18, -0.035],
  ])
    for (const t of w) pos.push(rear - t * 0.27, y + t * 0.026, side * t);
  mesh(
    pivot,
    geometry(pos, indices),
    mat(0xe55a39, {
      side: T.DoubleSide,
    }),
  );
  pivot.name = side > 0 ? '右副翼' : '左副翼';
  movingSurfaces.push([pivot, side]);
  const elevator = group(jet);
  elevator.name = side > 0 ? '右升降舵' : '左升降舵';
  elevator.position.set(-3.39, 0.263, side * 0.59);
  const verts = [0.07, 0, 0, -0.25, 0, 0, -1.06, 0.07, side * 1.44, -0.83, 0.07, side * 1.44];
  mesh(
    elevator,
    geometry(verts, [0, 1, 2, 0, 2, 3]),
    mat(red, {
      side: T.DoubleSide,
    }),
  );
  movingSurfaces.push([elevator, 0]);
}

function controlDetail(dt) {
  const a = horizontalInput(),
    pull = -verticalInput();
  for (const [surface, side] of movingSurfaces)
    surface.rotation.z = damp(
      surface.rotation.z,
      flightState.mode === 'manual' ? -(side ? a * side * 0.42 : pull * 0.42) : 0,
      8,
      dt,
    );
  lampMaterial.emissiveIntensity = Math.sin(flightState.clock * 5.8) > 0.91 ? 2.8 : 0.48;
}

export { controlDetail };
