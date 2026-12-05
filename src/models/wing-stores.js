import * as T from 'three';
import { dark, group, ivory, mesh, navy, plate, red } from '../core/geometry.js';
import { bake } from '../core/mesh-batching.js';
import { makeMissileAirframe } from './missile-airframe.js';
import { WEAPON_STATIONS } from '../club/shared/weapons.js';

const steel = 0x637680;

function pod(parent) {
  const profile = [
    [-0.69, 0], [-0.57, 0.15], [-0.43, 0.21], [0.18, 0.225], [0.40, 0.18], [0.52, 0.13],
  ];
  const shell = new T.LatheGeometry(profile.map(([x, r]) => new T.Vector2(r, x)), 20)
    .rotateZ(-Math.PI / 2).scale(1, 0.82, 1);
  mesh(parent, shell, red);
  for (const [rear, front, length, x, color] of [
    [0.16, 0.135, 0.11, 0.49, ivory],
    [0.135, 0.095, 0.48, 0.775, navy],
    [0.099, 0.111, 0.12, 1.015, steel],
  ]) {
    mesh(parent, new T.CylinderGeometry(front, rear, length, 16).rotateZ(-Math.PI / 2), color, x);
  }
  mesh(parent, new T.CircleGeometry(0.079, 16).rotateY(Math.PI / 2), dark, 1.079);
}

export function makeWeaponStations(parent) {
  const parts = new T.Group();
  const stations = WEAPON_STATIONS.map(({ label, gunPod, gunMuzzle: muzzle, missileMount: mount }) => {
    const [gunX, gunY, gunZ] = gunPod;
    const gun = new T.Group();
    pod(gun);
    for (const piece of gun.children.slice()) {
      parts.add(piece);
      piece.position.add(new T.Vector3(gunX, gunY, gunZ));
    }
    plate(parts, [[-0.62, -0.25], [-0.71, -0.13], [0.10, -0.11], [0.18, -0.23]], 0.22, navy, gunZ);

    const missileZ = mount[2];
    plate(parts, [[-1.92, -0.052], [-1.21, -0.047], [-1.05, -0.31], [-1.82, -0.33]], 0.19, navy, missileZ);
    mesh(parts, new T.BoxGeometry(0.98, 0.075, 0.24), steel, -1.48, -0.335, missileZ);
    for (const x of [-1.80, -1.17])
      mesh(parts, new T.BoxGeometry(0.15, 0.052, 0.15), ivory, x, -0.378, missileZ);

    const gunMuzzle = new T.Object3D();
    gunMuzzle.name = `${label}机枪枪口`;
    gunMuzzle.position.set(...muzzle);
    parent.add(gunMuzzle);

    const missileMount = group(parent);
    missileMount.name = `${label}挂弹`;
    missileMount.position.set(...mount);
    missileMount.add(makeMissileAirframe());
    return { gunMuzzle, missileMount };
  });

  const fittings = bake(parts);
  fittings.name = '双翼整流罩与挂架';
  parent.add(fittings);
  return stations;
}
