import { $ } from '../core/renderer.js';

import { playSound, setMuted, unlockAudio } from '../club/audio/manager.js';
import { rumble } from '../club/input-settings.js';
import { getPilotStorageStatus } from '../club/personal/profile.js';
const preference = 'dudu-sound';
let sound = true;
try { sound = localStorage.getItem(preference) !== 'off'; } catch {}
function buzz(ms) {
  rumble(ms);
  if (navigator.maxTouchPoints && navigator.vibrate) navigator.vibrate(ms);
}

function feedback(message) {
  $('notice').textContent = message;
  $('notice').classList.remove('visible');
  void $('notice').offsetWidth;
  $('notice').classList.add('visible');
}

export function setSound(enabled) {
  sound = enabled;
  setMuted(!sound);
  $('audio').setAttribute('aria-pressed', String(sound && !$('audio').disabled));
  if (!$('audio').disabled) $('audio').title = sound ? '关闭音效' : '打开音效';
  document.dispatchEvent(new Event('dudu-sound-change'));
  if (sound) unlockAudio();
  if (getPilotStorageStatus() === 'future') return false;
  try { localStorage.setItem(preference, sound ? 'on' : 'off'); return true; }
  catch { return false; }
}

function bindFeedback() {
  const button = $('audio');
  const Audio = window.AudioContext || window.webkitAudioContext;
  const updateButton = () => {
    button.setAttribute('aria-pressed', String(sound && !!Audio));
    button.title = Audio ? (sound ? '关闭音效' : '打开音效') : '此浏览器不支持音效';
  };
  updateButton();
  if (!Audio) {
    button.disabled = true;
    return;
  }

  setMuted(!sound);
  for (const type of ['keydown','pointerup','click'])
    window.addEventListener(type, e => { if(e.isTrusted && sound) unlockAudio(); }, {capture:true,passive:true});
  document.addEventListener('click', e=>{ if(e.target.closest?.('button') && !button.contains(e.target)) playSound('click'); });
  button.onclick = () => {
    setSound(!sound);
    if (sound) playSound('click');
  };
}
export { bindFeedback, buzz, feedback, playSound, sound };
