import { getPilotProfile, getPilotStorageStatus, updatePilotProfile, subscribePilotProfile } from '../club/personal/profile.js';
import { feedback } from './feedback.js';
import { release } from './input-reset.js';
import { actionForKey } from './input-bindings.js';

let hiddenOnce = false;
export function restoreDesktopHints() {
  hiddenOnce = false;
  updatePilotProfile({ controls: { desktopHints: true, flightHints: true } });
}
export function bindDesktopHints() {
  const button = document.getElementById('dismissHints');
  const bar = button.parentElement;
  const hints = document.getElementById('controlHints');
  hints.tabIndex = 0;
  hints.addEventListener('keydown', event => {
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        hints.scrollWidth <= hints.clientWidth) return;
    switch (event.key) {
      case 'ArrowLeft': hints.scrollLeft -= 48; break;
      case 'ArrowRight': hints.scrollLeft += 48; break;
      case 'Home': hints.scrollLeft = 0; break;
      case 'End': hints.scrollLeft = hints.scrollWidth; break;
      default: return;
    }
    event.preventDefault();
  });
  const choices = document.createElement('div');
  choices.id = 'hintChoices';
  choices.hidden = true;
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', '隐藏操作说明条');
  const topLayer = typeof choices.showPopover === 'function';
  if (topLayer) choices.popover = 'manual';
  choices.innerHTML = '<button type="button">关闭一次</button><button type="button">永久关闭</button>';
  bar.append(choices);
  function close(refocus = false) {
    if (choices.hidden) return;
    choices.hidden = true;
    if (topLayer) choices.hidePopover();
    button.setAttribute('aria-expanded', 'false');
    if (refocus) button.focus();
  }
  function positionChoices() {
    if (choices.hidden) return;
    const anchor = button.getBoundingClientRect();
    if (!anchor.width || !anchor.height) return close();
    if (!topLayer) return;
    const gap = 7;
    const left = Math.min(anchor.left, document.documentElement.clientWidth - choices.offsetWidth - gap);
    const above = anchor.top - choices.offsetHeight - gap;
    choices.style.left = Math.round(Math.max(gap, left)) + 'px';
    choices.style.top = Math.round(above >= gap ? above : anchor.bottom + gap) + 'px';
  }
  function sync(profile) {
    const hidden = hiddenOnce || profile.controls.desktopHints === false;
    bar.classList.toggle('desktop-hidden', hidden);
    if (hidden) close();
  }
  button.onclick = () => {
    if (!choices.hidden) return close(true);
    release();
    choices.hidden = false;
    if (topLayer) choices.showPopover();
    positionChoices();
    button.setAttribute('aria-expanded', 'true');
    choices.firstElementChild.focus();
  };
  choices.onclick = e => {
    if (!e.target.matches('button')) return;
    if (e.target === choices.firstElementChild) hiddenOnce = true;
    else {
      updatePilotProfile({ controls: { desktopHints: false } });
      const status = getPilotStorageStatus();
      if (status === 'future') feedback('本次已关闭，已保留新版存档');
      if (status === 'unavailable') feedback('本次已关闭，浏览器无法保存');
    }
    sync(getPilotProfile());
    const target = document.querySelector('#flightHeader[inert]') ? document.getElementById('foldHeader') : document.querySelector('#toolsMenu summary');
    target.focus({ preventScroll: true });
  };
  bar.addEventListener('keydown', event => {
    if (choices.hidden) return;
    if (actionForKey(event.code) === 'Escape') { event.preventDefault(); close(true); }
    if (event.key !== 'Tab') event.stopPropagation();
  });
  bar.addEventListener('focusout', event => { if (!bar.contains(event.relatedTarget)) close(); });
  document.addEventListener('pointerdown', e => { if (!bar.contains(e.target)) close(); });
  window.addEventListener('resize', positionChoices);
  window.addEventListener('blur', () => close());
  subscribePilotProfile(sync);
  sync(getPilotProfile());
}
