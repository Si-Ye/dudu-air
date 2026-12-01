import { $ } from '../core/renderer.js';
import { airborne } from '../simulation/flight-context.js';
import { flightState } from '../state/session.js';
import { uiState } from '../state/ui.js';
import { release } from './input-reset.js';
import { resetTime } from '../simulation/timestep.js';

function closeWheel() {
  uiState.wheel = false;
  if ($('stuntWheel').open) $('stuntWheel').close();
  $('stuntToggle').setAttribute('aria-expanded', 'false');
  resetTime();
}
function bindStuntWheel() {
  $('stuntToggle').onclick = () => {
    if (!airborne() || uiState.photo || !flightState.playing) return;
    release();
    uiState.wheel = true;
    $('stuntToggle').setAttribute('aria-expanded', 'true');
    $('stuntWheel').showModal();
  };
  $('wheelClose').onclick = closeWheel;
  $('stuntWheel').addEventListener('close', closeWheel);
  $('stuntWheel').addEventListener('click', event => {
    if (event.target === $('stuntWheel')) {
      const rect = event.target.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) closeWheel();
    }
  });
  for (const button of document.querySelectorAll('.act')) button.addEventListener('click', closeWheel);
}
export { bindStuntWheel, closeWheel };
