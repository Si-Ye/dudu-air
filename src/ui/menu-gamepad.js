import { controllerActions, physicalButton } from './input-bindings.js';

let startupPad = null;
export function takeStartupPad() {
  const last = startupPad;
  startupPad = null;
  return last;
}

export function navigateMenu(panel, pressed, back) {
  if (pressed(1) || pressed(8)) {
    if (panel.tagName === 'DIALOG') {
      if (panel.dispatchEvent(new Event('cancel', { cancelable: true }))) panel.close();
    } else back?.();
    return;
  }
  const options = [...panel.querySelectorAll('button:not(:disabled),select:not(:disabled),input:not(:disabled),summary,a[href]')]
    .filter(item => item.getClientRects().length && !item.closest('[inert]'));
  if (!options.length) return;
  const active = document.activeElement;
  const index = options.indexOf(active);
  const direction = Number(pressed(13) || pressed(15)) - Number(pressed(12) || pressed(14));
  if (direction) {
    if (active?.type === 'range' && (pressed(14) || pressed(15))) {
      if (direction > 0) active.stepUp();
      else active.stepDown();
      active.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (active?.tagName === 'SELECT' && (pressed(14) || pressed(15))) {
      active.selectedIndex = (active.selectedIndex + direction + active.length) % active.length;
      active.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      options[index < 0 ? 0 : (index + direction + options.length) % options.length].focus();
    }
  } else if (pressed(0)) {
    const selected = options[Math.max(index, 0)];
    if (selected.tagName === 'SELECT') {
      selected.selectedIndex = (selected.selectedIndex + 1) % selected.length;
      selected.dispatchEvent(new Event('change', { bubbles: true }));
    } else selected.click();
  }
}

export function pollStartupMenu(home, tutorial, about, secret, flightReady) {
  if (!navigator.getGamepads) return;
  let previous = 0, padIndex = -1;
  function poll() {
    if (flightReady() || !home.open) return;
    requestAnimationFrame(poll);
    if (document.hidden || !document.hasFocus()) { padIndex = -1; return; }
    let pad;
    try { pad = Array.from(navigator.getGamepads()).find(item => item?.connected); }
    catch { return; }
    if (!pad) { padIndex = -1; return; }
    let current = 0;
    for (let slot = 0; slot < controllerActions.length; slot++) {
      const button = pad.buttons[physicalButton(slot)];
      if (button?.pressed || button?.value > .45) current |= 1 << slot;
    }
    const edge = padIndex === pad.index ? current & ~previous : 0;
    previous = current;
    padIndex = pad.index;
    startupPad = { index: padIndex, buttons: current };
    if (edge) navigateMenu(secret.open ? secret : about.open ? about : tutorial.open ? tutorial : home,
      slot => Boolean(edge & (1 << slot)));
  }
  requestAnimationFrame(poll);
}
