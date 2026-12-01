import * as T from 'three';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z),
  TAU = 2 * Math.PI,
  clamp = T.MathUtils.clamp;

const wrap = (n, w) => ((n % w) + w) % w;

const smooth = (x) => {
  x = clamp(x, 0, 1);
  return x * x * (3 - 2 * x);
};

const unit = (x, a, b) => clamp((x - a) / (b - a), 0, 1);

const damp = (n, target, k, dt) => T.MathUtils.lerp(n, target, 1 - Math.exp(-k * dt));

const angle = (n) => Math.atan2(Math.sin(n), Math.cos(n));

export { TAU, V, angle, clamp, damp, smooth, unit, wrap };
