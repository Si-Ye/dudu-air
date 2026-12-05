import { automaticDistance, distanceAtStep, distanceLabel, distanceSteps, graphicsOptions, stepAtDistance } from '../core/graphics-preferences.js';
import { qualityNames } from '../core/quality-policy.js';
import { testFlightGraphics } from './graphics-benchmark.js';
import { applyGraphicsCalibration, applyGraphicsSettings, getGraphicsSettings, getGraphicsStorageStatus, quality, resetGraphicsPreferences } from './quality.js';
import { getPilotStorageStatus } from '../club/personal/profile.js';

let controller, output, startButton, distanceInput, distanceReadout, autoDistance;
const inputs = new Map();
const labels = { target:'目标帧率', renderScale:'渲染分辨率', shadows:'阴影分辨率', shadowDistance:'阴影距离', reflections:'环境反射', water:'水面细节', clouds:'云层细节', distance:'场景视距' };
function reflect() {
  const settings = getGraphicsSettings();
  for (const [key, select] of inputs) select.value = settings[key];
  if (distanceInput) {
    const automatic = settings.distance === 'auto';
    const distance = automatic ? automaticDistance(quality.level) : settings.distance;
    distanceInput.value = stepAtDistance(distance);
    showDistance(distance, automatic);
    autoDistance.disabled = automatic;
  }
}
function showDistance(distance, automatic) {
  const text = (automatic ? '自动 · ' : '') + distanceLabel(distance);
  distanceReadout.value = text;
  distanceInput.setAttribute('aria-valuetext', text);
  distanceInput.style.setProperty('--level', (distanceInput.valueAsNumber / distanceSteps * 100) + '%');
}
function saveNote(saved) {
  if (saved) return '已保存';
  return [getGraphicsStorageStatus(), getPilotStorageStatus()].includes('future') ? '仅本次生效，已保留新版存档' : '仅本次生效，浏览器未能保存';
}
export function cancelGraphicsTest() {
  if (controller) {
    controller.abort();
    controller = null;
    startButton.textContent = '重新调优';
    output.textContent = '试飞已取消。';
  }
}
export function resetGraphicsSettings() {
  cancelGraphicsTest();
  const saved = resetGraphicsPreferences();
  reflect();
  if (output) output.textContent = '画质已恢复默认。' + saveNote(saved);
  return saved;
}
export function mountGraphicsSettings(container) {
  const panel = container.closest('dialog');
  const fields = document.createElement('details');
  fields.className = 'graphicsFields';
  fields.innerHTML = '<summary>自定义画质</summary>';
  const actions = document.createElement('div');
  actions.className = 'graphicsActions';
  actions.innerHTML = '<button type="button" id="tuneGraphics">一键自动调优</button><a href="#flight-check" target="_blank" rel="noopener">性能试飞 ↗</a><button type="button" id="resetGraphics">重置画质</button>';
  output = document.createElement('output');
  output.id = 'graphicsResult';
  output.setAttribute('aria-live','polite');
  for (const [key, options] of Object.entries(graphicsOptions)) {
    const label = document.createElement('label'), select = document.createElement('select');
    label.append(labels[key], select);
    select.id = 'graphics-' + key;
    for (const [value, title] of options) select.add(new Option(title, value));
    inputs.set(key, select);
    select.onchange = () => {
      cancelGraphicsTest();
      const saved = applyGraphicsSettings({ [key]: select.value });
      reflect();
      output.textContent = labels[key] + '已更新。' + saveNote(saved);
    };
    (key === 'target' ? container : fields).append(label);
  }
  const range = document.createElement('div');
  range.className = 'viewDistance';
  range.innerHTML = '<label for="graphics-distance">视野距离</label><output for="graphics-distance"></output><input id="graphics-distance" type="range" min="0" step="1"><button type="button">随画质</button>';
  distanceInput = range.querySelector('input');
  distanceReadout = range.querySelector('output');
  autoDistance = range.querySelector('button');
  distanceInput.max = distanceSteps;
  distanceInput.oninput = () => {
    cancelGraphicsTest();
    showDistance(distanceAtStep(distanceInput.valueAsNumber), false);
  };
  function commitDistance(distance) {
    cancelGraphicsTest();
    const saved = applyGraphicsSettings({distance});
    reflect();
    output.textContent = '视野距离已更新。' + saveNote(saved);
  }
  distanceInput.onchange = () => commitDistance(distanceAtStep(distanceInput.valueAsNumber));
  autoDistance.onclick = () => commitDistance('auto');
  container.append(range);
  panel.querySelector('#qualitySelect').addEventListener('change', () => queueMicrotask(reflect));
  container.append(actions, output, fields);
  reflect();
  const last = getGraphicsSettings();
  if (last.calibratedLevel !== null && last.calibratedTarget !== null) output.textContent = '上次试飞采用' + qualityNames[last.calibratedLevel] + '，目标 ' + last.calibratedTarget + ' 帧/秒。';
  startButton = actions.querySelector('#tuneGraphics');
  startButton.onclick = async () => {
    if (controller) return cancelGraphicsTest();
    const run = new AbortController();
    controller = run;
    startButton.textContent = '取消调优';
    try {
      const result = await testFlightGraphics({ target:getGraphicsSettings().target, signal:run.signal,
        onProgress(level, fps) { output.textContent = '实景试飞中 · ' + qualityNames[level] + ' · 目标 ' + fps + ' 帧/秒'; } });
      if (run.signal.aborted) return;
      const saved = applyGraphicsCalibration(result.level, result.target);
      reflect();
      const s = result.sample;
      output.textContent = (result.metTarget ? '达到目标，采用' : '各档均未达到目标，采用') + qualityNames[result.level]
        + '。目标 ' + result.target + ' 帧/秒，帧间隔 ' + s.frameMs.toFixed(1) + ' ms，渲染 ' + s.renderMs.toFixed(1)
        + ' ms，首帧 ' + s.firstFrameMs.toFixed(1) + ' ms。' + saveNote(saved);
    } catch (error) {
      if (!run.signal.aborted) output.textContent = '试飞中断，请恢复画面后重测。';
    } finally {
      if (controller === run) { controller = null; startButton.textContent = '重新调优'; }
    }
  };
  actions.querySelector('#resetGraphics').onclick = resetGraphicsSettings;
  panel.addEventListener('close', cancelGraphicsTest);
  window.addEventListener('blur', cancelGraphicsTest);
  window.addEventListener('resize', cancelGraphicsTest);
  window.addEventListener('storage', event => {
    if (!event.key || ['dudu-air-graphics','dudu-quality','dudu-air-pilot'].includes(event.key)) cancelGraphicsTest();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancelGraphicsTest(); });
  document.getElementById('view').addEventListener('webglcontextlost', cancelGraphicsTest);
}
