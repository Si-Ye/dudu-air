import * as T from 'three';
import { group, mat, mesh, red } from '../core/geometry.js';
import { cockpit } from './aircraft.js';

const panel = group(cockpit);
panel.name = '座舱仪表总成';
panel.position.set(0.93, 1.12, 0);
panel.rotation.set(-0.26, -Math.PI / 2, 0, 'YXZ');
panel.scale.x = 0.8;

// The enamel cowl continues down to the cockpit sill on both sides.
const shell = new T.Shape();
shell.moveTo(-0.51, -0.49);
shell.quadraticCurveTo(-0.59, -0.36, -0.575, -0.12);
shell.quadraticCurveTo(-0.59, 0.135, -0.48, 0.176);
shell.quadraticCurveTo(0, 0.25, 0.48, 0.176);
shell.quadraticCurveTo(0.59, 0.135, 0.575, -0.12);
shell.quadraticCurveTo(0.59, -0.36, 0.51, -0.49);
shell.closePath();
mesh(panel, new T.ExtrudeGeometry(shell, { depth: 0.16, bevelEnabled: false, curveSegments: 10 }),
  mat(red, { roughness: 0.35 }), 0, 0, -0.16).name = '红色珐琅仪表台';

const face = new T.Shape();
face.moveTo(-0.47, -0.223);
face.quadraticCurveTo(-0.538, -0.217, -0.538, -0.153);
face.lineTo(-0.538, 0.069);
face.quadraticCurveTo(-0.535, 0.14, -0.458, 0.153);
face.quadraticCurveTo(0, 0.213, 0.458, 0.153);
face.quadraticCurveTo(0.535, 0.14, 0.538, 0.069);
face.lineTo(0.538, -0.153);
face.quadraticCurveTo(0.538, -0.217, 0.47, -0.223);
face.closePath();

const display = document.createElement('canvas');
display.width = 864;
display.height = 326;
const ink = display.getContext('2d');
const texture = new T.CanvasTexture(display);
texture.colorSpace = T.SRGBColorSpace;
texture.generateMipmaps = false;
texture.minFilter = T.LinearFilter;
const faceGeometry = new T.ShapeGeometry(face, 10);
const positions = faceGeometry.attributes.position;
const uv = faceGeometry.attributes.uv;
for (let i = 0; i < uv.count; i++) {
  uv.setXY(i, positions.getX(i) / 1.076 + 0.5, (positions.getY(i) + 0.223) / 0.406);
}
// Keep the full set of readouts above the yoke's upper edge.
faceGeometry.scale(1, 0.78, 1).translate(0, 0.039, 0);
mesh(panel, faceGeometry, new T.MeshBasicMaterial({ map: texture, toneMapped: false }),
  0, 0, 0.001).name = '座舱主仪表';

const labelFont = '"Microsoft YaHei", "PingFang SC", system-ui, sans-serif';
const numberFont = 'Bahnschrift, "Arial Narrow", "Segoe UI", sans-serif';
const dialY = 134;
const speedX = 150, horizonX = 432, clearanceX = 714;
const color = {
  enamel: '#fff0d2',
  shadow: '#d6b689',
  ink: '#263d41',
  muted: '#4c6763',
  pointer: '#bd432c',
  brass: '#d4a467',
  sky: '#5ba4ba',
  earth: '#9a623e',
};

function circle(ctx, x, y, radius, fill) {
  ctx.fillStyle = fill;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function label(ctx, text, x, y, size, fill = color.ink, font = labelFont, width) {
  ctx.textAlign = 'center';
  ctx.fillStyle = fill;
  ctx.font = `bold ${size}px ${font}`;
  ctx.fillText(text, x, y, width);
}

function rim(ctx, x, y, radius, interior) {
  circle(ctx, x, y + 4, radius, '#ba9069');
  circle(ctx, x, y, radius, color.ink);
  circle(ctx, x, y - 1, radius - 5, color.brass);
  circle(ctx, x, y, radius - 10, interior);
}

function scaleAngle(ratio) {
  return (Math.PI * 1.45) * (ratio - 0.5);
}

function dial(ctx, x, title, caution = false) {
  rim(ctx, x, dialY, 104, color.enamel);
  for (let i = 0; i <= 16; i++) {
    const angle = scaleAngle(i / 16), major = i % 4 === 0;
    const start = major ? 73 : 80;
    ctx.strokeStyle = caution && i < 3 ? color.pointer : color.ink;
    ctx.lineWidth = major ? 3.5 : 2;
    ctx.beginPath();
    ctx.moveTo(x + start * Math.sin(angle), dialY - start * Math.cos(angle));
    ctx.lineTo(x + 88 * Math.sin(angle), dialY - 88 * Math.cos(angle));
    ctx.stroke();
  }
  label(ctx, title, x, dialY - 33, 30);
  ctx.fillStyle = '#f6dfb7';
  ctx.beginPath();
  ctx.roundRect(x - 67, dialY + 27, 134, 48, 8);
  ctx.fill();
}

function screw(ctx, x, y) {
  circle(ctx, x, y, 8, color.shadow);
  circle(ctx, x, y - 1, 6, '#fff5df');
  ctx.strokeStyle = '#9b6d46';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x - 3, y + 2);
  ctx.lineTo(x + 3, y - 3);
  ctx.stroke();
}

const backing = document.createElement('canvas');
backing.width = display.width;
backing.height = display.height;
const paint = backing.getContext('2d');
const enamel = paint.createLinearGradient(0, 0, 0, backing.height);
enamel.addColorStop(0, '#fff8e7');
enamel.addColorStop(0.74, color.enamel);
enamel.addColorStop(1, color.shadow);
paint.fillStyle = enamel;
paint.fillRect(0, 0, backing.width, backing.height);
paint.fillStyle = '#d3ad80';
paint.fillRect(68, 254, backing.width - 136, 2);
dial(paint, speedX, '速度');
rim(paint, horizonX, dialY, 104, color.sky);
dial(paint, clearanceX, '离地', true);
for (const x of [31, backing.width - 31]) {
  screw(paint, x, 71);
  screw(paint, x, 267);
}

const horizonWindow = new Path2D();
horizonWindow.arc(horizonX, dialY, 89, 0, Math.PI * 2);

function drawValue(value, unit, x) {
  ink.font = `bold 51px ${numberFont}`;
  const numberWidth = Math.min(115, ink.measureText(value).width);
  ink.font = `bold 22px ${numberFont}`;
  const unitWidth = ink.measureText(unit).width;
  const start = x - (numberWidth + unitWidth + 6) / 2;
  label(ink, value, start + numberWidth / 2, dialY + 65, 51, color.ink, numberFont, numberWidth);
  label(ink, unit, start + numberWidth + 6 + unitWidth / 2, dialY + 63, 22, color.muted, numberFont);
}

function needle(x, amount) {
  ink.save();
  ink.translate(x, dialY);
  ink.rotate(scaleAngle(T.MathUtils.clamp(amount, 0, 1)));
  ink.fillStyle = color.pointer;
  ink.beginPath();
  ink.moveTo(0, -77);
  ink.lineTo(5, 10);
  ink.lineTo(-5, 10);
  ink.fill();
  ink.restore();
  circle(ink, x, dialY, 10, color.ink);
  circle(ink, x, dialY, 4, color.brass);
}

function attitude(bank, pitch) {
  ink.save();
  ink.clip(horizonWindow);
  ink.translate(horizonX, dialY);
  ink.rotate(-bank * Math.PI / 180);
  ink.translate(0, pitch * 1.45);
  ink.fillStyle = color.earth;
  ink.fillRect(-240, 0, 480, 280);
  ink.strokeStyle = color.enamel;
  ink.lineWidth = 4;
  ink.beginPath();
  ink.moveTo(-240, 0);
  ink.lineTo(240, 0);
  for (const dy of [-60, -30, 30, 60]) {
    const mark = Math.abs(dy) === 30 ? 19 : 34;
    ink.moveTo(-mark, dy);
    ink.lineTo(mark, dy);
  }
  ink.stroke();
  ink.restore();

  ink.strokeStyle = '#ffe2a0';
  ink.lineWidth = 7;
  ink.beginPath();
  ink.moveTo(horizonX - 58, dialY);
  ink.lineTo(horizonX - 21, dialY);
  ink.lineTo(horizonX - 21, dialY + 10);
  ink.moveTo(horizonX + 58, dialY);
  ink.lineTo(horizonX + 21, dialY);
  ink.lineTo(horizonX + 21, dialY + 10);
  ink.stroke();
  circle(ink, horizonX, dialY, 5, '#ffe2a0');
}

let previous;

function drawCockpitInstruments(speed, altitude, clearance, climb, heading, bank, pitch) {
  const sample = `${speed},${altitude},${clearance},${climb},${heading},${bank},${pitch}`;
  if (sample === previous) return;
  previous = sample;
  ink.drawImage(backing, 0, 0);
  needle(speedX, speed / 800);
  needle(clearanceX, clearance / 800);
  drawValue(speed, 'km/h', speedX);
  drawValue(clearance, 'm', clearanceX);
  attitude(bank, pitch);
  label(ink, `升降 ${climb > 0 ? '+' : ''}${climb} m/s`, speedX, 294, 36, color.ink, labelFont, 219);
  label(ink, `海拔 ${altitude} m`, clearanceX, 294, 36, color.ink, labelFont, 219);
  label(ink, `${String(heading).padStart(3, '0')}°`, horizonX, 282, 40, color.ink, numberFont);
  label(ink, `俯仰 ${pitch}°  横滚 ${bank}°`, horizonX, 315, 34, color.ink, labelFont, 263);
  texture.needsUpdate = true;
}

drawCockpitInstruments(0, 0, 0, 0, 0, 0, 0);

export { drawCockpitInstruments };
