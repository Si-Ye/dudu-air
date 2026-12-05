import { $ } from '../core/renderer.js';
import { mapWidth, mapDepth, worldDelta } from '../world/regions.js';

const scale = $('bearingScale'), marker = $('bearingTarget'), readout = $('trackNow'), cardinal = $('cardinalNow'), grid = $('gridNow');
const directions = ['N','NE','E','SE','S','SW','W','NW'];
// The window shows 120°. Repeat the ends so north can pass the index continuously.
for (let bearing = -60; bearing <= 420; bearing += 30) {
  const tick = document.createElement('i');
  tick.style.left = (bearing / 360 * 100) + '%';
  if (bearing % 90 === 0) tick.className = 'cardinalTick';
  scale.append(tick);
}

export function gridReference(x,z) {
  const col = Math.floor((worldDelta(x,mapWidth) / mapWidth + .5) * 8);
  const row = Math.floor((worldDelta(z,mapDepth) / mapDepth + .5) * 6);
  return String.fromCharCode(65 + Math.min(col,7)) + (1 + Math.min(row,5));
}

export function updateCompass(position, heading, targetAngle) {
  const degrees = (heading * 180 / Math.PI + 360) % 360;
  scale.style.transform = 'translateX(' + (-degrees / 3.6).toFixed(2) + '%)';
  const number = String(Math.round(degrees) % 360).padStart(3,'0') + '°';
  if (readout.textContent !== number) readout.textContent = number;
  const direction = directions[Math.round(degrees / 45) % directions.length];
  if (cardinal.textContent !== direction) cardinal.textContent = direction;
  const cell = gridReference(position.x,position.z);
  if (grid.textContent !== cell) grid.textContent = cell;
  marker.hidden = targetAngle === null;
  if (!marker.hidden) {
    const offset = Math.atan2(Math.sin(targetAngle-heading),Math.cos(targetAngle-heading)) * 180 / Math.PI;
    const normalized = Math.max(-1,Math.min(1,offset / 60));
    marker.style.left = 'clamp(6px,' + (50 + 50 * normalized).toFixed(2) + '%,calc(100% - 6px))';
    marker.dataset.edge = offset < -60 ? 'left' : offset > 60 ? 'right' : '';
  }
}
