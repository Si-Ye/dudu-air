import { ariaKeyLabel, keyLabel, motionLabel, stuntLabel } from './input-bindings.js';
import { $ } from '../core/renderer.js';
import { stickPad } from './joystick.js';
import { flightState, rescueState, viewState } from '../state/session.js';
import {
  airborne, flightModeNames, forward, keys, localRight, names, nextFlightMode,
  selectedFlightMode, velocity, worldUp,
} from '../simulation/flight-context.js';
import { clubActive } from '../club/client/mode.js';
import { pilot } from '../models/mascot.js';
import { impact } from '../state/impact.js';
import { challenge } from '../state/challenge.js';
import { V, clamp } from '../core/math.js';
import { rig } from '../models/aircraft.js';
import { drawCockpitInstruments } from '../models/cockpit-instruments.js';
import { groundAt } from '../world/collision.js';
import * as T from 'three';

const acts = [...document.querySelectorAll('.act')],
  guide = $('guide'),
  camLabels = ['伴飞视角', '角色特写', '航展全景', '机尾追踪', '第一人称'];

export function paintGearStatus(gear, deploying, show = true) {
  const readout = $('flightGearStatus');
  const label = !show || gear <= .015 && !deploying ? '' : gear >= .96 ? '起落架放下'
    : deploying ? '起落架放下中' : '起落架收起中';
  if (readout.textContent !== label) {
    readout.textContent = label;
    readout.hidden = !label;
  }
}

function refresh() {
  document.body.classList.toggle('crashed', flightState.mode === 'crashed');
  stickPad.setAttribute(
    'aria-disabled',
    String(!flightState.playing || flightState.mode === 'crashed'),
  );
  const fly = airborne(),
    wheels = fly && flightState.grounded,
    chuteOpened = flightState.mode === 'chute',
    landed = flightState.mode === 'landed';
  $('stickTop').textContent = fly ? '低头' : '前';
  $('stickBottom').textContent = fly ? '抬头' : '后';
  const fp = airborne() && viewState.camMode === 4;
  document.body.classList.toggle('cockpit', fp);
  $('fp').setAttribute('aria-pressed', String(fp));
  $('fp').disabled = !fly;
  $('fp').setAttribute('aria-label', fp ? '切换到外景' : '进入驾驶舱');
  $('fp').title = `${fp ? '切换到外景' : '进入驾驶舱'}（${keyLabel('KeyF')}）`;
  pilot.visible = !fp;
  document.body.classList.toggle('activeFlight', flightState.mode !== 'auto');
  document.body.classList.toggle('paused', !flightState.playing);
  const lockDrill = document.body.classList.contains('hasLockDrill');
  $('status').textContent = !flightState.playing
    ? '已暂停'
    : {
        auto: '自动航展',
        autopilot: '自动驾驶',
        manual: lockDrill ? '固定观察位' : '手动驾驶',
        stunt: '特技执行中',
        jump: '离机中',
        chute: '降落伞滑翔',
        crashed: '飞机失事',
        landed: rescueState.landWater ? '水面划行' : '陆地行走',
      }[flightState.mode];
  if (!clubActive()) $('phase').textContent =
    flightState.mode === 'auto' || flightState.mode === 'stunt'
      ? names[flightState.act]
      : {
          manual: lockDrill ? '锁定训练'
            : challenge.status === 'active' ? '穿环挑战' : '自由飞行',
          autopilot: '巡航',
          jump: '肥嘟嘟已离机',
          chute: '自动开伞',
          crashed: impact.last,
          landed: rescueState.landWater ? '浮圈划行' : '岛上步行',
        }[flightState.mode];
  $('hint').textContent = !flightState.playing
    ? `按${keyLabel('Space')}继续`
    : {
        auto: `摇杆 / ${motionLabel()} 接管 · ${stuntLabel()} 特技`,
        autopilot: `自动避障 · 摇杆 / ${motionLabel()} 接管`,
        manual: '前推低头 · 后拉抬头 · 左右滚转',
        stunt: `按 ${motionLabel()} 接管`,
        jump: '正在展开降落伞',
        chute: `摇杆 / ${motionLabel()} 飘移 · ${keyLabel('KeyC')} 追看弃机`,
        crashed: `按 ${keyLabel('KeyR')} 重新起飞`,
        landed: `摇杆 / ${motionLabel()} 移动 · ${keyLabel('KeyR')} 起飞`,
      }[flightState.mode];
  const mode = selectedFlightMode();
  const modeAction = `当前${flightModeNames[mode]}，切换到${flightModeNames[nextFlightMode()]}`;
  const modeButton = $('modeBtn');
  modeButton.dataset.mode = mode;
  modeButton.title = `${modeAction}（${keyLabel('KeyG')}）`;
  modeButton.setAttribute('aria-keyshortcuts', ariaKeyLabel('KeyG'));
  modeButton.setAttribute('aria-label', modeAction);
  modeButton.disabled = !fly || wheels || !flightState.playing;
  document.body.classList.toggle('offPlane', !fly);
  document.body.classList.toggle('onWheels', wheels);
  $('bail').hidden = !fly || wheels;
  $('bail').disabled = !fly || wheels || !flightState.playing;
  $('restartFlight').title = '回海风岛机库';
  $('restartFlight').setAttribute('aria-label', $('restartFlight').title);
  $('rescueKey').textContent = keyLabel(fly && !wheels ? 'KeyE' : 'KeyR');
  $('rescueHint').textContent = fly && !wheels ? '跳伞'
    : flightState.mode === 'crashed' && challenge.status !== 'idle' ? '重试挑战' : '重飞';
  $('padRescueHint').textContent = $('rescueHint').textContent;
  $('padMoveHint').textContent = fly ? '驾驶' : landed ? (rescueState.landWater ? '划行' : '步行') : '控伞';
  $('touchMoveHint').textContent = `拖动摇杆${$('padMoveHint').textContent}`;
  $('padPauseHint').textContent = flightState.playing ? '暂停' : '继续';
  $('pitchHint').textContent = fly ? '俯仰' : '前后';
  $('rollHint').textContent = wheels ? '前轮转向' : fly ? '滚转' : '左右';
  if (wheels && flightState.playing) {
    $('status').textContent = '地面驾驶';
    $('hint').textContent = '沿黄线滑行 · 对正跑道后抬轮';
  }
  $('boost').disabled = !fly || !flightState.playing;
  const stuntsDisabled = !fly || wheels || !flightState.playing || (!clubActive() && flightState.mode === 'autopilot');
  $('stuntToggle').disabled = stuntsDisabled;
  $('stuntToggle').title = '特技轮盘 · ' + stuntLabel();
  $('gunFire').disabled = !fly || !flightState.playing;
  $('missileFire').disabled = !fly || !flightState.playing;
  $('missileFire').title = `发射导弹（${keyLabel('KeyK')}）`;
  $('missileFire').setAttribute('aria-label', $('missileFire').title);
  const tracking = !fly && flightState.mode !== 'crashed' && viewState.camMode === 3;
  $('alt').previousElementSibling.textContent = tracking ? '弃机高度' : '高度';
  $('spd').previousElementSibling.textContent = tracking ? '弃机速度' : '速度';
  $('cam').disabled = flightState.mode === 'crashed';
  $('camLabel').textContent = fly
    ? camLabels[viewState.camMode]
    : ['跟随视角', '角色特写', '降落全景', '追看弃机'][viewState.camMode];
  $('cam').setAttribute('aria-label', '切换镜头：' + $('camLabel').textContent);
  $('cam').title = `切换镜头：${$('camLabel').textContent}（${keyLabel('KeyC')}）`;
  $('play').setAttribute('aria-label', flightState.playing ? '暂停' : '继续');
  acts.forEach((b, i) => {
    b.disabled = stuntsDisabled;
    b.setAttribute(
      'aria-pressed',
      String(
        (flightState.mode === 'auto' || flightState.mode === 'stunt') && i === flightState.act,
      ),
    );
  });
  for (const b of document.querySelectorAll('[data-hold]')) {
    const c = b.dataset.hold;
    b.classList.toggle('down', keys.has(c) || (c === 'ShiftLeft' && keys.has('ShiftRight')));
    if (c !== 'ShiftLeft') b.disabled = !flightState.playing || (!fly && !chuteOpened);
  }
}

const front = V(), right = V(), up = V();
let nextGaugeUpdate = 0;

function gauges() {
  const now = performance.now();
  if (now < nextGaugeUpdate) return;
  nextGaugeUpdate = now + 1000 / 12;
  front.copy(forward).applyQuaternion(rig.quaternion);
  right.copy(localRight).applyQuaternion(rig.quaternion);
  up.copy(worldUp).applyQuaternion(rig.quaternion);
  const degrees = T.MathUtils.radToDeg;
  const bank = Math.round(degrees(Math.atan2(-right.y, up.y)));
  const pitch = Math.round(degrees(Math.asin(clamp(front.y, -1, 1))));
  const bearing = Math.hypot(front.x, front.z) > 0.03
    ? Math.atan2(front.x, -front.z) : Math.PI / 2 + flightState.heading;
  const heading = (Math.round(degrees(bearing)) + 360) % 360;
  const { x, y, z } = rig.position;
  drawCockpitInstruments(
    Math.round(flightState.actualSpeed * 28.8),
    Math.round(Math.max(0, y) * 8),
    flightState.grounded ? 0 : Math.round(Math.max(0, y - groundAt(x, z)) * 8),
    Math.round(velocity.y * 8),
    heading,
    bank,
    pitch,
  );
}

export { acts, gauges, guide, refresh };
