import { boostLabel, buttonLabel, keyLabel, stickLabel, stuntLabel } from './input-bindings.js';
const pointer = matchMedia('(pointer: coarse)');
const defaultDevice = () => pointer.matches ? 'touch' : 'keyboard';
let current = defaultDevice();
let previousPointer = current;
let usedPointer = false;
const listeners = new Set();

export const getInputDevice = () => current;

export function onInputDevice(listener) {
  listeners.add(listener);
  listener(current);
  return () => listeners.delete(listener);
}

function use(device) {
  if (current === device) return;
  current = device;
  document.body.dataset.inputDevice = device;
  for (const listener of listeners) listener(device);
}

export function noteGamepadInput() { use('gamepad'); }

export function noteGamepadUnavailable() {
  if (current === 'gamepad') use(previousPointer);
}

export function bindInputDeviceTracking() {
  function direct(device) {
    usedPointer = true;
    previousPointer = device;
    use(device);
  }
  document.body.dataset.inputDevice = current;
  const settings = { capture: true, passive: true };
  let mousePosition;
  window.addEventListener('keydown', event => {
    if (event.isTrusted && !event.repeat) direct('keyboard');
  }, settings);
  window.addEventListener('wheel', event => {
    if (event.isTrusted && !event.sourceCapabilities?.firesTouchEvents) direct('keyboard');
  }, settings);
  window.addEventListener('pointerdown', event => {
    if (event.isTrusted) direct(event.pointerType === 'mouse' ? 'keyboard' : 'touch');
  }, settings);
  window.addEventListener('pointermove', event => {
    if (!event.isTrusted || event.pointerType !== 'mouse' || event.sourceCapabilities?.firesTouchEvents) return;
    const { clientX, clientY, movementX, movementY } = event;
    if (mousePosition && Math.hypot(clientX - mousePosition[0], clientY - mousePosition[1]) <= 2 && Math.hypot(movementX, movementY) <= 2) return;
    mousePosition = [clientX, clientY];
    direct('keyboard');
  }, settings);
  pointer.addEventListener('change', () => {
    if (usedPointer) return;
    previousPointer = defaultDevice();
    if (current !== 'gamepad') use(previousPointer);
  });
}

export const inputDeviceLabel = Object.freeze({ keyboard: '键盘与鼠标操作', gamepad: '手柄操作', touch: '触屏操作' });

const clubActions = {
  keyboard: () => ({
    flight: [[keyLabel('KeyW') + ' ' + keyLabel('KeyS'), '俯仰'], [keyLabel('KeyA') + ' ' + keyLabel('KeyD'), '滚转 / 转向'], [boostLabel(), '加速'], [keyLabel('KeyB'), '减速 / 刹车'], [stuntLabel(), '特技']],
    weapons: [[keyLabel('KeyJ'), '机枪'], [keyLabel('KeyK'), '导弹'], [keyLabel('KeyN'), '干扰弹']],
    team: [[keyLabel('KeyL'), '按住锁定'], [keyLabel('KeyT'), '下一目标']], score: [keyLabel('Tab'), '按住看战绩'],
    view: [[keyLabel('KeyC'), '镜头'], [keyLabel('KeyF'), '座舱'], [keyLabel('KeyM'), '地图']],
    menu: [keyLabel('Space'), '对局菜单'], spectate: [keyLabel('BracketLeft') + ' / ' + keyLabel('BracketRight'), '切换队友'],
  }),
  gamepad: () => ({
    flight: [[stickLabel(0), '驾驶'], [buttonLabel(6), '加速'], [buttonLabel(14), '减速 / 刹车'], [buttonLabel(3), '特技']],
    weapons: [[buttonLabel(7), '机枪'], [buttonLabel(5), '导弹'], [buttonLabel(15), '干扰弹']],
    team: [[buttonLabel(11), '锁定'], [buttonLabel(10), '下一目标']], score: [buttonLabel(8), '按住看战绩'],
    view: [[stickLabel(2), '环视'], [buttonLabel(1), '镜头'], [buttonLabel(2), '座舱']],
    menu: [buttonLabel(9), '对局菜单'], spectate: [buttonLabel(4) + ' · ' + buttonLabel(5), '切换队友'],
  }),
  touch: () => ({
    flight: [['', '拖动摇杆驾驶'], ['', '按住加速']], weapons: [['', '按住机枪'], ['', '点按导弹或干扰弹']],
    team: [['', '点按锁定或下一目标']], score: ['', '按住比分或联飞人数查看战绩'], view: [['', '拖动画面环视']], menu: ['', '飞行菜单 → 对局菜单'], spectate: ['', '点按观战箭头切换队友'],
  }),
};

export function clubHintItems(device, settings, { menu = false, alive = true, alternatives = 0, practice = false, oneOnOne = practice, melee = false } = {}) {
  const labels = clubActions[device]();
  const retry = practice && device === 'keyboard' ? [[keyLabel('KeyR'), '重开练习']] : [];
  if (!alive) {
    const camera = alternatives ? (melee ? '观战其他飞行员' : '观战队友') : '航区观察镜头';
    const items = [['', camera + ' · 等待自动复飞']];
    if (alternatives > 1) {
      if (menu) items.push(['', '关闭菜单后']);
      items.push(melee ? [labels.spectate[0], labels.spectate[1].replace('队友', '飞行员')] : labels.spectate);
    }
    return [...items, labels.score, ...retry];
  }
  const team = settings.mode === 'team';
  const weapons = team || settings.showWeapons !== false;
  const lock = oneOnOne ? device === 'touch' ? [['', '点按锁定']] : labels.team.slice(0, 1) : labels.team;
  return [...labels.flight, ...(weapons ? labels.weapons : []), ...(team ? lock : []), labels.score, ...labels.view, labels.menu, ...retry];
}

export function clubInputHint(device, settings, state) {
  return clubHintItems(device, settings, state).map(item => item.filter(Boolean).join(' ')).join(' · ');
}
