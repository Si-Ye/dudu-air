import { RingCourse } from '../simulation/ring-course.js';
import { regions } from '../world/regions.js';

// Local X/Z offsets from the region marker, absolute height above sea level.
// Each list starts with the launch point. The following six are gate centers.
const layouts = [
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
function authorCourse({ name, points, ...options }, region, radius = gateRadius) {
  const { x, z } = regions[region];
  const centers = points.map(([dx, y, dz]) => [x + dx, y, z + dz]);
  const legs = centers.slice(1).map((center, i) => direction(centers[i], center));
  const gates = centers.slice(1).map((center, i) => {
    const incoming = legs[i];
    const outgoing = legs[i + 1] ?? incoming;
    const normal = unit(incoming.map((component, axis) => component + outgoing[axis]));
    return { center, normal, radius };
  });
  return { name, start: { center: centers[0], normal: legs[0] }, gates, ...options };
}

const lighthouseRulesVersion = 2;
const lighthouseTimeLimit = 180;
const lighthouseName = '灯塔左转';
const lighthouseCourses = [
  { level: 'novice', label: '见习', detail: '宽环缓弯，可从检查点练习',
    radius: 13, previewCount: 2, checkpoints: true,
    points: [[-132, 43, 68], [-102, 43, 61], [-65, 45, 48], [-30, 50, 29],
      [2, 55, 7], [30, 56, -19], [50, 52, -49]] },
  { level: 'club', label: '俱乐部', detail: '连续弯与高低变化，每环对照个人最佳',
    radius: 9.3, previewCount: 1,
    points: [[-202, 43, 41], [-165, 46, 36], [-119, 55, 19], [-80, 45, -17],
      [-50, 34, -64], [-9, 46, -102], [36, 56, -124]] },
  { level: 'ace', label: '王牌', detail: '灯塔旁连续反向弯，固定起飞与风场',
    radius: 6.6, previewCount: 0,
    points: [[-208, 41, 93], [-167, 45, 83], [-116, 58, 32], [-88, 44, -26],
      [-36, 34, -60], [21, 52, -73], [68, 61, -117]] },
].map(({ radius, ...layout }) => authorCourse({ name: lighthouseName, ...layout, rulesVersion: lighthouseRulesVersion }, 0, radius));

const courses = [lighthouseCourses[0], ...layouts.map((layout, i) => authorCourse(layout, i + 1))];

const challenge = new RingCourse();
export { challenge, courses, direction, gateRadius, lighthouseCourses, lighthouseTimeLimit };
