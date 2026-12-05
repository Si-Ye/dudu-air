import { $ } from '../core/renderer.js';
import { padInput, clearPadInput } from '../state/gamepad.js';
import { flightState } from '../state/session.js';
import { uiState } from '../state/ui.js';
import { airborne } from '../simulation/flight-context.js';
import { actionKey, manualCam, orbitBy } from './controls.js';
import { inspecting } from './gallery.js';
import { perfMode } from '../diagnostics/benchmark.js';
import { isImmersive } from './immersion.js';

let slot = -1, previous = 0, lastContext = '', suppressed = 0, blocked = false;
import { axis,ySign,detectRumble,rumble } from '../club/input-settings.js';
import { unlockAudio } from '../club/audio/manager.js';
import { clubPad } from '../club/client/index.js';
import { soloFlare } from '../club/flares.js';
import { bindInputDeviceTracking, inputDeviceLabel, noteGamepadInput, noteGamepadUnavailable, onInputDevice } from './input-device.js';
import { axisActions, axisValue, controllerActions, physicalButton, renderBindingLabels, setNumberedController } from './input-bindings.js';
import { captureGamepadBinding, gamepadBindingPending } from './input-binding-capture.js';
function wheelInput(axes,pressed) {
  const wheel=$('stuntWheel'), acts=[...wheel.querySelectorAll('.act')];
  if(pressed(1)||pressed(3)){wheel.close();return;}
  let index=Math.max(0,acts.indexOf(document.activeElement));
  const [x,y]=axes;
  const direction=Number(pressed(15)||pressed(13))-Number(pressed(14)||pressed(12));
  if(direction)index=(index+direction+6)%6;
  else if(Math.hypot(x,y)>.55)index=(Math.round(Math.atan2(x,-y)/(Math.PI/3))+6)%6;
  const selected=acts[index];
  acts.forEach((b,i)=>b.classList.toggle('padSelected',i===index));
  selected.focus({preventScroll:true});
  if(pressed(0))selected.click();
}
const buttonBit = i => 1 << i;
const allActionButtons = (1 << controllerActions.length) - 1;

const hintAxes = [0, 0, 0, 0];
let requireNeutralAxes = false;

function showInputHints(device) {
  $('keyboardHints').hidden = device !== 'keyboard';
  $('padHints').hidden = device !== 'gamepad';
  $('touchHints').hidden = device !== 'touch';
  const strip = $('controlHints');
  strip.setAttribute('aria-label', inputDeviceLabel[device]);
  strip.scrollLeft = 0;
}

export function bindInputHints() {
  bindInputDeviceTracking();
  onInputDevice(showInputHints);
  renderBindingLabels();
  document.addEventListener('dudu-gamepad-labels', renderBindingLabels);
  window.addEventListener('gamepaddisconnected', event => {
    if (event.gamepad?.index !== slot) return;
    forgetPad();
    noteGamepadUnavailable();
  });
  document.addEventListener('dudu-orientation-change', () => {
    suppressed = allActionButtons;
    requireNeutralAxes = slot !== -1;
  });
  document.addEventListener('dudu-bindings-change', () => {
    renderBindingLabels();
    suppressed = allActionButtons;
    requireNeutralAxes = slot !== -1;
    clearPadInput();
  });
}

function updatePadHints(axes, newPress) {
  let active = Boolean(newPress);
  for (let i = 0; i < hintAxes.length; i++) {
    const value = axes[i], last = hintAxes[i];
    if (Math.abs(value) >= .28 && (Math.abs(last) < .21 || Math.abs(value - last) >= .18)) active = true;
    if (Math.abs(value) < .21 || active) hintAxes[i] = value;
  }
  if (active) noteGamepadInput();
}

function menuInput(panel, pressed) {
  if (pressed(1) || pressed(8)) {
    if (panel.tagName === 'DIALOG') { if(panel.dispatchEvent(new Event('cancel',{cancelable:true})))panel.close(); }
    else if (uiState.photo) $('photoBack').click();
    else if (inspecting) $('backModel').click();
    else $('toolsMenu').open = false;
    return;
  }
  const options = [...panel.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled),summary,a[href]')]
    .filter(item => item.getClientRects().length && !item.closest('[inert]'));
  if (!options.length) return;
  const active = document.activeElement;
  let index = options.indexOf(active);
  const direction = Number(pressed(13) || pressed(15)) - Number(pressed(12) || pressed(14));
  if (direction) {
    if(active?.type==='range' && (pressed(14)||pressed(15))){
      if(direction>0)active.stepUp();else active.stepDown();
      active.dispatchEvent(new Event('input',{bubbles:true}));
    } else if (active?.tagName === 'SELECT' && (pressed(14) || pressed(15))) {
      active.selectedIndex = (active.selectedIndex + direction + active.length) % active.length;
      active.dispatchEvent(new Event('change', {bubbles:true}));
    } else {
      index = index < 0 ? 0 : (index + direction + options.length) % options.length;
      options[index].focus();
    }
  } else if (pressed(0)) {
    const selected = options[Math.max(index, 0)];
    if (selected.tagName === 'SELECT') {
      selected.selectedIndex = (selected.selectedIndex + 1) % selected.length;
      selected.dispatchEvent(new Event('change', {bubbles:true}));
    } else selected.click();
  }
}

function forgetPad() {
  clearPadInput();
  detectRumble(null);
  slot = -1;
  previous = suppressed = 0;
  lastContext = '';
  hintAxes.fill(0);
  requireNeutralAxes = false;
}

export function pollGamepad(dt) {
  if (blocked || !navigator.getGamepads || perfMode) return;
  if (document.hidden || !document.hasFocus()) { forgetPad(); return; }
  let pads;
  try { pads = navigator.getGamepads(); }
  catch { blocked = true; forgetPad(); return; } // Embedded page with gamepad permission disabled.
  if (gamepadBindingPending()) {
    for (const device of pads) {
      if (device?.connected && captureGamepadBinding(device, captured => {
        slot = captured.index;
        setNumberedController(captured.mapping !== 'standard');
      })) break;
    }
    previous = suppressed = allActionButtons;
    requireNeutralAxes = true;
    clearPadInput();
    return;
  }
  let pad = pads[slot];
  if (!pad?.connected) {
    const connected = Array.from(pads).filter(item => item?.connected);
    pad = connected.find(item => item.mapping === 'standard') ?? connected[0];
  }
  if (!pad) {
    if (slot !== -1) forgetPad();
    noteGamepadUnavailable();
    return;
  }
  setNumberedController(pad.mapping !== 'standard');
  let buttons = 0;
  for (let i = 0; i < controllerActions.length; i++) {
    const physical = pad.buttons[physicalButton(i)];
    if (physical && (physical.pressed || physical.value > .45)) buttons |= buttonBit(i);
  }
  const mappedAxes = axisActions.map((_, index) => axisValue(pad.axes, index));
  detectRumble(pad);
  const panel = [...document.querySelectorAll('dialog[open]')].at(-1) ||
    (uiState.photo ? $('photoUI') : inspecting ? $('modelBar') : $('toolsMenu').open ? $('toolsMenu') : null);
  const context = panel?.id || (!flightState.playing ? 'paused' : airborne() ? 'flight' : flightState.mode);
  if (slot !== pad.index) {
    slot = pad.index;
    previous = buttons;
    suppressed = buttons;
    hintAxes.forEach((_, i) => { hintAxes[i] = mappedAxes[i]; });
  }
  if (lastContext !== context) suppressed |= buttons & previous;
  lastContext = context;
  suppressed &= buttons;
  const edges = buttons & ~previous & ~suppressed;
  updatePadHints(mappedAxes, edges);
  previous = buttons;
  const pressed = i => Boolean(edges & buttonBit(i));
  const held = i => Boolean(buttons & ~suppressed & buttonBit(i));
  clearPadInput();
  if(edges)unlockAudio();
  if (requireNeutralAxes && mappedAxes.every(value => Math.abs(value) < .20)) requireNeutralAxes = false;
  const axes = requireNeutralAxes ? [0, 0, 0, 0] : [axis(mappedAxes[0]), -axis(mappedAxes[1]) * ySign(),
    axis(mappedAxes[2], true), axis(mappedAxes[3], true)];
  if(panel?.id==='stuntWheel'){
    const wheelAxes = requireNeutralAxes ? [0, 0] : mappedAxes.slice(2);
    wheelInput(wheelAxes, pressed);
    return;
  }
  if (!panel && clubPad(pad,pressed,held,dt,axes))return;
  if (panel) { menuInput(panel, pressed); return; }
  if(pressed(15)){soloFlare();return;}
  if(pressed(6))rumble(45);
  if (pressed(9)) { actionKey('Space'); return; }
  if (!isImmersive() && pressed(8)) { $('regionShortcut').click(); return; }
  if (!isImmersive() && pressed(12)) {
    if ($('flightHeader').inert) $('foldHeader').click();
    $('toolsMenu').open = true;
    $('toolsMenu').querySelector('summary').focus();
    return;
  }
  if (!isImmersive() && pressed(13)) { actionKey('KeyP'); return; }
  if (pressed(0) && !airborne()) { actionKey('KeyR'); return; }
  if (!flightState.playing) return;
  if (pressed(0)) { actionKey('KeyE'); return; }
  if (pressed(4) && airborne()) { actionKey('KeyG'); return; }
  if (pressed(1)) actionKey('KeyC');
  if (pressed(2)) actionKey('KeyF');
  if (!isImmersive() && pressed(3) && airborne()) { $('stuntToggle').click(); return; }
  if (flightState.mode === 'crashed') return;
  [padInput.x,padInput.y]=axes;
  if (airborne()) {
    if ((padInput.x || padInput.y) && flightState.mode !== 'manual') manualCam();
    padInput.boost = held(6);
    padInput.gun = held(7);
    if (pressed(5)) actionKey('KeyK');
  }
  const [, ,lookX,lookY]=axes;
  if (lookX || lookY) orbitBy(lookX * dt * 215, lookY * dt * 215);
}
