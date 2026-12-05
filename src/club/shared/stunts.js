import { TAU, smooth, unit } from './math.js';

export const STUNT_DURATIONS = [7.4, 8.8, 6.6, 8.4, 7.6, 14];

export function sampleAct(act, u, cruise, pose) {
  const L = cruise * STUNT_DURATIONS[act],
    env = Math.sin(u * Math.PI) ** 2;
  let x = L * u,
    y = 0,
    z = 0,
    roll = 0,
    tilt = 0,
    yaw = 0;
  if (act === 0) {
    const a = TAU * smooth(unit(u, 0.1, 0.89));
    z = 2.65 * Math.sin(a);
    y = 2.65 * (1 - Math.cos(a));
    roll -= a;
    tilt += 0.13 * Math.sin(a);
    yaw -= 0.12 * Math.cos(a) * env;
  }
  if (act === 1) {
    const a = TAU * unit(u, 0.12, 0.86),
      r = (L * 0.74) / TAU;
    x = L * Math.min(0.12, u) + r * Math.sin(a) + L * Math.max(0, u - 0.86);
    y = r * (1 - Math.cos(a));
    tilt += a;
  }
  if (act === 2) {
    const hold = smooth(unit(u, 0.09, 0.31)) * (1 - smooth(unit(u, 0.69, 0.91)));
    roll += 1.54 * hold;
    z = 3.8 * env;
    y = 1.7 * env;
    yaw -= 0.13 * Math.sin(TAU * u);
    tilt += 0.045 * hold;
  }
  if (act === 3) {
    const a = Math.PI * unit(u, 0.12, 0.64),
      r = (L * 0.52) / Math.PI;
    x = L * Math.min(0.12, u) + r * Math.sin(a) - L * Math.max(0, u - 0.64);
    y = r * (1 - Math.cos(a));
    tilt += a;
    roll += Math.PI * smooth(unit(u, 0.64, 0.91));
  }
  if (act === 4) {
    const q = 4 * unit(u, 0.1, 0.9),
      step = Math.floor(q);
    roll -= ((step + smooth(unit(q - step, 0, 0.49))) * Math.PI) / 2;
    y = 1.6 * env;
  }
  if (act === 5) {
    const q = 2 * unit(u, 0.09, 0.91),
      side = q < 1 ? 1 : -1,
      a = TAU * (q < 1 ? q : q - 1),
      r = (L * 0.82) / (2 * TAU);
    x = L * Math.min(0.09, u) + r * Math.sin(a) + L * Math.max(0, u - 0.91);
    z = side * r * (1 - Math.cos(a));
    yaw = -side * a;
    roll += side * 0.9 * Math.pow(Math.sin(a / 2), 2);
    y = 1.6 * env;
  }
  pose.x = x;
  pose.y = y;
  pose.z = z;
  pose.roll = roll;
  pose.tilt = tilt;
  pose.yaw = yaw;
}
