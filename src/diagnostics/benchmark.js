import { flightState, viewState } from '../state/session.js';
import { refresh } from '../ui/instruments.js';
import { resetSmoke } from '../effects/trails.js';
import { renderer } from '../core/renderer.js';
import { TAU, clamp } from '../core/math.js';
import { rig } from '../models/aircraft.js';
import { velocity } from '../simulation/flight-context.js';
import { quality } from '../ui/quality.js';

// Open in an independent page so profiling never moves the player's aircraft.
const perfMode = location.hash === '#flight-check',
  perfNames = ['港口低空', '穿过云层', '贴近雪峰'];

const perfPaths = [
  [-55, 14, -36, 20, 17, -28],
  [20, 35, 1, 77, 36, 3],
  [515, 95, -184, 604, 104, -192],
];

let perfIndex = -1,
  perfStart = 0,
  perfPrevious = 0,
  perfSamples = [],
  perfCalls = [],
  perfResults = [],
  perfDone = false;

const testDisplay = document.createElement('section');

function setupPerf() {
  document.body.classList.add('testing');
  testDisplay.id = 'perfDisplay';
  testDisplay.setAttribute('aria-label', '试飞帧率');
  document.querySelector('.stage').append(testDisplay);
  flightState.mode = 'manual';
  viewState.camMode = 3;
  refresh();
  document.addEventListener('visibilitychange', () => {
    perfStart = perfPrevious = 0;
    perfSamples = [];
    perfCalls = [];
  });
}

function perfFlight(now, dt) {
  if (perfDone || document.hidden) return;
  if (!perfStart) {
    perfIndex = Math.max(0, perfIndex);
    perfStart = now;
    perfPrevious = now;
    viewState.first = true;
    resetSmoke();
  }
  const elapsed = (now - perfStart) / 1000,
    gap = now - perfPrevious;
  perfPrevious = now;
  if (elapsed > 1.8 && gap > 0) {
    perfSamples.push(gap);
    perfCalls.push(renderer.info.render.calls);
  }
  const path = perfPaths[perfIndex],
    u = clamp(elapsed / 7.5, 0, 1),
    dx = path[3] - path[0],
    dy = path[4] - path[1],
    dz = path[5] - path[2];
  flightState.heading = Math.atan2(-dz, dx);
  rig.rotation.set(
    0.06 * Math.sin(u * TAU),
    flightState.heading,
    Math.atan2(dy, Math.hypot(dx, dz)),
    'YZX',
  );
  rig.position.set(path[0] + dx * u, path[1] + dy * u, path[2] + dz * u);
  velocity.set(dx, dy, dz).multiplyScalar(1 / 7.5);
  flightState.actualSpeed = velocity.length();
  testDisplay.textContent =
    '性能试飞 · ' +
    perfNames[perfIndex] +
    '　' +
    Math.min(100, Math.round((elapsed / 7.5) * 100)) +
    '%';
  if (elapsed < 7.5 || !perfSamples.length) return;
  const sorted = perfSamples.slice().sort((a, b) => a - b);
  perfResults.push({
    name: perfNames[perfIndex],
    fps: Math.round(((1000 * sorted.length) / perfSamples.reduce((a, b) => a + b, 0)) * 10) / 10,
    p95: Math.round(sorted[Math.ceil(sorted.length * 0.95) - 1]),
    frames: sorted.length,
    calls: Math.round(perfCalls.reduce((a, b) => a + b, 0) / sorted.length),
    qualityMode: quality.mode,
    qualityLevel: quality.level,
    pixelRatio: renderer.getPixelRatio(),
    buffer: [renderer.domElement.width, renderer.domElement.height],
    triangles: renderer.info.render.triangles,
  });
  perfIndex++;
  perfStart = perfPrevious = 0;
  perfCalls = [];
  perfSamples = [];
  if (perfIndex === perfNames.length) {
    perfDone = true;
    const heading = document.createElement('strong');
    heading.textContent = '性能试飞结果';
    const list = document.createElement('div');
    for (const item of perfResults) {
      const row = document.createElement('p');
      row.textContent = item.name + '　' + item.fps + ' FPS　P95 ' + item.p95 + ' ms';
      list.append(row);
    }
    const note = document.createElement('small');
    note.textContent = 'P95 为 95% 帧未超过的耗时，越低越流畅。';
    const again = document.createElement('button');
    again.textContent = '再测一次';
    again.onclick = () => location.reload();
    const back = document.createElement('button');
    back.textContent = '返回飞行';
    back.onclick = () => {
      const url = new URL(location.href);
      url.hash = '';
      location.replace(url.href);
      location.reload();
    };
    testDisplay.replaceChildren(back, heading, list, note, again);
    testDisplay.dataset.results = JSON.stringify(perfResults);
  }
}

export { perfDone, perfFlight, perfMode, setupPerf };
