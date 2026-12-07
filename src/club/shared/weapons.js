import { basis } from './math.js';
import { MAP_DEPTH, MAP_WIDTH, worldDelta } from './world.js';

export const FLARE_RELEASE_SECONDS = 5.4;

export const WEAPON_STATIONS = Object.freeze([-1, 1].map(side => Object.freeze({
  key: side < 0 ? 'left' : 'right',
  label: side < 0 ? '左翼' : '右翼',
  gunPod: Object.freeze([-.23, -.27, side * 1.62]),
  gunMuzzle: Object.freeze([-.23 + 1.079, -.27, side * 1.62]),
  missileMount: Object.freeze([-1.51, -.53, side * 3.25]),
})));

// Times are milliseconds. Free flight reloads each rack independently.
export const SOLO_WEAPONS = Object.freeze({
  gunInterval: 105, missileCooldown: 660, rackRefill: 1200, lockTime: 600,
});
export const CLUB_WEAPONS = Object.freeze({
  gunInterval: 120, missileCooldown: 4200, rackRefill: 8400, lockTime: 950,
});
export const TEAM_WEAPON_CAPACITY = Object.freeze({ missile: WEAPON_STATIONS.length, flare: 3 });
export const TEAM_WEAPONS = Object.freeze({
  ...CLUB_WEAPONS, missileCooldown: 0, rackRefill: 3000, capacity: TEAM_WEAPON_CAPACITY,
});

export function weaponOrigin(plane, station, kind) {
  const [x, y, z] = kind === 'missile' ? station.missileMount : station.gunMuzzle;
  const { dx, dy, dz, ux, uy, uz, rx, ry, rz } = basis(plane.q);
  return {
    x: worldDelta(plane.x + x * dx + y * ux + z * rx, MAP_WIDTH),
    y: plane.y + x * dy + y * uy + z * ry,
    z: worldDelta(plane.z + x * dz + y * uz + z * rz, MAP_DEPTH),
  };
}
