import { resetStick } from './joystick.js';
import { keys } from '../simulation/flight-context.js';
import { viewState } from '../state/session.js';
import { refresh } from './instruments.js';
import { resetTime } from '../simulation/timestep.js';
function release() {
  if (document.pointerLockElement) document.exitPointerLock();
  resetTime();
  resetStick();
  keys.clear();
  viewState.drag = null;
  refresh();
}

export { release };
