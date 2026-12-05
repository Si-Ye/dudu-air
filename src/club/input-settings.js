import { getPilotProfile, getPilotStorageStatus, resetPilotSettings, subscribePilotProfile, updatePilotProfile } from './personal/profile.js';
import { pilotStorageMessage } from './personal/naming.js';
import { audioDefaults, controlDefaults, controlRanges, homeScenes, interfaceThemes, lightingModes, typeDefaults, typeRanges, typefaces } from './preferences.js';
import { mountGraphicsSettings, cancelGraphicsTest, resetGraphicsSettings } from '../ui/graphics-settings.js';
import { openTouchLayout } from '../ui/touch-layout.js';
import { restoreDesktopHints } from '../ui/desktop-hints.js';
import { applyQuality, setQuality } from '../ui/quality.js';
import { setSound, sound } from '../ui/feedback.js';
import { inputDeviceLabel, onInputDevice } from '../ui/input-device.js';
import { release } from '../ui/input-reset.js';
import { mountInputBindingSettings } from '../ui/input-binding-settings.js';
import { resetBindings } from '../ui/input-bindings.js';

let prefs, panel, returnFocus, actuator, bindings, currentGroup;
let discardedBindings = false;
const groups = { appearance:'外观', graphics:'画面', controls:'操控', audio:'音量' };
const touchDevice = matchMedia('(pointer: coarse)');
const groupNames = () => Object.keys(groups).filter(key => key !== 'touch' || touchDevice.matches);
groups.touch = '触控布局';
const tabIcons = {
  touch:'M2 5h18v13H2zM5 12h6m-3-3v6m5-4h.1m3 2h.1',
  appearance:'M2 16 7 10l3 3 3-5 7 8ZM14 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  graphics:'M3 4h16v11H3zM7 19h8m-4-4v4',
  controls:'M7 7h8c3 0 4 3 5 8 .4 2-1.3 3-3 1.5l-3-2.5H8l-3 2.5C3.3 18 1.6 17 2 15c1-5 2-8 5-8Zm0 2v4m-2-2h4m6-1h.1m2 2h.1',
  audio:'M3 9h4l5-4v13l-5-4H3zM15 8q4 3.5 0 7m3-10q7 6.5 0 13'
};
function sync(profile) {
  prefs = { ...controlDefaults, ...profile.controls };
  document.body.classList.toggle('quiet-hud', !prefs.flightHints);
  document.documentElement.dataset.theme = profile.uiTheme;
  if (panel) {
    for (const name of ['uiTheme', 'homeScene']) {
      const radio = panel.querySelector(`input[name=${name}][value="${profile[name]}"]`);
      if (radio) radio.checked = true;
    }
    panel.querySelector('#lightingSelect').value = profile.lighting;
    panel.querySelector('#lightingRead').textContent = lightingNotes[profile.lighting];
  }
}
sync(getPilotProfile());
subscribePilotProfile(sync);

export function axis(value, look = false) {
  const dz = prefs.deadzone;
  const scale = look ? prefs.lookSensitivity : prefs.flightSensitivity;
  return Math.sign(value || 0) * Math.min(1, scale * Math.max(0, Math.abs(value || 0) - dz) / (1 - dz));
}

export const lookScale = () => prefs.lookSensitivity;
export const ySign = () => prefs.invertY ? -1 : 1;

export function detectRumble(pad) { actuator = pad?.vibrationActuator; }

export function rumble(ms) {
  if (!actuator?.playEffect || !prefs.rumble) return;
  const duration = Math.max(10, Math.min(450, ms));
  try {
    Promise.resolve(actuator.playEffect('dual-rumble', {
      duration, strongMagnitude: prefs.rumble * .65, weakMagnitude: prefs.rumble,
    })).catch(() => {});
  } catch {}
}

function addPreference(group, bus, key, title, format = number => Math.round(number * 100) + '%') {
  const label = document.createElement('label');
  const input = document.createElement('input');
  const name = document.createElement('span');
  const value = document.createElement('span');
  name.textContent = title;
  name.className = 'settingRowTitle';
  value.className = 'settingRowValue';
  value.setAttribute('aria-hidden', 'true');
  const defaults = bus === 'audio' ? audioDefaults : bus === 'typography' ? typeDefaults : controlDefaults;
  input.type = typeof defaults[key] === 'boolean' ? 'checkbox' : 'range';
  if (input.type === 'range') {
    [input.min, input.max, input.step] = typeRanges[key] ?? controlRanges[key] ?? [0, 1, .01];
  }
  input.id = 'pref-' + key;
  name.id = input.id + '-title';
  input.setAttribute('aria-labelledby', name.id);
  label.htmlFor = input.id;
  label.className = 'settingRow';
  label.append(name, input);
  if (input.type === 'range') label.append(value);
  group.append(label);

  function render(profile) {
    const setting = profile[bus][key] ?? defaults[key];
    if (input.type === 'checkbox') {
      input.checked = setting;
    } else {
      input.value = setting;
      input.style.setProperty('--level', ((input.valueAsNumber - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100) + '%');
      value.textContent = format(input.valueAsNumber);
      input.setAttribute('aria-valuetext', value.textContent);
    }
  }
  input.addEventListener('input', () => {
    updatePilotProfile({ [bus]: { [key]: input.type === 'checkbox' ? input.checked : input.valueAsNumber } });
    announce();
  });
  subscribePilotProfile(render);
  render(getPilotProfile());
}

function announce(message = '设置已即时生效', storageSaved = true) {
  const storage = getPilotStorageStatus();
  const persistent = storageSaved && storage !== 'unavailable';
  panel.querySelector('#settingsStatus').textContent = storage === 'future' ? pilotStorageMessage(storage)
    : persistent ? message : '设置已生效，本次无法保存到浏览器。';
}

const lightingNotes = {
  auto:'根据当前画质自动选择光影。',
  basic:'基础日照与海面反光，适合低功耗设备。',
  classic:'V13 的暖白日照、浅青海水和柔和天际线。',
  cinema:'实时柔影、天空反射与电影色调。',
  ultra:'高精度动态阴影、更远的阴影距离与细浪高光。'
};
function showGroup(name,focus=false) {
  if (name !== 'graphics') cancelGraphicsTest();
  const changed = currentGroup !== name;
  if (changed && currentGroup === 'controls' && bindings.deactivate()) announce('未保存的键位更改已取消。');
  currentGroup = name;
  panel.dataset.settingsGroup = name;
  for (const tab of panel.querySelectorAll('.settingsTabs [role=tab]')) {
    tab.hidden = !groupNames().includes(tab.dataset.group);
    const selected=tab.dataset.group===name;
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex=selected?0:-1;
    document.getElementById(tab.getAttribute('aria-controls')).hidden=!selected;
    if(selected && focus)tab.focus();
  }
  panel.querySelector('.settingsTabs').style.setProperty('--tab-index', groupNames().indexOf(name));
  panel.querySelector('.settingsGroups').scrollTop=0;
  if (changed && name === 'controls') bindings.activate();
}

function buildSettings() {
  panel = document.createElement('dialog');
  panel.id = 'clubSettings';
  panel.className = 'clubPrefs';
  panel.setAttribute('aria-labelledby', 'settingsTitle');
  panel.innerHTML = `<form method="dialog" class="settingsHeader">
    <h2 id="settingsTitle">设置</h2><div class="settingsHeadTools"><p id="settingsDevice"></p><button aria-label="关闭设置" class="settingsBack" autofocus><i aria-hidden="true"></i>返回</button></div>
  </form>
  <nav class="settingsTabs" role="tablist" aria-orientation="vertical" aria-label="设置分类"></nav>
  <div class="settingsGroups">
    <section id="prefs-appearance" class="settingsSection" role="tabpanel" aria-labelledby="tab-appearance">
      <h3>首页与界面</h3>
      <fieldset class="scenePicker"><legend>首页场景</legend><div id="sceneChoices"></div></fieldset>
      <fieldset class="scenePicker"><legend>界面主题</legend><div id="themeChoices"></div></fieldset>
      <fieldset id="typePreferences" class="scenePicker"><legend>界面文字</legend>
        <p id="typePreview"><strong>海风港湾</strong><span>航向 090° · Dudu Air</span></p>
        <label class="settingRow" for="typeface"><span class="settingRowTitle" id="typefaceLabel">字体</span><select id="typeface" aria-labelledby="typefaceLabel"></select></label>
      </fieldset>
    </section>
    <section id="prefs-graphics" class="settingsSection" role="tabpanel" aria-labelledby="tab-graphics" hidden>
      <h3>飞行画面</h3>
      <label for="lightingSelect">飞行光影<select id="lightingSelect" aria-describedby="lightingRead"></select></label>
      <p id="lightingRead"></p>
      <label for="qualitySelect">渲染画质<select id="qualitySelect">
        <option value="auto">自动</option><option value="0">流畅</option><option value="1">均衡</option><option value="2">精细</option>
      </select></label>
      <p id="qualityRead" aria-live="polite"></p><div id="graphicsPreferences"></div><div id="assistPreferences"></div><button type="button" class="settingButton" id="restoreDesktopHints">恢复底部操作说明条</button>
    </section>
    <section id="prefs-controls" class="settingsSection" role="tabpanel" aria-labelledby="tab-controls" hidden>
      <h3>操控与镜头</h3><div id="controlPreferences"></div>
      <section class="mappingSection" aria-labelledby="mappingTitle">
        <h3 id="mappingTitle">按键映射</h3><div id="inputBindingSettings"></div>
        <div id="inputBindingActions" class="bindingActions"></div>
      </section>
    </section>
    <section id="prefs-touch" class="settingsSection" role="tabpanel" aria-labelledby="tab-touch" hidden><h3>触控布局</h3><p>拖动摇杆和动作键，可分别保存横屏和竖屏布局。</p><button type="button" id="openTouchEditor" class="settingButton">编辑按键位置</button></section>
    <section id="prefs-audio" class="settingsSection" role="tabpanel" aria-labelledby="tab-audio" hidden><h3>游戏声音</h3>
      <label for="settingsSound" class="settingRow"><span class="settingRowTitle">音效开关</span><input id="settingsSound" type="checkbox"></label><div id="audioPreferences"></div>
    </section>
  </div>
  <footer><button type="button" id="settingsReset">恢复默认设置</button><output id="settingsStatus" aria-live="polite"></output></footer>`;
  document.body.append(panel);
  const tabs=panel.querySelector('[role=tablist]');
  for (const [key,title] of Object.entries(groups)) {
    const tab=document.createElement('button');
    tab.type='button';tab.id='tab-'+key;tab.dataset.group=key;tab.setAttribute('role','tab');
    tab.setAttribute('aria-controls','prefs-'+key);tab.innerHTML='<svg viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+tabIcons[key]+'"/></svg>';
    tab.append(document.createTextNode(title));tabs.append(tab);
    tab.onclick=()=>showGroup(key);
  }
  tabs.addEventListener('keydown',event=>{
    const names=groupNames(),n=names.length,i=names.indexOf(event.target.dataset.group);
    const dest={ArrowDown:(i+1)%n,ArrowUp:(i+n-1)%n,ArrowRight:(i+1)%n,ArrowLeft:(i+n-1)%n,Home:0,End:n-1}[event.key];
    if(dest!==undefined){event.preventDefault();showGroup(names[dest],true);}
  });
  const by = id => panel.querySelector('#' + id);
  bindings = mountInputBindingSettings(by('inputBindingSettings'), by('inputBindingActions'));
  touchDevice.addEventListener('change', () => showGroup('appearance'));
  by('openTouchEditor').onclick = () => openTouchLayout(() => announce('触控布局已保存'));
  by('restoreDesktopHints').onclick = () => { restoreDesktopHints(); announce('底部操作说明条已恢复'); };
  mountGraphicsSettings(by('graphicsPreferences'));
  const lightingSelect=by('lightingSelect');
  for (const [id,label] of Object.entries(lightingModes)) lightingSelect.add(new Option(label,id));
  lightingSelect.value=getPilotProfile().lighting;by('lightingRead').textContent=lightingNotes[lightingSelect.value];
  lightingSelect.onchange=()=>{cancelGraphicsTest();updatePilotProfile({lighting:lightingSelect.value});announce('飞行光影已生效');};
  const appearance = getPilotProfile();
  const face = by('typeface');
  for (const [id,title] of Object.entries(typefaces)) face.add(new Option(title,id));
  face.value = appearance.typography.face;
  subscribePilotProfile(profile => { face.value = profile.typography.face; });
  face.onchange = () => { updatePilotProfile({ typography:{face:face.value} }); announce(); };
  addPreference(by('typePreferences'), 'typography', 'scale', '字号');
  addPreference(by('typePreferences'), 'typography', 'spacing', '字间距', number => number + ' px');
  for (const [name, choices, container] of [
    ['homeScene', homeScenes, by('sceneChoices')], ['uiTheme', interfaceThemes, by('themeChoices')],
  ]) {
    for (const [id, title] of Object.entries(choices)) {
      const label = document.createElement('label'), radio = document.createElement('input');
      const preview = document.createElement('i'), caption = document.createElement('span');
      radio.type = 'radio';
      radio.name = name;
      radio.value = id;
      radio.checked = appearance[name] === id;
      preview.setAttribute('aria-hidden', 'true');
      if (name === 'uiTheme') {
        preview.className = 'themePreview';
        preview.dataset.theme = id;
        preview.innerHTML = `<b lang="en"><svg viewBox="0 0 37 27" focusable="false"><use href="#duduWing"></use></svg>Dudu Air<i>.</i></b>
          <i class="previewMenu"><em>航区海图</em><em>设置</em></i>`;
      } else preview.className = 'scenePreview';
      caption.textContent = title;
      label.append(radio, preview, caption);
      container.append(label);
      radio.onchange = () => {
        if (!radio.checked) return;
        updatePilotProfile({ [name]: id });
        announce((name === 'uiTheme' ? '界面已切换至' : '首页已切换至') + title);
      };
    }
  }
  addPreference(by('assistPreferences'), 'controls', 'flightHints', '飞行操作提示');
  for (const [key, title] of Object.entries({
    deadzone: '手柄摇杆死区', flightSensitivity: '手柄飞行灵敏度', lookSensitivity: '镜头灵敏度',
    invertY: '反转手柄俯仰', rumble: '手柄震动',
  })) addPreference(by('controlPreferences'), 'controls', key, title);
  for (const [key, title] of Object.entries({
    master: '总音量', engine: '引擎', environment: '环境', combat: '战斗', character: '角色', ui: '界面',
  })) addPreference(by('audioPreferences'), 'audio', key, title);
  const soundToggle = by('settingsSound');
  const topAudio = document.getElementById('audio');
  const syncSound = () => {
    soundToggle.disabled = topAudio.disabled;
    soundToggle.checked = !topAudio.disabled && sound;
  };
  document.addEventListener('dudu-sound-change', syncSound);
  syncSound();
  soundToggle.onchange = () => announce('音效设置已生效', setSound(soundToggle.checked));
  by('qualitySelect').onchange = event => { cancelGraphicsTest(); announce('画质已生效', setQuality(event.target.value)); };
  by('settingsReset').onclick = () => {
    cancelGraphicsTest();
    resetPilotSettings();
    restoreDesktopHints();
    const qualitySaved = resetGraphicsSettings();
    const soundSaved = setSound(true);
    const bindingsSaved = resetBindings();
    if (currentGroup === 'controls') bindings.activate();
    announce('已恢复默认设置', qualitySaved && soundSaved && bindingsSaved);
  };
  onInputDevice(device => { by('settingsDevice').textContent = inputDeviceLabel[device]; });
  panel.addEventListener('close', () => {
    if (currentGroup === 'controls') discardedBindings = bindings.deactivate();
    currentGroup = null;
    release();
    const fallback = document.getElementById('toolsMenu').querySelector('summary');
    const target = returnFocus?.matches('button, summary, a[href], [tabindex]') &&
      returnFocus.getClientRects().length && !returnFocus.closest('[inert]')
      ? returnFocus : document.getElementById('flightHeader').inert ? document.getElementById('foldHeader') : fallback;
    target.focus({ preventScroll: true });
  });
}

export function openSettings() {
  if (panel?.open) return;
  const tools = document.getElementById('toolsMenu');
  returnFocus = tools.contains(document.activeElement) ? tools.querySelector('summary') : document.activeElement;
  tools.open = false;
  release();
  if (!panel) buildSettings();
  showGroup('appearance');
  const status = pilotStorageMessage();
  panel.querySelector('#settingsStatus').textContent = status || (discardedBindings ? '未保存的键位更改已取消。' : '修改即时生效');
  discardedBindings = false;
  applyQuality();
  panel.showModal();
}
