import { $ } from '../core/renderer.js';
import { V, angle } from '../core/math.js';
import {
  colorsNow,
  mapDepth,
  mapWidth,
  regionPaint,
  regionWeights,
  regions,
  worldDelta,
} from '../world/regions.js';
import { landforms, sea, sky } from '../world/terrain.js';
import { release } from './input-reset.js';
const toolsMenu = $('toolsMenu');
import { airborne, forward } from '../simulation/flight-context.js';
import { rig, sun } from '../models/aircraft.js';
import { flightState } from '../state/session.js';
import { impact } from '../state/impact.js';
import { rescue } from '../models/parachutist.js';
import { windAt, windWork } from '../world/wind.js';
import { inspecting } from './gallery.js';
import { gridReference, updateCompass } from './compass.js';

const nav = $('navDialog'),
  currentRegion = $('regionNow'),
  routeRead = $('routeRead');

let lastArrow = 0, heading = Math.PI / 2;

const routeText = $('routeText'),
  arrow = $('routeArrow'),
  navHeading = V();

let navTarget = -1,
  currentZone = -1,
  navTick = 0;

const chart = $('chartField'),
  chartPlayer = $('chartPlayer');

const coastColors = ['#799878', '#8fac6c', '#94a59e', '#c19971'];

function chartPosition(element, x, z) {
  element.style.left = 50 + (100 * worldDelta(x, mapWidth)) / mapWidth + '%';
  element.style.top = 50 + (100 * worldDelta(z, mapDepth)) / mapDepth + '%';
}

for (const island of landforms) {
  const { x, z, biome, outline } = island.userData;
  // Repeat shorelines across the seam just as the flight world repeats.
  for (const shift of [-mapWidth, 0, mapWidth]) {
    const points = outline.map(([dx, dz]) => [
      50 + (100 * (x + dx + shift)) / mapWidth,
      50 + (100 * (z + dz)) / mapDepth,
    ]);
    if (points.every((p) => p[0] < 0) || points.every((p) => p[0] > 100)) continue;
    const shape = document.createElement('i');
    shape.className = 'chartIslet';
    shape.setAttribute('aria-hidden', 'true');
    shape.style.setProperty('--coast', coastColors[biome]);
    shape.style.clipPath =
      'polygon(' +
      points.map(([px, pz]) => px.toFixed(2) + '% ' + pz.toFixed(2) + '%').join(',') +
      ')';
    chart.prepend(shape);
  }
}

const chartPins = [];
for (const [axis,labels] of [['col','ABCDEFGH'],['row','123456']]) {
  for (const [index,label] of [...labels].entries()) {
    const mark = document.createElement('small');
    mark.className = 'chartGrid ' + axis;
    mark.setAttribute('aria-hidden','true');
    mark.textContent = label;
    mark.style[axis === 'col' ? 'left' : 'top'] = (index + .5) / labels.length * 100 + '%';
    chart.append(mark);
  }
}

const regionButtons = regions.map((r, i) => {
  const b = document.createElement('button'),
    name = document.createElement('strong'),
    distance = document.createElement('small');
  name.textContent = r.name;
  b.append(name, distance);
  b.style.setProperty('--swatch', coastColors[i]);
  b.onclick = () => {
    navTarget = i;
    navTick = 0;
    nav.close();
  };
  $('regionChoices').append(b);
  const pin = document.createElement('button');
  pin.className = 'chartPin';
  pin.append(document.createElement('span'));
  pin.title = r.name;
  pin.setAttribute('aria-label', '导航至' + r.name);
  pin.onclick = () => b.click();
  chartPosition(pin, r.x, r.z);
  chart.append(pin);
  chartPins.push(pin);
  return b;
});

function updateChart(pos) {
  chartPosition(chartPlayer, pos.x, pos.z);
  $('chartLocation').textContent = '当前位置 ' + gridReference(pos.x,pos.z);
  $('clearRoute').disabled = navTarget < 0;
  regions.forEach((r, i) => {
    const dx = worldDelta(r.x - pos.x, mapWidth),
      dz = worldDelta(r.z - pos.z, mapDepth),
      dist = Math.hypot(dx, dz);
    regionButtons[i].lastElementChild.textContent =
      dist < 18 ? '已抵达' : (dist * 0.008).toFixed(1) + ' km';
    for (const button of [regionButtons[i], chartPins[i]])
      button.setAttribute('aria-pressed', String(i === navTarget));
  });
}

function climateAt(p, dt) {
  let closest = 0,
    sum = 0,
    best = Infinity;
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i],
      dx = worldDelta(r.x - p.x, mapWidth),
      dz = worldDelta(r.z - p.z, mapDepth),
      d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      closest = i;
    }
    regionWeights[i] = 1 / (1 + d / 7000) ** 3;
    sum += regionWeights[i];
  }
  for (let k = 0; k < 4; k++) {
    const c = colorsNow[k];
    c.setRGB(0, 0, 0);
    for (let i = 0; i < regions.length; i++) {
      const w = regionWeights[i] / sum,
        b = regionPaint[i][k];
      c.r += w * b.r;
      c.g += w * b.g;
      c.b += w * b.b;
    }
  }
  sky.material.uniforms.zen.value.copy(colorsNow[0]);
  sky.material.uniforms.low.value.copy(colorsNow[1]);
  sky.material.uniforms.below.value.copy(colorsNow[2]);
  sea.material.uniforms.localWater.value.copy(colorsNow[2]);
  sun.color.copy(colorsNow[3]);
  if (closest !== currentZone) {
    currentZone = closest;
    currentRegion.textContent = regions[closest].name;
  }
  if (airborne()) navHeading.copy(forward).applyQuaternion(rig.quaternion);
  else if (flightState.mode !== 'crashed') navHeading.set(0, 0, 1).applyQuaternion(rescue.quaternion);
  if (Math.hypot(navHeading.x,navHeading.z) > .02) heading = Math.atan2(navHeading.x,-navHeading.z);
  const target = regions[navTarget];
  const dx = target ? worldDelta(target.x-p.x,mapWidth) : 0;
  const dz = target ? worldDelta(target.z-p.z,mapDepth) : 0;
  const dist = Math.hypot(dx,dz), targetAngle = Math.atan2(dx,-dz);
  updateCompass(p, heading, target && dist >= 18 ? targetAngle : null);
  navTick -= dt;
  if (navTick > 0) return;
  navTick = 0.18;
  routeRead.hidden = navTarget < 0;
  if (navTarget >= 0) {
    const r = target, bearing = (Math.round(targetAngle * 180 / Math.PI) + 360) % 360;
    lastArrow += angle(targetAngle - heading - lastArrow);
    arrow.style.setProperty('--bearing',lastArrow+'rad');
    arrow.hidden = dist < 18;
    routeText.textContent =
      dist < 18
        ? r.name + ' · 已抵达'
        : r.name +
          ' · ' +
          ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(bearing / 45) % 8] +
          ' ' +
          String(bearing).padStart(3, '0') +
          '° · ' +
          (dist * 0.008).toFixed(1) +
          ' km';
  }
  regionButtons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === navTarget)));
}

function bindNavigation() {
  $('regionShortcut').onclick = () => {
    toolsMenu.open = false;
    release();
    const pos = airborne()
      ? rig.position
      : flightState.mode === 'crashed'
        ? impact.pos
        : rescue.position;
    windAt(pos.x, pos.y, pos.z, flightState.clock, windWork);
    const degrees = (Math.round((Math.atan2(windWork.x, -windWork.z) * 180) / Math.PI) + 360) % 360;
    $('windRead').textContent =
      '此处风吹向 ' +
      ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(degrees / 45) % 8] +
      ' · ' +
      (windWork.length() * 8).toFixed(1) +
      ' m/s';
    updateChart(pos);
    nav.showModal();
  };
  $('clearRoute').onclick = () => {
    navTarget = -1;
    navTick = 0;
    nav.close();
  };
  nav.addEventListener('close', () => {
    release();
    ($('flightHeader').inert ? $('foldHeader') : inspecting ? toolsMenu.querySelector('summary') : $('regionShortcut')).focus({
      preventScroll: true,
    });
  });
}

export { bindNavigation, climateAt, nav };
