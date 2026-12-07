export const OBSERVATORY = Object.freeze({
  name: '星岬天文港',
  zone: 'observatory',
  x: -662,
  z: -351,
});

export const OBSERVATORY_MEADOW = Object.freeze({
  name: '星岬草地', x: -704, z: -368, angle: 146.25 * Math.PI / 180, halfLength: 50, halfWidth: 10, height: 23.455,
});

export function meadowDistance(x, z) {
  const { x: cx, z: cz, angle, halfLength, halfWidth } = OBSERVATORY_MEADOW;
  const dx = x - cx, dz = z - cz;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return Math.max(Math.abs(dx * cos + dz * sin) - halfLength, Math.abs(dz * cos - dx * sin) - halfWidth);
}

function box(id, label, x, y, z, width, height, depth, pitch = 0) {
  return { id, label, x, y, z, width, height, depth, pitch };
}

function cylinder(id, label, x, y, z, radius, height) {
  return { id, label, x, y, z, radius, height, sides: 32 };
}

export function observatoryHarborProfile(footing) {
  const x = OBSERVATORY.x + 3;
  return [44, 52, 60, 68, 76, 83].map(offset => {
    const z = OBSERVATORY.z + offset;
    return [z, Math.max(2.75, footing(x, z, 6.4, .7) + .32)];
  });
}

export function observatoryCover(footing) {
  const { x, z } = OBSERVATORY;
  const towerX = x - 11, towerZ = z - 8;
  const base = footing(towerX, towerZ, 29, 29) + .45;
  const spring = base + 13.4;
  const visitorX = x + 18, visitorZ = z + 4;
  const visitorY = footing(visitorX, visitorZ, 26, 15) + .5;
  const serviceX = x - 31, serviceZ = z + 15;
  const serviceY = footing(serviceX, serviceZ, 16, 12) + .3;
  const antennaX = x + 11, antennaZ = z - 22;
  const antennaY = footing(antennaX, antennaZ, 13, 12) + .36;
  const harborX = x + 3, harborZ = z + 87, harborY = 2.75;
  const profile = observatoryHarborProfile(footing);
  return [
    cylinder('observatory-tower', '撞击天文台塔身', towerX, base + 4.4, towerZ, 14.8, 13.3),
    cylinder('observatory-dome', '撞击天文观测穹顶', towerX, spring + 3.15, towerZ, 12.5, 7.5),
    cylinder('observatory-dome', '撞击天文观测穹顶', towerX, spring + 8.5, towerZ, 7, 4.9),
    box('observatory-visitor-center', '撞击天文港游客中心', visitorX, visitorY + 3.2, visitorZ - .95, 25, 6.4, 13.1),
    box('observatory-maintenance', '撞击天文港运维车间', serviceX, serviceY + 3.25, serviceZ, 16.4, 6.5, 11.5),
    box('observatory-radio-dish', '撞击射电天线', antennaX, antennaY + 3.9, antennaZ, 3.4, 7.8, 3.4),
    box('observatory-pier', '撞击观测码头平台', harborX, harborY - 1.05 / 2, harborZ, 24, 1.05, 8.3),
    box('observatory-workboat', '撞击天文港港务艇', x - 2, .35, z + 93.1, 10.1, 1.6, 3.55),
    box('observatory-workboat', '撞击天文港港务艇驾驶舱', x - 1.2, 1.77, z + 93.1, 2.45, 1.65, 2.16),
    ...profile.slice(1).map(([endZ, endY], i) => {
      const [startZ, startY] = profile[i];
      const run = endZ - startZ, rise = endY - startY;
      return box('observatory-bridge', '撞击海岸钢桁架步桥', harborX,
        (startY + endY) / 2 - .33, (startZ + endZ) / 2, 6.8, .65,
        Math.hypot(run, rise) + .12, -Math.atan2(rise, run));
    }),
  ];
}
