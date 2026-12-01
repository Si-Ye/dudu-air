import { $, renderer } from '../core/renderer.js';
import { QualityPolicy, qualityNames, qualityRatios } from '../core/quality-policy.js';

const quality = new QualityPolicy(matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0);
let previous = null;
try { quality.select(localStorage.getItem('dudu-quality') || 'auto'); } catch {}

function applyQuality() {
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, qualityRatios[quality.level]));
  $('qualitySelect').value = quality.mode;
  $('qualityRead').textContent = quality.mode === 'auto'
    ? '自动 · 当前' + qualityNames[quality.level] : '已锁定' + qualityNames[quality.level];
}
function sampleQuality(now, active) {
  if (!active) { previous = null; quality.reset(); return; }
  const ms = previous === null ? 0 : now - previous;
  previous = now;
  if (ms && quality.sample(ms)) applyQuality();
}
function bindQuality() {
  applyQuality();
  $('qualitySelect').onchange = () => {
    quality.select($('qualitySelect').value);
    previous = null;
    try { localStorage.setItem('dudu-quality', quality.mode); } catch {}
    applyQuality();
  };
  window.addEventListener('resize', applyQuality);
  document.addEventListener('visibilitychange', () => { previous = null; quality.reset(); });
}
export { bindQuality, quality, sampleQuality };
