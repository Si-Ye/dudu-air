import * as T from 'three';
import { AIRPORT, AIRPORT_WHEELS } from '../club/shared/airport.js';
import { group, mat, mesh } from '../core/geometry.js';

const gearByAircraft = new WeakMap();

export function animateLandingGear(aircraft, extension = 0, travel = 0, steering = 0) {
  let gear = gearByAircraft.get(aircraft);
  if (!gear && extension > .015) {
    gear = makeLandingGear(aircraft);
    gearByAircraft.set(aircraft, gear);
  }
  gear?.set(extension, travel, steering);
}

export function disposeLandingGear(aircraft) {
  const gear = gearByAircraft.get(aircraft);
  if (!gear) return;
  gear.dispose();
  gearByAircraft.delete(aircraft);
}

export function makeLandingGear(parent) {
  const assembly = group(parent);
  assembly.name = '前三点式起落架';
  assembly.visible = false;
  const tire = mat(0x252930, { roughness: .95, metalness: 0 });
  const rim = mat(0xd3c9af, { metalness: .48, roughness: .46 });
  const steel = mat(0x829198, { metalness: .71, roughness: .29 });
  const ivory = mat(0xe6dfce, { metalness: .16, roughness: .47 });
  const dark = mat(0x344451, { roughness: .68 });
  const strutGeo = new T.CylinderGeometry(.048, .057, .55, 10);
  const pistonGeo = new T.CylinderGeometry(.034, .034, .34, 10);
  const doors = new T.BoxGeometry(.57, .06, .29);

  const wheels = AIRPORT_WHEELS.map(({ x, z, radius, nose }) => {
    const mount = group(assembly);
    mount.position.set(x, -.39, z);
    const leg = group(mount);
    mesh(leg, strutGeo, dark, 0, -.27, 0);
    mesh(leg, pistonGeo, steel, 0, -.58, 0);
    const wheel = group(leg);
    wheel.position.y = -.97 + radius;
    const rubber = mesh(wheel, new T.CylinderGeometry(radius, radius, nose ? .123 : .185, 20), tire);
    rubber.rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) {
      const hub = mesh(wheel, new T.CylinderGeometry(radius * .54, radius * .54, .023, 14), rim, 0, 0, side * (nose ? .065 : .096));
      hub.rotation.x = Math.PI / 2;
      mesh(wheel, new T.TorusGeometry(radius * .84, radius * .018, 6, 20), dark, 0, 0, side * (nose ? .062 : .094));
      mesh(wheel, new T.BoxGeometry(.13, .095, .046), steel, .012, 0, side * (nose ? .077 : .11));
    }
    const brace = mesh(leg, new T.CylinderGeometry(.021, .028, .57, 8), ivory, -.13, -.39, z ? -Math.sign(z) * .09 : .024);
    brace.rotation.z = -.49;
    const door = mesh(mount, doors, ivory, .06, -.016, nose ? .19 : Math.sign(z) * .26);
    return { leg, wheel, door, side: z < 0 ? -1 : 1, radius, nose };
  });

  return {
    set(extension, travel, steering = 0) {
      assembly.visible = extension > .015;
      for (const { leg, wheel, door, side, radius, nose } of wheels) {
        leg.rotation.x = side * (1 - extension) * 1.61;
        leg.rotation.y = nose ? steering * -.39 * extension : 0;
        wheel.rotation.z = (wheel.rotation.z - travel / radius) % (Math.PI * 2);
        door.rotation.x = side * Math.sin(extension * Math.PI * .66) * 1.47;
      }
    },
    dispose() {
      const geometries = new Set();
      assembly.traverse(part => { if (part.isMesh) geometries.add(part.geometry); });
      for (const geometry of geometries) geometry.dispose();
      for (const material of [tire, rim, steel, ivory, dark]) material.dispose();
      assembly.removeFromParent();
    },
  };
}
