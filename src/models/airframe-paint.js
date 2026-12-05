import * as T from 'three';
import { brass, ivory, mat, mesh, navy, red } from '../core/geometry.js';
import { liveryItem } from '../club/personal/catalog.js';

const palettes = [ivory, red, navy, brass];
const paintStates = new WeakMap();
const fragments = new WeakMap();
const vertexPaint = new WeakMap();
const heroBadges = new Map();
const teamMarkers = new Map();

function markShape(outline, color) {
  const shape = new T.Shape();
  outline.forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
  shape.closePath();
  return new T.Mesh(new T.ShapeGeometry(shape), mat(color, { roughness: 0.75, side: T.DoubleSide }));
}

function disc(parent, radius, color, x = 0, y = 0, z = 0) {
  return mesh(parent, new T.CircleGeometry(radius, 28), mat(color, { roughness: 0.75, side: T.DoubleSide }), x, y, z);
}

function emblem({ id, colors: [body, main, trim, accent] }) {
  if (heroBadges.has(id)) return heroBadges.get(id).clone(true);
  const g = new T.Group();
  g.name = '涂装徽章';
  const symbol = (points, color, z = 0.010) => {
    const graphic = markShape(points, color);
    graphic.position.z = z;
    g.add(graphic);
  };
  disc(g, 0.39, trim);
  disc(g, 0.326, id === 'night' ? 0x24283c : body, 0, 0, 0.004);
  switch (id) {
    case 'seabreeze':
      symbol([[-.26,-.12],[-.18,-.02],[-.04,-.024],[.085,.062],[.185,.043],[.266,.091],[.231,-.04],[.095,-.106],[-.07,-.092],[-.17,-.176]], main);
      symbol([[-.21,-.19],[-.06,-.16],[.07,-.185],[.18,-.12],[.12,-.221],[-.02,-.24]], trim);
      disc(g, .064, accent, -.111, .128, .012);
      break;
    case 'sunrise':
      for (let i = 1; i < 6; i++) {
        const a = i * Math.PI / 6, x = Math.cos(a), y = Math.sin(a);
        symbol([[x*.16-y*.018,y*.16+x*.018],[x*.258,y*.258],[x*.16+y*.018,y*.16-x*.018]], main);
      }
      disc(g, .127, main, 0, -.018, .012);
      symbol([[-.264,-.054],[.264,-.054],[.196,-.132],[-.213,-.132]], trim, .016);
      symbol([[-.176,-.177],[.16,-.177],[.101,-.225],[-.115,-.225]], trim, .016);
      break;
    case 'mint':
      symbol([[-.20,.08],[-.025,.03],[.17,.22],[.132,.031],[.251,.078],[.125,-.065],[-.20,-.173],[-.093,-.066]], trim);
      symbol([[-.018,-.062],[.118,-.026],[.034,-.113],[-.16,-.157]], main, .014);
      disc(g, .022, accent, .137, .044, .015);
      break;
    case 'night':
      for (const [x,y,r] of [[-.135,.07,.073],[.11,.11,.046],[.18,-.087,.046],[-.055,-.14,.053]]) {
        const points = Array.from({ length: 8 }, (_, i) => {
          const a = i * Math.PI/4, s = i % 2 ? r*.32 : r;
          return [x + Math.cos(a)*s,y + Math.sin(a)*s];
        });
        symbol(points, accent);
      }
      break;
    case 'display':
      symbol([[-.27,.05],[-.14,.19],[.063,.067],[.232,.118],[.146,-.074],[.27,-.165],[.001,-.13],[-.18,-.235],[-.118,-.062]], main);
      symbol([[-.183,.052],[-.126,.116],[.093,-.037],[-.029,-.048]], accent, .016);
      break;
  }
  heroBadges.set(id, g);
  return g.clone(true);
}

function teamMarker(team) {
  if (teamMarkers.has(team)) return teamMarkers.get(team).clone(true);
  const g = new T.Group();
  const color = team === 'red' ? 0xe65543 : 0x49b9ff;
  if (team === 'red') {
    for (const [size, fill, z] of [[0.31, 0x203843, 0], [0.27, 0xfff0c8, 0.004], [0.211, color, 0.009]]) {
      const shape = markShape([[0,size],[size,0],[0,-size],[-size,0]], fill);
      shape.position.z = z;
      g.add(shape);
    }
  } else {
    disc(g, 0.282, 0x203843);
    disc(g, 0.247, 0xffefc6, 0, 0, 0.004);
    disc(g, 0.193, color, 0, 0, 0.009);
  }
  teamMarkers.set(team, g);
  return g.clone(true);
}

function getState(jet) {
  if (paintStates.has(jet)) return paintStates.get(jet);
  const state = { paint: [], badges: [], teamMarks: [], livery: '', team: null, owned: [] };
  jet.traverse(node => {
    if (node.userData.livery) state.paint.push({ node, material: node.material, geometry: node.geometry });
    if (node.userData.wingBadge) state.badges.push(node);
  });
  for (const node of fragments.get(jet) ?? []) {
    state.paint.push({ node, material: node.material, geometry: node.geometry });
  }
  paintStates.set(jet, state);
  return state;
}

export function registerLiveryFragment(jet, node) {
  if (!fragments.has(jet)) fragments.set(jet, []);
  fragments.get(jet).push(node);
}

function paintVertices(geometry, item) {
  if (!vertexPaint.has(geometry)) vertexPaint.set(geometry, new Map());
  const variants = vertexPaint.get(geometry);
  if (variants.has(item.id)) return variants.get(item.id);
  const colors = geometry.getAttribute('color').clone();
  const mask = geometry.getAttribute('liveryMask');
  const originals = palettes.map(hex => new T.Color(hex));
  const colorsByRole = item.colors.map(hex => new T.Color(hex));
  const pixel = new T.Color();
  for (let i = 0; i < colors.count; i++) {
    if (mask && !mask.getX(i)) continue;
    pixel.fromBufferAttribute(colors, i);
    const matching = originals.findIndex(color => Math.abs(color.r - pixel.r) + Math.abs(color.g - pixel.g) + Math.abs(color.b - pixel.b) < 0.001);
    if (matching < 0) continue;
    const color = colorsByRole[matching];
    colors.setXYZ(i, color.r, color.g, color.b);
  }
  // Identical paint variants share their immutable indices and attributes.
  // Paint changes only replace the color layer on the baked model.
  const copy = new T.BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) copy.setAttribute(name, attribute);
  copy.setIndex(geometry.index);
  copy.setAttribute('color', colors);
  variants.set(item.id, copy);
  return copy;
}

export function setLivery(jet, id) {
  const item = liveryItem(id);
  const state = getState(jet);
  if (state.livery === item.id) return;
  const classic = item.id === 'classic';
  const materialCache = new Map();
  const recolor = original => {
    if (classic) return original;
    const role = palettes.indexOf(original.color.getHex());
    if (role < 0) return original;
    if (!materialCache.has(original)) {
      const painted = original.clone();
      painted.color.setHex(item.colors[role]);
      materialCache.set(original, painted);
    }
    return materialCache.get(original);
  };
  const previous = state.owned;
  state.owned = [];
  for (const { node, material, geometry } of state.paint) {
    if (node.userData.livery === 'vertex') {
      node.geometry = classic ? geometry : paintVertices(geometry, item);
    } else {
      node.material = Array.isArray(material) ? material.map(recolor) : recolor(material);
    }
  }
  state.owned.push(...materialCache.values());
  for (const resource of previous) resource.dispose();
  for (const badge of state.badges) {
    badge.getObjectByName('涂装徽章')?.removeFromParent();
    for (const child of badge.children) child.visible = classic;
    if (!classic) badge.add(emblem(item));
  }
  state.livery = item.id;
}

export function setTeamMark(jet, value) {
  const team = value === 'red' || value === 'blue' ? value : null;
  const state = getState(jet);
  if (state.team === team) return;
  for (const marker of state.teamMarks) marker.removeFromParent();
  state.teamMarks = [];
  if (team) {
    for (const side of [-1, 1]) {
      for (const top of [-1, 1]) {
        const mark = teamMarker(team);
        mark.name = '队伍识别标记';
        mark.position.set(-1.94, top > 0 ? 0.05 : -0.087, side * 4.30);
        mark.rotation.x = -top * Math.PI / 2;
        jet.add(mark);
        state.teamMarks.push(mark);
      }
    }
  }
  state.team = team;
}

export function disposeAirframePaint(jet) {
  setTeamMark(jet, null);
  setLivery(jet, 'classic');
  paintStates.delete(jet);
}
