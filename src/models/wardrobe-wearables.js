import * as T from 'three';
import { geometry, group, mat, mesh, oval, pipe, plate } from '../core/geometry.js';

const hatTemplates = new Map(), accessoryTemplates = new Map();
const torus = new T.TorusGeometry(1, 0.10, 8, 32);

function brim(parent, x, y, z, rx, rz, color) {
  return oval(parent, x, y, z, rx, 0.026, rz, color);
}

function wovenBrim(parent, color) {
  const shape = new T.Shape();
  shape.absellipse(0, -0.032, 0.56, 0.43, 0, 2 * Math.PI, false);
  for (const side of [-1, 1]) {
    const earSlot = new T.Path();
    earSlot.absellipse(side * 0.268, 0.076, 0.142, 0.096, 0, 2 * Math.PI, true);
    shape.holes.push(earSlot);
  }
  const frame = new T.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: false, curveSegments: 21 });
  frame.rotateX(-Math.PI / 2);
  return mesh(parent, frame, mat(color, { roughness: 0.92 }), 0, 0.383, 0);
}

function ring(parent, x, y, z, rx, ry, color) {
  const frame = mesh(parent, torus, color, x, y, z);
  frame.scale.set(rx, ry, 0.11);
  return frame;
}

function star(parent, x, y, z, radius, color) {
  const outline = Array.from({ length: 10 }, (_, i) => {
    const angle = Math.PI * (0.5 + i / 5), r = i % 2 ? radius * 0.48 : radius;
    return [x + r * Math.cos(angle), y + r * Math.sin(angle)];
  });
  return plate(parent, outline, 0.023, color, z);
}

function capSurface(parent, sections, color) {
  const vertices = [], indices = [], n = 24;
  for (const [i, [x, y, z, rx, rz]] of sections.entries()) {
    for (let j = 0; j < n; j++) {
      const a = j * 2 * Math.PI / n;
      vertices.push(x + rx * Math.cos(a), y, z + rz * Math.sin(a));
      if (i) {
        const p = (i - 1) * n + j, q = (i - 1) * n + (j + 1) % n;
        indices.push(p, p + n, q, q, p + n, q + n);
      }
    }
  }
  return mesh(parent, geometry(vertices, indices), mat(color, { roughness: 0.91, side: T.DoubleSide }));
}

function makeHat(parent, { id, colors: [main, trim] }) {
  switch (id) {
    case 'aviator': {
      oval(parent, 0, 0.31, -0.065, 0.297, 0.141, 0.278, main);
      pipe(parent, [[0, 0.353, 0.204], [0, 0.438, 0.069], [0, 0.446, -0.12], [0, 0.358, -0.306]], 0.012, trim);
      for (const side of [-1, 1]) {
        const flap = oval(parent, 0.331 * side, 0.17, -0.096, 0.083, 0.156, 0.130, main);
        flap.rotation.z = -side * 0.12;
        oval(parent, 0.376 * side, 0.075, -0.063, 0.022, 0.031, 0.030, trim);
      }
      break;
    }
    case 'sunhat': {
      oval(parent, 0, 0.485, -0.021, 0.247, 0.124, 0.238, main);
      brim(parent, 0, 0.445, -0.021, 0.251, 0.244, trim);
      const wide = group(parent);
      wide.name = '遮阳帽宽檐';
      wovenBrim(wide, main);
      for (const offset of [-0.018, 0.018])
        pipe(wide, [[-0.34, 0.405, 0.207 + offset], [-0.05, 0.405, 0.350 + offset], [0.25, 0.405, 0.302 + offset]], 0.005, 0xb38e51);
      const folded = brim(parent, 0, 0.404, 0.092, 0.249, 0.177, main);
      folded.name = '伞降收折帽檐';
      folded.visible = false;
      break;
    }
    case 'beanie': {
      oval(parent, 0, 0.418, -0.035, 0.273, 0.202, 0.260, main);
      oval(parent, 0, 0.411, -0.019, 0.28, 0.064, 0.261, trim);
      oval(parent, 0, 0.636, -0.042, 0.077, 0.067, 0.070, trim);
      for (let i = -3; i <= 3; i++) {
        const angle = i * 0.37, x = Math.sin(angle), z = Math.cos(angle);
        pipe(parent, [[x * 0.266, 0.441, z * 0.248 - 0.035], [x * 0.242, 0.515, z * 0.225 - 0.035], [x * 0.155, 0.579, z * 0.142 - 0.035]], 0.008, 0x55798c);
      }
      break;
    }
    case 'cap': {
      oval(parent, 0, 0.348, -0.014, 0.285, 0.13, 0.253, main);
      brim(parent, 0, 0.308, 0.28, 0.262, 0.172, main).rotation.x = 0.14;
      oval(parent, 0, 0.416, 0.199, 0.079, 0.035, 0.016, trim);
      pipe(parent, [[-0.20, 0.313, 0.376], [0, 0.323, 0.453], [0.20, 0.313, 0.376]], 0.008, trim);
      break;
    }
    case 'sleepcap': {
      capSurface(parent, [[0, 0.389, 0, 0.262, 0.241], [0.09, 0.55, -0.03, 0.196, 0.183],
        [0.17, 0.645, -0.105, 0.133, 0.134], [0.26, 0.669, -0.245, 0.084, 0.072],
        [0.318, 0.596, -0.32, 0.029, 0.031]], main);
      brim(parent, 0, 0.389, 0, 0.27, 0.25, 0xe2d5ed);
      oval(parent, 0.318, 0.585, -0.334, 0.065, 0.062, 0.066, trim);
      star(parent, 0.08, 0.489, 0.191, 0.032, trim);
      break;
    }
    case 'beret': {
      oval(parent, -0.05, 0.41, -0.012, 0.288, 0.11, 0.253, main).rotation.z = -0.19;
      oval(parent, 0, 0.377, -0.012, 0.228, 0.041, 0.22, 0x703d42);
      oval(parent, -0.12, 0.515, -0.035, 0.028, 0.049, 0.027, main).rotation.z = 0.25;
      star(parent, -0.085, 0.436, 0.225, 0.052, trim);
      break;
    }
  }
}

function makeAccessory(parent, { id, colors: [main, trim, highlight] }) {
  switch (id) {
    case 'goggles': {
      pipe(parent, [[-0.43, 0.258, -0.04], [-0.29, 0.274, 0.254], [0, 0.280, 0.341], [0.29, 0.274, 0.254], [0.43, 0.258, -0.04]], 0.026, main);
      for (const side of [-1, 1]) {
        ring(parent, side * 0.17, 0.278, 0.325, 0.106, 0.065, trim).rotation.y = side * 0.24;
        oval(parent, side * 0.17, 0.278, 0.319, 0.096, 0.057, 0.033, highlight).rotation.y = side * 0.24;
        oval(parent, side * 0.17 - 0.021, 0.295, 0.349, 0.021, 0.008, 0.006, 0xe6efe6);
      }
      break;
    }
    case 'flower': {
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 2 / 5;
        oval(parent, 0.354 + 0.049 * Math.cos(a), 0.448 + 0.049 * Math.sin(a), -0.002, 0.047, 0.028, 0.020, main).rotation.z = a;
      }
      oval(parent, 0.354, 0.448, 0.025, 0.028, 0.028, 0.016, trim);
      break;
    }
    case 'earmuffs': {
      pipe(parent, [[-0.407, 0.17, -0.17], [-0.387, 0.34, -0.244], [0, 0.46, -0.279], [0.387, 0.34, -0.244], [0.407, 0.17, -0.17]], 0.033, main);
      for (const side of [-1, 1]) {
        oval(parent, side * 0.381, 0.146, -0.122, 0.101, 0.136, 0.113, main);
        oval(parent, side * 0.438, 0.146, -0.124, 0.064, 0.108, 0.087, trim);
      }
      break;
    }
    case 'bow': {
      for (const side of [-1, 1])
        oval(parent, side * 0.11, -0.40, 0.366, 0.106, 0.062, 0.046, main).rotation.z = side * 0.25;
      oval(parent, 0, -0.397, 0.408, 0.049, 0.045, 0.030, trim);
      break;
    }
    case 'spectacles': {
      for (const side of [-1, 1]) {
        ring(parent, side * 0.154, 0.13, 0.318, 0.111, 0.118, main).rotation.y = side * 0.36;
        pipe(parent, [[side * 0.258, 0.16, 0.28], [side * 0.337, 0.158, 0.175], [side * 0.372, 0.11, 0.04]], 0.013, main);
      }
      pipe(parent, [[-0.045, 0.143, 0.360], [0, 0.165, 0.371], [0.045, 0.143, 0.36]], 0.013, trim);
      break;
    }
    case 'star':
      star(parent, -0.334, 0.454, 0.008, 0.081, main);
      oval(parent, -0.334, 0.454, 0.025, 0.018, 0.018, 0.009, trim);
      break;
    case 'bandana': {
      pipe(parent, [[-0.294, -0.37, 0.036], [-0.236, -0.39, 0.222], [0, -0.424, 0.352], [0.236, -0.39, 0.222], [0.294, -0.37, 0.036]], 0.033, main);
      mesh(parent, geometry([-.23, -.395, .257, .22, -.395, .266, .155, -.53, .405, .071, -.57, .424, -.135, -.478, .373], [0, 1, 2, 0, 2, 4, 4, 2, 3]), mat(main, { side: T.DoubleSide, roughness: 0.9 }));
      pipe(parent, [[0.15, -0.512, 0.414], [0.068, -0.553, 0.426], [-0.124, -0.471, 0.378]], 0.008, trim);
      break;
    }
    case 'headset':
      oval(parent, -0.38, 0.133, -0.1, 0.086, 0.102, 0.074, main);
      oval(parent, -0.440, 0.146, -0.105, 0.034, 0.065, 0.052, trim);
      pipe(parent, [[-0.442, 0.114, -0.03], [-0.445, -0.037, 0.095], [-0.276, -0.111, 0.424]], 0.015, main);
      oval(parent, -0.251, -0.113, 0.47, 0.056, 0.032, 0.034, main);
      break;
  }
}

export function wearable(slot, item) {
  if (item.id === 'none') return null;
  const templates = slot === 'hat' ? hatTemplates : accessoryTemplates;
  if (!templates.has(item.id)) {
    const root = new T.Group();
    root.name = item.name;
    group(root).name = `${item.id}-mount`;
    (slot === 'hat' ? makeHat : makeAccessory)(root.children[0], item);
    templates.set(item.id, root);
  }
  return templates.get(item.id).clone(true);
}

export function setParachuteHeadwear(pilot, deployed) {
  const anchor = pilot.getObjectByName('衣柜头饰');
  const wide = anchor?.getObjectByName('遮阳帽宽檐');
  if (!wide) return;
  wide.visible = !deployed;
  anchor.getObjectByName('伞降收折帽檐').visible = deployed;
}
