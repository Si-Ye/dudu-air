import { $ } from '../core/renderer.js';

let toneContext = null,
  sound = false;

function tone(hz, end, duration, wave = 'sine', gain = 0.055) {
  if (!sound || !toneContext) return;
  const ctx = toneContext,
    o = ctx.createOscillator(),
    g = ctx.createGain(),
    t = ctx.currentTime;
  o.type = wave;
  o.frequency.setValueAtTime(hz, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(15, end), t + duration);
  g.gain.setValueAtTime(0.001, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.012);
  g.gain.exponentialRampToValueAtTime(0.001, t + duration);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + duration + 0.015);
}

function buzz(ms) {
  if (navigator.maxTouchPoints && navigator.vibrate) navigator.vibrate(ms);
}

function feedback(message) {
  $('notice').textContent = message;
  $('notice').classList.remove('visible');
  void $('notice').offsetWidth;
  $('notice').classList.add('visible');
}

function bindFeedback() {
  $('audio').onclick = () => {
    if (!toneContext) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) {
        feedback('此浏览器不支持音效');
        return;
      }
      toneContext = new Audio();
    }
    toneContext.resume().catch(() => {});
    sound = !sound;
    $('audio').setAttribute('aria-pressed', String(sound));
    $('audio').title = sound ? '关闭音效' : '打开音效';
    tone(415, 640, 0.13, 'sine');
  };
}

export { bindFeedback, buzz, feedback, sound, tone, toneContext };
