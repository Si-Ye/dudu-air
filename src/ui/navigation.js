import { $ } from '../core/renderer.js';
import { V, angle } from '../core/math.js';
import {
  mapDepth,
  mapWidth,
  regions,
  worldDelta,
} from '../world/regions.js';
import { landforms } from '../world/terrain.js';
import { AIRPORT } from '../club/shared/airport.js';
import { OBSERVATORY_MEADOW } from '../club/shared/observatory.js';
import { release } from './input-reset.js';
const toolsMenu = $('toolsMenu');
import { airborne, forward } from '../simulation/flight-context.js';
import { rig } from '../models/aircraft.js';
import { flightState, navigationState } from '../state/session.js';
import { routeArrivalRadius } from '../simulation/autopilot.js';
import { impact } from '../state/impact.js';
import { rescue } from '../models/parachutist.js';
import { windAt, windWork } from '../world/wind.js';
import { inspecting, modelView } from './gallery.js';
import { gridReference, updateCompass } from './compass.js';
import { clubActive } from '../club/client/mode.js';

const nav = $('navDialog'),
  currentRegion = $('regionNow'),
  routeRead = $('routeRead');

let lastArrow = 0, heading = Math.PI / 2;

const routeText = $('routeText'),
  arrow = $('routeArrow'),
  navHeading = V();

let currentZone = -1,
  navTick = 0;

const chart = $('chartField'),
  chartPlayer = $('chartPlayer'),
  regionChoices = $('regionChoices'),
  regionDistance = $('regionDistance'),
  setRoute = $('setRoute');

let chartOrigin;
let returnFocus;

const coastColors = ['#799878', '#8fac6c', '#94a59e', '#c19971', '#7b93a1'];
const kilometersPerUnit = 0.008;
const chartScaleKm = 2;
chart.parentElement.style.setProperty('--chart-aspect', mapWidth / mapDepth);
$('chartScale').style.width = (chartScaleKm / kilometersPerUnit / mapWidth * 100) + '%';

function chartPosition(element, x, z) {
  element.style.left = 50 + (100 * worldDelta(x, mapWidth)) / mapWidth + '%';
  element.style.top = 50 + (100 * worldDelta(z, mapDepth)) / mapDepth + '%';
}

for (const island of landforms) {
  const { x, z, biome, outline } = island.userData;
  // Repeat shorelines across the seam just as the flight world repeats.
  for (const shiftX of [-mapWidth, 0, mapWidth]) for (const shiftZ of [-mapDepth, 0, mapDepth]) {
    const points = outline.map(([dx, dz]) => [
      50 + (100 * (x + dx + shiftX)) / mapWidth,
      50 + (100 * (z + dz + shiftZ)) / mapDepth,
    ]);
    if (points.every((p) => p[0] < 0) || points.every((p) => p[0] > 100)) continue;
    if (points.every((p) => p[1] < 0) || points.every((p) => p[1] > 100)) continue;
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
const destinations = [...regions, AIRPORT, OBSERVATORY_MEADOW];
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

destinations.forEach((r, i) => {
  regionChoices.add(new Option(r.name, String(i)));
  if (r === OBSERVATORY_MEADOW) {
    const meadow = document.createElement('i');
    meadow.className = 'chartMeadow';
    meadow.setAttribute('aria-hidden', 'true');
    chartPosition(meadow, r.x, r.z);
    chart.append(meadow);
    return;
  }
  const pin = document.createElement('button');
  pin.className = 'chartPin';
  pin.append(document.createElement('span'));
  pin.title = r.name;
  pin.setAttribute('aria-label', '选择' + r.name);
  pin.onclick = () => selectDestination(i);
  chartPosition(pin, r.x, r.z);
  chart.append(pin);
  chartPins.push(pin);
});

function selectDestination(index) {
  const region = destinations[index];
  const distance = Math.hypot(
    worldDelta(region.x - chartOrigin.x, mapWidth),
    worldDelta(region.z - chartOrigin.z, mapDepth),
  );
  regionChoices.selectedIndex = index;
  const range = distance < routeArrivalRadius ? '已抵达' : (distance * kilometersPerUnit).toFixed(1) + ' km';
  regionDistance.textContent = region === OBSERVATORY_MEADOW ? range + ' · 接地方向 056° / 236°' : range;
  setRoute.textContent = index === navigationState.destination?.index ? '继续导航' : '开始导航';
  chartPins.forEach((pin, i) => pin.setAttribute('aria-pressed', String(i === index)));
}

function updateNavigation(p, dt, closest) {
  if (closest !== currentZone) {
    currentZone = closest;
    currentRegion.textContent = regions[closest].name;
  }
  if (airborne()) navHeading.copy(forward).applyQuaternion(rig.quaternion);
  else if (flightState.mode !== 'crashed') navHeading.set(0, 0, 1).applyQuaternion(rescue.quaternion);
  if (Math.hypot(navHeading.x,navHeading.z) > .02) heading = Math.atan2(navHeading.x,-navHeading.z);
  const { destination, arrived } = navigationState;
  const target = destination ? destinations[destination.index] : null;
  const dx = target ? worldDelta(target.x-p.x,mapWidth) : 0;
  const dz = target ? worldDelta(target.z-p.z,mapDepth) : 0;
  const dist = Math.hypot(dx,dz), targetAngle = Math.atan2(dx,-dz);
  const reached = dist < routeArrivalRadius || (flightState.mode === 'autopilot' && destination === arrived);
  updateCompass(p, heading, !clubActive() && target && !reached ? targetAngle : null);
  navTick -= dt;
  if (navTick > 0) return;
  navTick = 0.18;
  routeRead.hidden = !target;
  if (target) {
    const r = target, bearing = (Math.round(targetAngle * 180 / Math.PI) + 360) % 360;
    lastArrow += angle(targetAngle - heading - lastArrow);
    arrow.style.setProperty('--bearing',lastArrow+'rad');
    arrow.hidden = reached;
    routeText.textContent =
      reached
        ? r.name + ' · 已抵达'
        : r.name +
          ' · ' +
          ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(bearing / 45) % 8] +
          ' ' +
          String(bearing).padStart(3, '0') +
          '° · ' +
          (dist * kilometersPerUnit).toFixed(1) +
          ' km';
  }
}

function showChallengePage(show) {
  $('navMap').hidden = show;
  $('challengeRoutes').hidden = !show;
  $('navBack').hidden = !show;
  $('navTitle').textContent = show ? '穿环挑战' : '航区导航';
  nav.querySelector('form button').setAttribute('aria-label', '关闭' + $('navTitle').textContent);
}

function openNavigation(showChallenge = false) {
  if (clubActive() && (showChallenge || nav.open)) return;
  returnFocus = showChallenge && document.activeElement === $('clubEntry') ? $('clubEntry')
    : showChallenge ? toolsMenu.querySelector('summary') : $('regionShortcut');
  if (showChallenge && inspecting) modelView(false);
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
    '风吹向 ' +
    ['北', '东北', '东', '东南', '南', '西南', '西', '西北'][Math.round(degrees / 45) % 8] +
    ' · ' +
    (windWork.length() * 8).toFixed(1) +
    ' m/s';
  chartOrigin = pos;
  chartPosition(chartPlayer, pos.x, pos.z);
  $('gridNow').textContent = gridReference(pos.x, pos.z);
  $('clearRoute').disabled = !navigationState.destination;
  selectDestination(navigationState.destination?.index ?? Math.max(currentZone, 0));
  showChallengePage(showChallenge);
  nav.showModal();
}

function bindNavigation() {
  $('regionShortcut').onclick = () => openNavigation();
  regionChoices.onchange = () => selectDestination(regionChoices.selectedIndex);
  setRoute.onclick = () => {
    if (clubActive()) return;
    const index = regionChoices.selectedIndex, { x, z } = destinations[index];
    navigationState.destination = { x, z, index };
    navigationState.arrived = null;
    navTick = 0;
    nav.close();
  };
  $('navChallenge').onclick = () => {
    if (clubActive()) return;
    showChallengePage(true);
    $('challengeChoices').querySelector('button').focus();
  };
  $('navBack').onclick = () => {
    showChallengePage(false);
    $('navChallenge').focus();
  };
  $('clearRoute').onclick = () => {
    if (clubActive()) return;
    navigationState.destination = navigationState.arrived = null;
    navTick = 0;
    nav.close();
  };
  nav.addEventListener('close', () => {
    release();
    ($('flightHeader').inert ? $('foldHeader') : inspecting ? toolsMenu.querySelector('summary') : returnFocus).focus({
      preventScroll: true,
    });
  });
}

export { bindNavigation, nav, openNavigation, updateNavigation };
