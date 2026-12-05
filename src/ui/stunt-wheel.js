import { $ } from '../core/renderer.js';
import { airborne } from '../simulation/flight-context.js';
import { flightState } from '../state/session.js';
import { uiState } from '../state/ui.js';
import { release } from './input-reset.js';
import { resetTime } from '../simulation/timestep.js';

import { clubCanFly } from '../club/client/index.js';
import { clubActive } from '../club/client/mode.js';
import { actionForKey, ariaKeyLabel, keyLabel, keyboardActions, nativeFocusKey, nativeKeyChord } from './input-bindings.js';

function closeWheel() {
  const wheel = $('stuntWheel');
  if (!uiState.wheel && !wheel.open) return false;
  uiState.wheel = false;
  if (wheel.open) wheel.close();
  $('stuntToggle').setAttribute('aria-expanded', 'false');
  return true;
}
function bindStuntWheel() {
  const acts = [...$('stuntWheel').querySelectorAll('.act')];
  const updateShortcuts = () => acts.forEach((button, index) => {
    const action = `Digit${index + 1}`;
    button.title = `${keyLabel(action)} · ${keyboardActions[action]}`;
    button.setAttribute('aria-keyshortcuts', ariaKeyLabel(action));
  });
  updateShortcuts();
  document.addEventListener('dudu-bindings-change', updateShortcuts);
  window.addEventListener('keydown', event => {
    if (!uiState.wheel || event.repeat || nativeKeyChord(event) || nativeFocusKey(event)) return;
    const action = actionForKey(event.code);
    if (!/^Digit[1-6]$/.test(action)) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    acts[Number(action.at(-1)) - 1].click();
  }, { capture: true });
  $('stuntToggle').onclick = () => {
    if (clubActive() ? !clubCanFly() : (!airborne() || uiState.photo || !flightState.playing)) return;
    release();
    uiState.wheel = true;
    $('stuntToggle').setAttribute('aria-expanded', 'true');
    $('stuntWheel').showModal();
    for(const b of acts)b.classList.remove('padSelected');
    const first=acts.find(b=>b.getAttribute('aria-pressed')==='true') || acts[0];
    first.focus({preventScroll:true});
  };
  const resumeFlight = () => { if (closeWheel()) resetTime(); };
  $('wheelClose').onclick = resumeFlight;
  $('stuntWheel').addEventListener('close', event => {
    if (!event.currentTarget.open) resumeFlight();
  });
  $('stuntWheel').addEventListener('click', event => {
    if (event.target === $('stuntWheel')) {
      const rect = event.target.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) resumeFlight();
    }
  });
  for (const button of document.querySelectorAll('.act')) button.addEventListener('click', resumeFlight);
}
export { bindStuntWheel, closeWheel };
