export const TAU = Math.PI * 2;
export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const wrap = (value, period) => ((value % period) + period) % period;
export const unit = (value, min, max) => clamp((value - min) / (max - min), 0, 1);
export const smooth = value => {
  const x = clamp(value, 0, 1);
  return x * x * (3 - 2 * x);
};
export const damp = (value, target, rate, dt) => {
  const fraction = Math.exp(-rate * dt);
  return fraction * value + (1 - fraction) * target;
};

export function qMultiply([ax, ay, az, aw], [bx, by, bz, bw]) {
  return [ax * bw + aw * bx + ay * bz - az * by,
    ay * bw + aw * by + az * bx - ax * bz,
    az * bw + aw * bz + ax * by - ay * bx,
    aw * bw - ax * bx - ay * by - az * bz];
}

export function qAxis(x, y, z, angle) {
  const sine = Math.sin(angle / 2);
  return [x * sine, y * sine, z * sine, Math.cos(angle / 2)];
}

export function qEuler(roll, heading, pitch) {
  return qMultiply(qMultiply(qAxis(0, 1, 0, heading), qAxis(0, 0, 1, pitch)), qAxis(1, 0, 0, roll));
}

export function basis([x, y, z, w]) {
  return {
    dx: 1 - 2 * (y * y + z * z), dy: 2 * (x * y + z * w), dz: 2 * (x * z - y * w),
    ux: 2 * (x * y - z * w), uy: 1 - 2 * (x * x + z * z), uz: 2 * (y * z + x * w),
    rx: 2 * (x * z + y * w), ry: 2 * (y * z - x * w), rz: 1 - 2 * (x * x + y * y),
  };
}
