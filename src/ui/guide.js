import { getInputDevice } from './input-device.js';

const sections = {
  keyboard: [
    ['飞行', [
      ['低头 / 抬头', 'key:KeyW KeyS'],
      ['空中滚转 / 地面转向', 'key:KeyA KeyD'],
      ['按住加速', 'group:boost'],
      ['按住空中减速 / 地面刹车', 'key:KeyB'],
      ['切换飞行模式', 'key:KeyG'],
      ['执行特技', 'group:stunts'],
    ]],
    ['镜头与界面', [
      ['环视 / 缩放', '鼠标拖动 / 滚轮'],
      ['切换镜头 / 进入座舱', 'key:KeyC KeyF'],
      ['查看角色 / 拍照', 'key:KeyM KeyP'],
      ['暂停 / 继续', 'key:Space'],
      ['沉浸模式', 'key:KeyI'],
    ], '单击飞行画面可锁定鼠标。按物理 Esc 释放。'],
    ['武器与应急', [
      ['按住机枪 / 发射导弹', 'key:KeyJ KeyK'],
      ['释放干扰弹', 'key:KeyN'],
      ['跳伞 / 重新起飞', 'key:KeyE KeyR'],
    ]],
    ['说明与联机', [
      ['打开说明 / 关闭游戏面板', 'key:KeyH Escape'],
      ['联机菜单 / 按住查看战绩', 'key:Space Tab'],
      ['联机海图 / 按住锁定', 'key:KeyM KeyL'],
      ['上一位 / 下一位队友', 'key:BracketLeft BracketRight'],
    ], '队友切换用于观战。锁定用于团队战。'],
  ],
  gamepad: [
    ['飞行', [
      ['驾驶、控伞、步行', 'group:flight'],
      ['按住加速', 'pad:6'],
      ['按住空中减速 / 地面刹车', 'pad:14'],
      ['切换飞行模式', 'pad:4'],
      ['打开特技轮盘', 'pad:3'],
    ]],
    ['镜头与界面', [
      ['环视', 'group:look'],
      ['切换镜头 / 进入座舱', 'pad:1 2'],
      ['拍照 / 打开海图', 'pad:13 8'],
      ['暂停 / 继续', 'pad:9'],
    ]],
    ['武器与应急', [
      ['按住机枪 / 发射导弹', 'pad:7 5'],
      ['释放干扰弹', 'pad:15'],
      ['跳伞或重新起飞', 'pad:0'],
    ]],
    ['菜单与联机', [
      ['向上、向下、向左、向右', 'pad:12 13 14 15'],
      ['确定 / 返回', 'pad:0 1'],
      ['联机菜单 / 按住查看战绩', 'pad:9 8'],
      ['切换锁定 / 下一目标', 'pad:11 10'],
      ['上一位 / 下一位队友', 'pad:4 5'],
    ], '在特技轮盘也可用环视轴选择。'],
  ],
  touch: [
    ['飞行', [
      ['低头 / 抬头', '摇杆前推 / 后拉'],
      ['空中滚转 / 地面转向', '摇杆左推 / 右推'],
      ['加速', '按住加速键'],
      ['空中减速 / 地面刹车', '按住减速键 · 对局菜单可常显'],
      ['切换飞行模式 / 执行特技', '点飞行模式键 / 特技键'],
    ]],
    ['镜头与界面', [
      ['环视', '拖动飞行画面'],
      ['切换镜头 / 进入座舱', '点镜头键 / 座舱键'],
      ['定格并保存图片', '点相机键，再点快门'],
      ['暂停 / 继续', '点暂停按钮'],
    ]],
    ['武器与应急', [
      ['机枪 / 导弹', '按住机枪键 / 点导弹键'],
      ['释放干扰弹', '点干扰弹键'],
      ['跳伞 / 重新起飞', '点跳伞键 / 重飞键'],
    ], '用摇杆修正落伞方向，落地后也可用摇杆移动。'],
    ['联机与触控布局', [
      ['对局菜单 / 战绩', '点顶栏菜单 / 按住比分或联飞人数'],
      ['锁定 / 选择观战队友', '点锁定键 / 观战箭头'],
      ['调整键位、尺寸、透明度', '设置 › 触控布局'],
    ], '横屏与竖屏可分别保存。'],
  ],
};

const guide = document.getElementById('guide');

function element(tag, value, className) {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  return node;
}

function keyHint(binding) {
  const hint = element('kbd', '');
  const separator = binding.indexOf(':');
  if (separator === -1) {
    hint.textContent = binding;
    hint.className = 'guideGesture';
  } else {
    hint.setAttribute(`data-bind-${binding.slice(0, separator)}`, binding.slice(separator + 1));
  }
  return hint;
}

function mountSection(parent, [name, rows, note]) {
  const section = document.createElement('section');
  const list = document.createElement('dl');
  for (const [action, binding] of rows) {
    const row = document.createElement('div');
    const term = element('dt', action);
    const details = document.createElement('dd');
    details.append(keyHint(binding));
    row.append(term, details);
    list.append(row);
  }
  section.append(element('h3', name), list);
  if (note) section.append(element('p', note, 'guideNote'));
  parent.append(section);
}

function showDevice(device) {
  for (const tab of guide.querySelectorAll('[role=tab]')) {
    const selected = tab.dataset.guideDevice === device;
    tab.tabIndex = selected ? 0 : -1;
    tab.setAttribute('aria-selected', String(selected));
    document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
  }
  guide.querySelector('.guidePages').scrollTop = 0;
}

export function bindGuide() {
  const tabList = guide.querySelector('[role=tablist]');
  const tabs = [...tabList.querySelectorAll('[role=tab]')];
  const scroller = guide.querySelector('.guidePages');
  const navigation = guide.querySelector('.guideScroll');
  const [up, down] = navigation.querySelectorAll('button');
  function updateScrolling() {
    if (!guide.open) return;
    const limit = scroller.scrollHeight - scroller.clientHeight;
    navigation.hidden = limit <= 1;
    up.setAttribute('aria-disabled', String(scroller.scrollTop <= 1));
    down.setAttribute('aria-disabled', String(scroller.scrollTop >= limit - 1));
  }
  const resize = new ResizeObserver(updateScrolling);
  resize.observe(scroller);
  scroller.addEventListener('scroll', updateScrolling, { passive: true });
  for (const button of [up, down]) {
    button.addEventListener('click', () => {
      scroller.scrollBy(0, Number(button.dataset.guideScroll) * scroller.clientHeight * .78);
    });
  }
  for (const tab of tabs) {
    const device = tab.dataset.guideDevice;
    const panel = document.getElementById(tab.getAttribute('aria-controls'));
    const grid = panel.querySelector('.guideGrid');
    for (const section of sections[device]) mountSection(grid, section);
    resize.observe(grid);
    tab.addEventListener('click', () => showDevice(device));
  }
  tabList.addEventListener('keydown', event => {
    const index = tabs.indexOf(event.target);
    const amount = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
      : amount ? tabs[(index + amount + tabs.length) % tabs.length] : null;
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    showDevice(next.dataset.guideDevice);
    next.focus();
  });
}

export function openGuide() {
  if (guide.open) return;
  showDevice(getInputDevice());
  guide.showModal();
}
import './guide.css';
