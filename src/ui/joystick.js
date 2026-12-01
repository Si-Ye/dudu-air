import { $ } from '../core/renderer.js';
import { clamp } from '../core/math.js';
import { keys } from '../simulation/flight-context.js';
import { stageMotion } from './orientation.js';
const stickPad = $('joystick'),
  knob = $('knob');

let stickId = null,
  stickX = 0,
  stickY = 0;

function resetStick() {
  const id = stickId;
  stickId = null;
  stickX = stickY = 0;
  knob.style.transform = 'translate(-50%,-50%)';
  stickPad.classList.remove('engaged');
  if (id !== null && stickPad.hasPointerCapture(id)) stickPad.releasePointerCapture(id);
}

function readStick(event, onDeflect) {
  const box = stickPad.getBoundingClientRect(),
    r = box.width * 0.34;
  let x = event.clientX - box.left - box.width / 2,
    y = event.clientY - box.top - box.height / 2;
  [x, y] = stageMotion(x, y);
  const length = Math.hypot(x, y),
    travel = Math.min(length, r),
    scale = travel / Math.max(length, 1);
  knob.style.transform = 'translate(-50%,-50%) translate(' + x * scale + 'px,' + y * scale + 'px)';
  const gain = clamp((travel / r - 0.1) / 0.9, 0, 1) / Math.max(length, 0.001);
  stickX = x * gain;
  stickY = -y * gain;
  if (stickX || stickY) onDeflect();
}

function horizontalInput() {
  return clamp(Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + stickX, -1, 1);
}

function verticalInput() {
  return clamp(Number(keys.has('KeyW')) - Number(keys.has('KeyS')) + stickY, -1, 1);
}

function bindJoystick(enabled, onDeflect) {
  stickPad.addEventListener('pointerdown', (e) => {
    if (stickId !== null || !enabled()) return;
    e.preventDefault();
    stickId = e.pointerId;
    stickPad.setPointerCapture(stickId);
    stickPad.classList.add('engaged');
    readStick(e, onDeflect);
  });
  stickPad.addEventListener('pointermove', (e) => {
    if (e.pointerId === stickId) readStick(e, onDeflect);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
    stickPad.addEventListener(type, (e) => {
      if (stickId === e.pointerId) resetStick();
    });
  window.addEventListener('resize', resetStick);
}
export { bindJoystick, stickPad, horizontalInput, verticalInput, resetStick };
