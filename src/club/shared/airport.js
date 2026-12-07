import { smooth } from './math.js';

export const AIRPORT = Object.freeze({
  name: '海风岛机场', x: -182, z: 337, rx: 164, rz: 78, seed: 1087,
  ground: 3.68, deck: 3.9, halfLength: 114, halfWidth: 10, clearance: 1.36,
});

export const runwayLessons = Object.freeze({
  takeoff: { title: '跑道起飞', description: '从静止开始，保持中线，加速抬轮并爬升至离场门。' },
  landing: { title: '进近与降落', description: '从跑道 09 进近开始，对准中线，接地刹停。' },
  circuit: { title: '完整起落航线', description: '自行起飞，绕行机场，依次通过航线门并返场落地。' },
  free: { title: '机场自由起降', description: '从跑道出发，自由绕飞群岛，可在机场或合适的平地降落。' },
});

// Coordinates relative to the island center. +X is runway 09, +Z faces the apron.
export const AIRPORT_PAVEMENT = Object.freeze([
  { id: 'runway', x: 0, z: 0, width: AIRPORT.halfLength * 2, depth: AIRPORT.halfWidth * 2 },
  { id: 'taxi', x: 0, z: 18, width: 185, depth: 7 },
  { id: 'taxi-west', x: -87, z: 12.25, width: 8, depth: 4.5 },
  { id: 'taxi-east', x: 87, z: 12.25, width: 8, depth: 4.5 },
  { id: 'taxi-apron', x: 0, z: 23.5, width: 11, depth: 4 },
  { id: 'apron', x: 1.5, z: 35, width: 108, depth: 19 },
  { id: 'hangar-floor', x: 13, z: 49.5, width: 23, depth: 10 },
]);

// Real wheel contact locations in the player's aircraft model space.
export const AIRPORT_WHEELS = Object.freeze([
  { x: -.96, z: -.88, radius: .25 },
  { x: -.96, z: .88, radius: .25 },
  { x: 1.94, z: 0, radius: .19, nose: true },
]);

export const AIRPORT_BUILDINGS = Object.freeze([
  { id: 'airport-terminal', x: -24, z: 48, width: 19, depth: 9, height: 4.1 },
  { id: 'airport-hangar', x: 13, z: 49, width: 23, depth: 11, height: 5.6 },
  { id: 'airport-tower', x: 43, z: 45, width: 4.9, depth: 4.9, height: 10.7 },
]);

export const AIRPORT_HANGAR = AIRPORT_BUILDINGS[1];
const hangar = AIRPORT_HANGAR;
const roofAngle = Math.atan2(1.35, hangar.depth / 2);
const end = hangar.z - hangar.depth / 2;
export const HANGAR_START = Object.freeze({ x: AIRPORT.x + hangar.x, z: AIRPORT.z + hangar.z + .8, heading: Math.PI / 2 });
export const HANGAR_GABLES = Object.freeze([-1, 1].map(side => ({
  x: hangar.x + side * 11.27, y: 4.54, z: hangar.z, w: .46, depth: hangar.depth, rise: 1.22,
})));
export const HANGAR_PARTS = Object.freeze([
  ...[-1, 1].flatMap(side => [
    { x: hangar.x + side * 11.27, y: 2.31, z: hangar.z, w: .46, h: 4.62, d: 11 },
    { x: hangar.x + side * 10.1, y: 2.31, z: end + .24, w: 2.8, h: 4.62, d: .48 },
    { x: hangar.x, y: 5.17, z: hangar.z + side * 2.78, w: 23.9, h: .22, d: 6.06, angle: side * roofAngle },
  ]),
  { x: hangar.x, y: 2.28, z: hangar.z + 5.27, w: 23, h: 4.56, d: .46 },
  { x: hangar.x, y: 4.33, z: end + .16, w: 23, h: .53, d: .62 },
]);

export function airportRunwayAt(x, z) {
  return Math.abs(x) <= AIRPORT.halfLength && Math.abs(z) <= AIRPORT.halfWidth;
}

export function airportPavementAt(x, z) {
  return AIRPORT_PAVEMENT.some(rect => Math.abs(x - rect.x) <= rect.width / 2 &&
    Math.abs(z - rect.z) <= rect.depth / 2) ? AIRPORT.deck : 0;
}

export function airportElevation(x, z, elevation, edge) {
  const apronEnd = 25 + 32 * smooth((68 - Math.abs(x)) / 18);
  const distance = Math.max(Math.abs(x) - 119, z - apronEnd, -z - 16);
  const blend = (1 - smooth(distance / 11)) * (1 - smooth((edge - .88) / .12));
  return elevation + (AIRPORT.ground - elevation) * blend;
}
