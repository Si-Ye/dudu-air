import { $ } from '../core/renderer.js';
import { stickPad } from './joystick.js';
import { flightState, rescueState, viewState } from '../state/session.js';
import { airborne, keys, names, velocity } from '../simulation/flight-context.js';
import { pilot } from '../models/mascot.js';
import { impact } from '../state/impact.js';
import { challenge } from '../state/challenge.js';
import { V, clamp } from '../core/math.js';
import { rig } from '../models/aircraft.js';
import * as T from 'three';

const acts = [...document.querySelectorAll('.act')],
  guide = $('guide'),
  camLabels = ['伴飞视角', '角色特写', '航展全景', '机尾追踪', '第一人称'];

function refresh() {
  stickPad.setAttribute(
    'aria-disabled',
    String(!flightState.playing || flightState.mode === 'crashed'),
  );
  const fly = airborne(),
    chuteOpened = flightState.mode === 'chute',
    landed = flightState.mode === 'landed';
  $('stickTop').textContent = fly ? '低头' : '前';
  $('stickBottom').textContent = fly ? '抬头' : '后';
  const fp = airborne() && viewState.camMode === 4;
  document.body.classList.toggle('cockpit', fp);
  $('fp').setAttribute('aria-pressed', String(fp));
  $('fp').disabled = !fly;
  $('fp').setAttribute('aria-label', fp ? '切换到外景' : '进入驾驶舱');
  $('fp').title = fp ? '切换到外景（F）' : '进入驾驶舱（F）';
  pilot.visible = !fp;
  document.body.classList.toggle('activeFlight', flightState.mode !== 'auto');
  document.body.classList.toggle('paused', !flightState.playing);
  $('status').textContent = !flightState.playing
    ? '已暂停'
    : {
        auto: '自动航展',
        manual: '手动驾驶',
        stunt: '特技执行中',
        jump: '离机中',
        chute: '降落伞滑翔',
        crashed: '飞机失事',
        landed: rescueState.landWater ? '水面划行' : '陆地行走',
      }[flightState.mode];
  $('phase').textContent =
    flightState.mode === 'auto' || flightState.mode === 'stunt'
      ? names[flightState.act]
      : {
          manual: challenge.status === 'active' ? '穿环挑战' : '自由飞行',
          jump: '肥嘟嘟已离机',
          chute: '自动开伞',
          crashed: impact.last,
          landed: rescueState.landWater ? '浮圈划行' : '岛上步行',
        }[flightState.mode];
  $('hint').textContent = !flightState.playing
    ? '按空格继续'
    : {
        auto: '摇杆 / WASD 接管 · 1–6 特技',
        manual: '前推低头 · 后拉抬头 · 左右滚转',
        stunt: '按 WASD 接管',
        jump: '正在展开降落伞',
        chute: '摇杆 / WASD 飘移 · C 追看弃机',
        crashed: '按 R 重新起飞',
        landed: '摇杆 / WASD 移动 · R 起飞',
      }[flightState.mode];
  $('modeBtn').title = flightState.mode === 'auto' ? '手动驾驶' : '自动航展';
  $('modeBtn').setAttribute('aria-label', $('modeBtn').title);
  $('modeBtn').disabled = !fly || !flightState.playing;
  document.body.classList.toggle('offPlane', !fly);
  $('bail').hidden = !fly;
  $('bail').disabled = !fly || !flightState.playing;
  $('restartFlight').title = fly ? '回港重新起飞' : '就地重新起飞';
  $('restartFlight').setAttribute('aria-label', $('restartFlight').title);
  $('rescueKey').textContent = fly ? 'E' : 'R';
  $('rescueHint').textContent = fly ? '跳伞' : '重飞';
  $('pitchHint').textContent = fly ? '俯仰' : '前后';
  $('rollHint').textContent = fly ? '滚转' : '左右';
  $('boost').disabled = !fly || !flightState.playing;
  $('stuntToggle').disabled = !fly || !flightState.playing;
  const tracking = !fly && flightState.mode !== 'crashed' && viewState.camMode === 3;
  $('alt').previousElementSibling.textContent = tracking ? '弃机高度' : '高度';
  $('spd').previousElementSibling.textContent = tracking ? '弃机速度' : '速度';
  $('cam').disabled = flightState.mode === 'crashed';
  $('camLabel').textContent = fly
    ? camLabels[viewState.camMode]
    : ['跟随视角', '角色特写', '降落全景', '追看弃机'][viewState.camMode];
  $('cam').setAttribute('aria-label', '切换镜头：' + $('camLabel').textContent);
  $('cam').title = '切换镜头：' + $('camLabel').textContent + '（C）';
  $('play').setAttribute('aria-label', flightState.playing ? '暂停' : '继续');
  acts.forEach((b, i) => {
    b.disabled = !flightState.playing || !fly;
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

function gauges() {
  const front = V(1, 0, 0).applyQuaternion(rig.quaternion),
    right = V(0, 0, 1).applyQuaternion(rig.quaternion),
    up = V(0, 1, 0).applyQuaternion(rig.quaternion);
  const roll = T.MathUtils.radToDeg(Math.atan2(-right.y, up.y)),
    pitchDeg = T.MathUtils.radToDeg(Math.asin(clamp(front.y, -1, 1)));
  const course = (Math.round(T.MathUtils.radToDeg(Math.atan2(front.x, -front.z))) + 360) % 360;
  const alt = Math.round(rig.position.y * 8),
    speed = Math.round(flightState.actualSpeed * 28.8),
    vs = Math.round(velocity.y * 8);
  $('speedDial').style.setProperty('--needle', -130 + clamp(speed / 720, 0, 1) * 260 + 'deg');
  $('altDial').style.setProperty(
    '--needle',
    -130 + (260 * (((alt % 2000) + 2000) % 2000)) / 2000 + 'deg',
  );
  $('airRead').textContent = speed;
  $('heightRead').textContent = alt;
  $('hdgRead').textContent = String(course).padStart(3, '0') + '°';
  $('climbRead').textContent = (vs < 0 ? '↓ ' : '↑ ') + Math.abs(vs) + ' M/S';
  $('pitchRead').textContent = Math.round(pitchDeg) + '°';
  $('dashboard').style.setProperty('--bank', -roll + 'deg');
  $('dashboard').style.setProperty('--pitch', 0.53 * pitchDeg + 'px');
}

export { acts, gauges, guide, refresh };
