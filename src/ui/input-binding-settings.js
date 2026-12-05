import {
  assignBinding, axisActions, controllerActions, defaultBindings, inputBindings, keyboardActions,
  nativeKeyChord, physicalLabel, saveBindings, usableKeyboardCode,
} from './input-bindings.js';
import { armGamepadBinding, cancelGamepadBinding } from './input-binding-capture.js';
import './input-binding-settings.css';

const groups = {
  keyboard: Object.entries(keyboardActions),
  buttons: controllerActions.map((label, index) => [index, label]),
  axes: axisActions.map((label, index) => [index, label]),
};
const captureNotes = {
  keyboard: '按下新的键位。联机飞行默认按住 Tab 查看战绩，菜单内用 Tab 移动焦点。',
  buttons: '先松开手柄按键，再按目标键。',
  axes: '让摇杆回中，再推向右方或下方。反向推动可反转该轴。',
};

export function mountInputBindingSettings(editor, actions) {
  editor.innerHTML = `<div class="bindingCard">
    <div class="bindingTabs" role="tablist" aria-label="映射设备">
      <button id="bind-tab-keyboard" type="button" role="tab" aria-controls="bind-pane-keyboard" aria-selected="true" data-device="keyboard">键盘</button>
      <button id="bind-tab-gamepad" type="button" role="tab" aria-controls="bind-pane-gamepad" aria-selected="false" tabindex="-1" data-device="gamepad">手柄</button>
    </div>
    <div id="bind-pane-keyboard" class="bindingPane" role="tabpanel" aria-labelledby="bind-tab-keyboard">
      <p>选择要改的动作，再按新的键位。</p><div data-binding-list="keyboard"></div>
    </div>
    <div id="bind-pane-gamepad" class="bindingPane" role="tabpanel" aria-labelledby="bind-tab-gamepad" hidden>
      <h4>手柄按钮</h4><p>扩展按钮和非标准布局按浏览器提供的编号显示。</p><div data-binding-list="buttons"></div>
      <h4>手柄摇杆</h4><p>向右或向下推动摇杆可绑定方向。反向推动可反转该轴。</p><div data-binding-list="axes"></div>
    </div>
  </div>
  <div class="bindingCapture" hidden>
    <p data-capture-text role="status"></p>
    <label data-special hidden>选择特殊键<select><option value="">选择按键</option><option value="Escape">Esc</option>
      <option value="Tab">Tab</option><option value="Enter">Enter</option><option value="NumpadEnter">小键盘 Enter</option>
    </select></label><button type="button" data-cancel-capture>取消捕获</button>
  </div>`;
  actions.innerHTML = `<output role="status"></output>
    <div><button type="button" data-reset>恢复默认</button><button type="button" data-cancel>取消更改</button><button type="button" data-save>保存</button></div>`;
  const by = selector => editor.querySelector(selector) ?? actions.querySelector(selector);
  const tabs = [...editor.querySelectorAll('[role=tab]')];
  const capture = by('.bindingCapture');
  const result = by('output');
  const special = by('[data-special] select');
  const save = by('[data-save]');
  const cancel = by('[data-cancel]');
  const buttons = [];
  let draft, baseline, pending, active = false;

  function showDevice(device, focus = false) {
    for (const tab of tabs) {
      const selected = tab.dataset.device === device;
      tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-selected', String(selected));
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
      if (selected && focus) tab.focus();
    }
  }

  const dirty = () => JSON.stringify(draft) !== baseline;
  function refreshLabels() {
    for (const { button, action, label, group } of buttons) {
      const key = physicalLabel(group, draft[group][action]);
      button.textContent = key;
      button.setAttribute('aria-label', `${label} · ${key}，修改`);
    }
    save.disabled = cancel.disabled = !dirty() || Boolean(pending);
  }

  function finishCapture(message = '', refocus = true) {
    if (!pending) return;
    const { button } = pending;
    pending = null;
    cancelGamepadBinding();
    capture.hidden = true;
    for (const target of [...tabs, ...buttons.map(entry => entry.button)]) target.disabled = false;
    refreshLabels();
    if (refocus) button.focus({ preventScroll: true });
    if (message) result.textContent = message;
  }

  function accept(value, center = 0) {
    const { group, action } = pending;
    const old = draft[group][action];
    const other = assignBinding(draft, group, action, value);
    if (group === 'axes') {
      if (center) draft.axisCenters[Math.abs(value)] = center;
      else delete draft.axisCenters[Math.abs(value)];
    }
    const swapped = groups[group].find(([id]) => String(id) === other)?.[1];
    finishCapture(swapped ? `已交换键位。${swapped}改为 ${physicalLabel(group, old)}。保存后生效。`
      : dirty() ? '已修改，保存后生效。' : '键位未更改。');
  }

  function start(button, group, action, label) {
    pending = { button, group, action };
    result.textContent = '';
    for (const target of [...tabs, ...buttons.map(entry => entry.button)]) target.disabled = true;
    save.disabled = cancel.disabled = true;
    by('[data-capture-text]').textContent = `${label}。 ${captureNotes[group]}`;
    by('[data-special]').hidden = group !== 'keyboard';
    special.value = '';
    button.parentElement.after(capture);
    capture.hidden = false;
    by('[data-cancel-capture]').focus();
    if (group !== 'keyboard') armGamepadBinding(group, accept);
  }

  for (const [group, rows] of Object.entries(groups)) {
    const list = by(`[data-binding-list="${group}"]`);
    for (const [action, label] of rows) {
      const row = document.createElement('div');
      row.className = 'bindingRow';
      const title = document.createElement('span');
      const button = document.createElement('button');
      title.textContent = label;
      button.type = 'button';
      button.dataset.binding = action;
      button.onclick = () => start(button, group, action, label);
      row.append(title, button);
      list.append(row);
      buttons.push({ button, group, action, label });
    }
  }
  for (const tab of tabs) tab.addEventListener('click', () => showDevice(tab.dataset.device));
  by('.bindingTabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : tabs.find(tab => tab !== event.target);
    showDevice(next.dataset.device, true);
  });

  window.addEventListener('keydown', event => {
    if (!active || !pending) return;
    if (pending.modifier && event.code !== pending.modifier) pending.modifier = null;
    if (event.code === 'Tab') return;
    if (event.code !== 'Escape' && (nativeKeyChord(event) || event.target.matches?.('select'))) return;
    if (event.code === 'Enter' && event.target.closest?.('button')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.code === 'Escape') finishCapture('已取消捕获。');
    else if (pending.group === 'keyboard' && !event.repeat && usableKeyboardCode(event.code)) {
      if (/^(Control|Alt)/.test(event.code)) pending.modifier = event.code;
      else accept(event.code);
    }
  }, { capture: true });
  window.addEventListener('keyup', event => {
    if (active && pending?.modifier === event.code && event.code) accept(event.code);
  }, { capture: true });
  window.addEventListener('blur', () => finishCapture('已取消捕获。', false));
  window.addEventListener('gamepaddisconnected', () => {
    if (pending && pending.group !== 'keyboard') finishCapture('手柄已断开。');
  });
  document.addEventListener('dudu-gamepad-labels', () => { if (active) refreshLabels(); });
  special.onchange = () => { if (pending && special.value) accept(special.value); };
  by('[data-cancel-capture]').onclick = () => finishCapture('已取消捕获。');

  function load() {
    draft = inputBindings();
    baseline = JSON.stringify(draft);
    result.textContent = '';
    refreshLabels();
  }

  cancel.onclick = () => {
    load();
    result.textContent = '未保存的键位更改已取消。';
    by('.bindingTabs [aria-selected=true]').focus();
  };
  by('[data-reset]').onclick = () => {
    finishCapture();
    draft = defaultBindings();
    refreshLabels();
    result.textContent = dirty() ? '已恢复默认键位，保存后生效。' : '当前为默认键位。';
  };
  save.onclick = () => {
    const saved = saveBindings(draft);
    load();
    result.textContent = saved ? '键位已保存。' : '新键位已在本次会话生效。';
    by('.bindingTabs [aria-selected=true]').focus();
  };
  return {
    activate() {
      finishCapture('', false);
      active = true;
      load();
    },
    deactivate() {
      const discarded = Boolean(pending) || dirty();
      finishCapture('', false);
      active = false;
      return discarded;
    },
  };
}
