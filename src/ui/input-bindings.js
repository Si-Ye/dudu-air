export const keyboardActions = Object.freeze({
  KeyW: '低头 / 向前', KeyS: '抬头 / 向后', KeyA: '左滚 / 地面向左', KeyD: '右滚 / 地面向右',
  ShiftLeft: '加速（飞机） / 下降（自由观战）', ShiftRight: '加速或下降（备用）', KeyG: '切换飞行模式',
  KeyJ: '机枪', KeyK: '导弹', KeyN: '干扰弹', KeyL: '锁定目标（团队战 / 训练）', KeyT: '下一目标（团队战 / 训练）',
  KeyB: '空中减速 / 地面刹车',
  KeyE: '跳伞（单飞）', KeyR: '重新起飞 / 重试 / 自由镜头归位',
  KeyC: '切换镜头', KeyF: '座舱视角', KeyM: '查看角色（单飞） / 海图（联机）',
  KeyH: '操作说明（单飞） / 对局菜单（联机）',
  KeyP: '拍照（单飞）', Space: '暂停（单飞） / 对局菜单（联机） / 上升（自由观战）', KeyI: '沉浸模式', Tab: '按住查看战绩（联机）',
  Escape: '关闭游戏界面 / 打开对局菜单', BracketLeft: '观战上一位队友', BracketRight: '观战下一位队友',
  Digit1: '桶滚', Digit2: '垂直筋斗', Digit3: '刀锋通场', Digit4: '半筋斗翻转', Digit5: '四点横滚', Digit6: '水平八字',
});

export const controllerActions = Object.freeze([
  '跳伞或重飞（单飞） / 确定（菜单）', '切换镜头（飞行） / 返回（菜单）', '座舱视角', '打开或关闭特技轮盘',
  '切换飞行模式（单飞） / 上一位队友（观战）',
  '导弹（飞行） / 下一位队友（观战）', '加速', '机枪',
  '海图（单飞） / 对局战绩（联机） / 返回（菜单）', '暂停与继续（单飞） / 对局菜单（联机）',
  '下一目标（团队战 / 训练）', '锁定目标（团队战 / 训练）',
  '飞行菜单（单飞） / 向上选择（菜单）', '拍照（单飞） / 向下选择（菜单）', '减速或刹车 / 向左选择（菜单）',
  '干扰弹 / 向右选择（菜单）', '主按钮（备用）',
]);
export const axisActions = Object.freeze(['滚转 / 左右移动', '俯仰 / 前后移动', '水平环视 / 特技选择', '垂直环视 / 特技选择']);
const controllerNames = [
  'A/×', 'B/○', 'X/□', 'Y/△', 'LB/L1', 'RB/R1', 'LT/L2', 'RT/R2', 'View/Share', 'Start/Options',
  '左杆按下', '右杆按下', '方向键上', '方向键下', '方向键左', '方向键右', '主按钮',
];
const axisNames = ['左杆横轴', '左杆纵轴', '右杆横轴', '右杆纵轴'];
const physicalKeys = /^(?:Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Numpad(?:[0-9]|Add|Subtract|Multiply|Divide|Decimal|Comma|Equal|Enter)|Arrow(?:Up|Down|Left|Right)|(?:Shift|Control|Alt|Bracket)(?:Left|Right)|Space|Escape|Enter|Tab|CapsLock|Backquote|Backslash|IntlBackslash|Comma|Equal|Minus|Period|Quote|Semicolon|Slash|PageUp|PageDown|Home|End|Insert|Delete|Backspace)$/;
export const usableKeyboardCode = code => typeof code === 'string' && physicalKeys.test(code);
export function nativeKeyChord(event) {
  return event.isComposing || event.metaKey
    || event.ctrlKey && (!event.code.startsWith('Control') || event.altKey || event.shiftKey)
    || event.altKey && (!event.code.startsWith('Alt') || event.ctrlKey || event.shiftKey);
}
export function nativeFocusKey(event) {
  const { code, target } = event;
  if (code === 'Tab') return event.shiftKey || !globalThis.document?.pointerLockElement;
  if (target?.id === 'controlHints' && target.scrollWidth > target.clientWidth &&
      ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(code)) return true;
  return ['Space', 'Enter', 'NumpadEnter'].includes(code) &&
    Boolean(target.closest?.('button,summary,a')?.matches(':focus-visible'));
}
const defaults = {
  keyboard: Object.fromEntries(Object.keys(keyboardActions).map(code => [code, code])),
  buttons: Object.fromEntries(controllerActions.map((_, index) => [index, index])),
  axes: Object.fromEntries(axisActions.map((_, index) => [index, index + 1])),
};

export const BINDINGS_KEY = 'dudu-air-input-bindings';
const SCHEMA_VERSION = 1;
export const defaultBindings = () => ({ ...structuredClone(defaults), axisCenters: {} });

function physicalId(group, value) { return group === 'axes' ? Math.abs(value) : value; }

export function assignBinding(draft, group, action, value) {
  const options = draft[group];
  if (!Object.hasOwn(defaults, group) || !options || !Object.hasOwn(options, action)) return null;
  const valid = group === 'keyboard' ? usableKeyboardCode(value) : Number.isSafeInteger(value) &&
    (group === 'buttons' ? value >= 0 && value < Number.MAX_SAFE_INTEGER : value !== 0);
  if (!valid) return null;
  const other = Object.keys(options).find(key => key !== String(action) && physicalId(group, options[key]) === physicalId(group, value));
  if (other !== undefined) options[other] = options[action];
  options[action] = value;
  return other ?? null;
}

function normalizedBindings(value) {
  const result = defaultBindings();
  const oldKey = value?.keyboard?.KeyB;
  if (oldKey && !value.keyboard.Tab) {
    const usedTab = Object.values(value.keyboard).includes('Tab');
    const { KeyB, ...oldKeyboard } = value.keyboard;
    value = { ...value, keyboard: { ...oldKeyboard, Tab: KeyB === 'KeyB' && !usedTab ? 'Tab' : KeyB } };
  }
  for (const group of Object.keys(defaults)) {
    for (const action of Object.keys(result[group])) assignBinding(result, group, action, value?.[group]?.[action]);
  }
  for (const axis of Object.values(result.axes).map(Math.abs)) {
    const center = value?.axisCenters?.[axis];
    if (Number.isFinite(center) && Math.abs(center) <= 1 && center !== 0) result.axisCenters[axis] = center;
  }
  return result;
}

function storedBindings() {
  let record;
  try { record = localStorage.getItem(BINDINGS_KEY); } catch { return { state: 'unavailable' }; }
  if (record === null) return { state: 'saved' };
  try {
    const value = JSON.parse(record);
    if (value?.schemaVersion > SCHEMA_VERSION) return { state: 'future' };
    if (value?.schemaVersion === SCHEMA_VERSION) return { state: 'saved', bindings: normalizedBindings(value) };
  } catch { return { state: 'invalid' }; }
  return { state: 'invalid' };
}

const initial = storedBindings();
let current = initial.bindings ?? defaultBindings();
let status = initial.state;
let keyboard = new Map(Object.entries(current.keyboard).map(([action, code]) => [code, action]));
export const inputBindings = () => structuredClone(current);
export const bindingsStatus = () => status;
export function saveBindings(value) {
  current = normalizedBindings(value);
  keyboard = new Map(Object.entries(current.keyboard).map(([action, code]) => [code, action]));
  const stored = storedBindings();
  if (status === 'future' || stored.state === 'future') status = 'future';
  else if (stored.state === 'unavailable') status = 'unavailable';
  else {
    try {
      localStorage.setItem(BINDINGS_KEY, JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...current }));
      status = 'saved';
    } catch { status = 'unavailable'; }
  }
  globalThis.document?.dispatchEvent(new Event('dudu-bindings-change'));
  return status === 'saved';
}
export const resetBindings = () => saveBindings(defaultBindings());
export const actionForKey = code => keyboard.get(code);
export const physicalButton = slot => current.buttons[slot];
let numberedController = false;
export function setNumberedController(numbered) {
  if (numberedController === numbered) return;
  numberedController = numbered;
  globalThis.document?.dispatchEvent(new Event('dudu-gamepad-labels'));
}
export function axisValue(axes, slot) {
  const value = current.axes[slot];
  const index = Math.abs(value);
  const raw = axes[index - 1];
  if (!Number.isFinite(raw)) return 0;
  const center = current.axisCenters[index] ?? 0;
  const delta = raw - center;
  return delta / Math.max(.05, delta >= 0 ? 1 - center : 1 + center) * Math.sign(value);
}

const keyNames = {
  Escape: 'Esc', Space: '空格', ShiftLeft: '左 Shift', ShiftRight: '右 Shift', BracketLeft: '[', BracketRight: ']',
  ControlLeft: '左 Ctrl', ControlRight: '右 Ctrl', AltLeft: '左 Alt', AltRight: '右 Alt',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Backquote: '`', Backslash: '\\',
  Comma: ',', Equal: '=', Minus: '−', Period: '.', Quote: "'", Semicolon: ';', Slash: '/',
};
export function physicalLabel(group, value) {
  if (group === 'keyboard') return keyNames[value] ?? value.replace(/^(Key|Digit)/, '').replace(/^Numpad/, '数字键 ');
  if (group === 'buttons') return (!numberedController && controllerNames[value]) || `按钮 ${value + 1}`;
  const axis = Math.abs(value);
  return ((!numberedController && axisNames[axis - 1]) || `轴 ${axis}`) + (value < 0 ? '（反向）' : '');
}
export const keyLabel = action => physicalLabel('keyboard', current.keyboard[action]);
export function ariaKeyLabel(action) {
  const code = current.keyboard[action];
  if (code === 'Space') return 'Space';
  if (/^(Shift|Control|Alt)/.test(code)) return code.replace(/(Left|Right)$/, '');
  return keyNames[code] && !/^(Arrow|Escape)/.test(code) ? keyNames[code] : code.replace(/^(Key|Digit)/, '');
}
export const buttonLabel = action => physicalLabel('buttons', current.buttons[action]);
export const axisLabel = action => physicalLabel('axes', current.axes[action]);
export const boostLabel = () => current.keyboard.ShiftLeft === 'ShiftLeft' && current.keyboard.ShiftRight === 'ShiftRight'
  ? 'Shift' : [keyLabel('ShiftLeft'), keyLabel('ShiftRight')].join(' / ');
export const stuntLabel = () => Array.from({ length: 6 }, (_, index) => keyLabel('Digit' + (index + 1))).join(' / ')
  .replace(/^1 \/ 2 \/ 3 \/ 4 \/ 5 \/ 6$/, '1–6');
export const motionLabel = () => ['KeyW', 'KeyA', 'KeyS', 'KeyD'].map(keyLabel).join(' ').replace(/^W A S D$/, 'WASD');
export function stickLabel(first) {
  const x = current.axes[first], y = current.axes[first + 1];
  if (!numberedController && x > 0 && y === x + 1 && (x === 1 || x === 3)) return x === 1 ? '左杆' : '右杆';
  return [axisLabel(first), axisLabel(first + 1)].join(' / ');
}

export function renderBindingLabels() {
  const groups = {
    boost: boostLabel, stunts: stuntLabel, motion: motionLabel,
    flight: () => stickLabel(0), look: () => stickLabel(2),
  };
  for (const element of document.querySelectorAll('[data-bind-key],[data-bind-pad],[data-bind-group]')) {
    const { bindKey, bindPad, bindGroup, bindSeparator } = element.dataset;
    if (bindGroup) element.textContent = groups[bindGroup]();
    else {
      const split = bindSeparator ?? ' / ';
      element.textContent = (bindKey ?? bindPad).split(' ').map(bindKey ? keyLabel : buttonLabel).join(split);
    }
  }
}
