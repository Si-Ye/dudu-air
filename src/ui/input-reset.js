import { resetStick } from './joystick.js';
import { keys } from '../simulation/flight-context.js';
import { viewState } from '../state/session.js';
import { refresh } from './instruments.js';
import { resetTime } from '../simulation/timestep.js';
import { clearPadInput } from '../state/gamepad.js';
function release() {
  if (document.pointerLockElement) document.exitPointerLock();
  resetTime();
  resetStick();
  clearPadInput();
  keys.clear();
  viewState.drag = null;
  document.dispatchEvent(new Event('dudu-input-reset'));
  refresh();
}

export { release };
