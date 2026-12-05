import { $, canvas, renderer } from '../core/renderer.js';
import { getPilotProfile, getPilotStorageStatus, updatePilotProfile } from '../club/personal/profile.js';
import { createGraphicsStore, graphicsDefaults, graphicsTarget } from '../core/graphics-preferences.js';
import { QualityPolicy, qualityNames, qualityRatios } from '../core/quality-policy.js';

const touchViewport = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
const quality = new QualityPolicy(touchViewport);
const defaultLevel = quality.level;
const graphicsStore = createGraphicsStore({
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
}, () => getPilotStorageStatus() !== 'future');
const maxBuffer = Math.min(
  renderer.capabilities.maxTextureSize,
  renderer.getContext().getParameter(renderer.getContext().MAX_RENDERBUFFER_SIZE),
);
let previous = null;
try { quality.select(localStorage.getItem('dudu-quality') || 'auto'); } catch {}
if (quality.mode === 'auto') quality.level = graphicsStore.get().calibratedLevel ?? defaultLevel;
quality.setTarget(graphicsTarget(graphicsStore.get()));

function drawingBufferBudget(width, height) {
  return Math.min(
    Math.sqrt(4_150_000 / Math.max(1, width * height)),
    maxBuffer / Math.max(1, width, height),
  );
}

function flightPixelRatio(level, width, height, graphics = graphicsStore.get()) {
  const native = devicePixelRatio || 1;
  const wanted = graphics.renderScale === 'auto'
    ? Math.min(native, qualityRatios[level])
    : native * Number(graphics.renderScale) / 100;
  return Math.min(2, drawingBufferBudget(width, height), wanted);
}

function applyQuality() {
  const home = $('clubHome')?.open;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = home && quality.mode !== '0'
    ? Math.min(devicePixelRatio || 1, 2, drawingBufferBudget(width, height))
    : home ? Math.min(devicePixelRatio || 1, qualityRatios[0]) : flightPixelRatio(quality.level, width, height);
  if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
  if ($('qualitySelect')) $('qualitySelect').value = quality.mode;
  if ($('qualityRead')) $('qualityRead').textContent = quality.mode === 'auto'
    ? '自动 · 当前' + qualityNames[quality.level] : '已锁定' + qualityNames[quality.level];
}
function sampleQuality(now, active) {
  if (!active) { previous = null; quality.reset(); return; }
  const ms = previous === null ? 0 : now - previous;
  previous = now;
  if (ms && quality.sample(ms)) applyQuality();
}
function setQuality(mode) {
  quality.select(mode);
  previous = null;
  applyQuality();
  return savePreset();
}

function savePreset() {
  if (!graphicsStore.writable()) return false;
  try { localStorage.setItem('dudu-quality', quality.mode); return true; }
  catch { return false; }
}

function applyGraphicsSettings(values) {
  const saved = graphicsStore.save(values);
  quality.setTarget(graphicsTarget(graphicsStore.get()));
  previous = null;
  applyQuality();
  return saved;
}
const { get: getGraphicsSettings, status: getGraphicsStorageStatus } = graphicsStore;

// Keep the related pilot record intact when the graphics schema is newer.
function calibrationLighting() {
  return graphicsStore.writable() ? 'auto' : getPilotProfile().lighting;
}
function applyAutomaticGraphics(values, level) {
  if (graphicsStore.writable() && getPilotProfile().lighting !== 'auto') updatePilotProfile({ lighting:'auto' });
  const saved = graphicsStore.save(values);
  quality.level = level;
  quality.select('auto', graphicsTarget(graphicsStore.get()));
  previous = null;
  applyQuality();
  const presetSaved = savePreset();
  return saved && presetSaved;
}
function applyGraphicsCalibration(level, target) {
  const graphics = { ...graphicsDefaults, target: graphicsStore.get().target, calibratedLevel: level, calibratedTarget: target };
  return applyAutomaticGraphics(graphics, level);
}
function resetGraphicsPreferences() { return applyAutomaticGraphics(graphicsDefaults, defaultLevel); }

function bindQuality() {
  applyQuality();
  window.addEventListener('resize', applyQuality);
  document.addEventListener('visibilitychange', () => { previous = null; quality.reset(); });
}
export {
  applyGraphicsCalibration, applyGraphicsSettings, applyQuality, bindQuality, flightPixelRatio,
  calibrationLighting, resetGraphicsPreferences, getGraphicsSettings, getGraphicsStorageStatus, quality, sampleQuality, setQuality,
};
