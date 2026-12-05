import { RingCourse } from '../simulation/ring-course.js';
import { regions } from '../world/regions.js';

// Local X/Z offsets from the region marker, absolute height above sea level.
// Each list starts with the launch point. The following six are gate centers.
const layouts = [
  {
    name: '灯塔左转',
    points: [
      [-108, 41, 59], [-82, 41, 52], [-48, 43, 40], [-18, 49, 23],
      [7, 56, 0], [24, 55, -30], [35, 48, -61],
    ],
  },
  {
    name: '环礁 S 弯',
    points: [
      [114, 46, 50], [90, 43, 42], [57, 34, 26], [28, 27, 4],
      [2, 34, -20], [-32, 45, -32], [-69, 52, -31],
    ],
  },
  {
    name: '峡湾爬升',
    points: [
      [49, 61, 145], [22, 63, 110], [3, 71, 82], [-4, 83, 48],
      [-3, 91, 14], [9, 98, -18], [22, 106, -49],
    ],
  },
  {
    name: '岩拱回弯',
    points: [
      [72, 44, -98], [72, 44, -70], [65, 39, -37], [47, 34, -11],
      [23, 43, 8], [-9, 51, 13], [-43, 54, 2],
    ],
  },
  {
    name: '掠过观测穹顶',
    points: [
      [-102, 34, 158], [-77, 38, 133], [-50, 42, 109], [-20, 52, 84],
      [12, 64, 55], [34, 77, 22], [43, 83, -18],
    ],
  },
];

function unit(vector) {
  const length = Math.hypot(...vector);
  return vector.map((component) => component / length);
}

function direction(from, to) {
  return unit(to.map((coord, i) => coord - from[i]));
}

const gateRadius = 8.8;
const courses = layouts.map(({ name, points }, i) => {
  const { x, z } = regions[i];
  const centers = points.map(([dx, y, dz]) => [x + dx, y, z + dz]);
  const legs = centers.slice(1).map((center, i) => direction(centers[i], center));
  const gates = centers.slice(1).map((center, i) => {
    const incoming = legs[i];
    const outgoing = legs[i + 1] ?? incoming;
    const normal = unit(incoming.map((component, axis) => component + outgoing[axis]));
    return { center, normal, radius: gateRadius };
  });
  return { name, start: { center: centers[0], normal: legs[0] }, gates };
});

const challenge = new RingCourse();
export { challenge, courses, gateRadius };
