import * as T from 'three';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);

const damp = (n, target, k, dt) => T.MathUtils.lerp(n, target, 1 - Math.exp(-k * dt));

const angle = (n) => Math.atan2(Math.sin(n), Math.cos(n));

export { TAU, clamp, smooth, unit, wrap } from '../club/shared/math.js';
export { V, angle, damp };
