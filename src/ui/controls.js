import { clamp } from '../core/math.js';
import { $, canvas } from '../core/renderer.js';
import { bindJoystick } from './joystick.js';
import { release } from './input-reset.js';
import { airborne, keys } from '../simulation/flight-context.js';
import { flightState, viewState } from '../state/session.js';
import { acts, guide, refresh } from './instruments.js';
import { inspecting, modelView } from './gallery.js';
import { beginAct, takeControl } from '../simulation/flight.js';
import { perfMode } from '../diagnostics/benchmark.js';
import { firstPerson } from './camera.js';
import { eject, relaunch } from '../simulation/rescue.js';
import { buzz, feedback, tone } from './feedback.js';
import { nav } from './navigation.js';
import { uiState } from '../state/ui.js';
import { bindOrientation, stageMotion } from './orientation.js';
import { openPhoto } from './photo.js';

function manualCam() {
  if (flightState.mode === 'auto' && viewState.camMode !== 4) {
    viewState.camMode = 3;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
  }
  takeControl();
}

function toggleMode() {
  if (!flightState.playing || !airborne()) return;
  if (flightState.mode === 'auto') manualCam();
  else {
    viewState.camMode = 0;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
    beginAct(0, true);
  }
  refresh();
}

function pause() {
  release();
  flightState.playing = !flightState.playing;
  refresh();
}

function cycleCamera() {
  if (flightState.mode === 'crashed') return;
  viewState.camMode = airborne() ? (viewState.camMode + 1) % 5 : [3, 2, 0, 1][viewState.camMode];
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  refresh();
}

function actionKey(code) {
  if (uiState.photo || uiState.wheel) return;
  if (perfMode) return;
  if (code === 'KeyM') {
    release();
    modelView(!inspecting);
    return;
  }
  if (inspecting) return;
  if (code === 'KeyF') {
    firstPerson();
    return;
  }
  if (code === 'KeyH') {
    if (guide.open) guide.close();
    else {
      release();
      guide.showModal();
      refresh();
    }
    return;
  }
  if (guide.open) return;
  if (code === 'KeyG') return toggleMode();
  if (code === 'KeyP') return openPhoto();
  if (code === 'Space') {
    pause();
    return;
  }
  if (code === 'KeyC') {
    cycleCamera();
    return;
  }
  if (code === 'KeyR' && !airborne()) {
    relaunch();
    return;
  }
  if (!flightState.playing) return;
  if (code === 'KeyE') {
    eject();
    return;
  }
  if (/^Digit[1-6]$/.test(code) && airborne()) {
    beginAct(Number(code.slice(-1)) - 1);
    return;
  }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(code)) {
    if (airborne()) manualCam();
    keys.add(code);
    refresh();
  }
  if (code.startsWith('Shift') && airborne()) {
    keys.add(code);
    feedback('加速');
    tone(170, 430, 0.18, 'triangle', 0.032);
    buzz(12);
    refresh();
  }
}

const boostControl = $('boost');

const toolsMenu = $('toolsMenu');

function orbitBy(dx, dy) {
  viewState.orbit -= dx * .008;
  viewState.elevation = clamp(viewState.elevation + dy * .005, -.43, .85);
}

function bindControls() {
  const fold = $('foldHeader'), header = $('flightHeader');
  fold.onclick = () => {
    const folded = document.body.classList.toggle('barFolded');
    toolsMenu.open = false;
    header.inert = folded;
    fold.setAttribute('aria-expanded', String(!folded));
    fold.title = folded ? '展开顶栏' : '收起顶栏';
    fold.setAttribute('aria-label', fold.title);
  };
  bindJoystick(
    () =>
      flightState.playing &&
      !guide.open &&
      !nav.open &&
      !inspecting &&
      !uiState.photo && !uiState.wheel &&
      flightState.mode !== 'crashed',
    () => {
      if (airborne()) manualCam();
    },
  );
  window.addEventListener('keydown', (e) => {
    if (uiState.photo || uiState.wheel) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (
      nav.open ||
      (guide.open && e.code !== 'KeyH') ||
      e.target.closest?.('select,input,textarea')
    )
      return;
    if (
      e.code === 'Space' &&
      e.target.closest?.('button,summary,a') &&
      e.target.matches(':focus-visible')
    )
      return;
    if (!/^(Key[WASDECRHFMGP]|Digit[1-6]|Shift(Left|Right)|Space)$/.test(e.code)) return;
    e.preventDefault();
    if (!e.repeat) actionKey(e.code);
  });
  window.addEventListener('keyup', (e) => {
    if (keys.delete(e.code)) refresh();
  });
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release();
  });
  acts.forEach((b, i) => (b.onclick = () => beginAct(i)));
  $('cam').onclick = cycleCamera;
  $('modeBtn').onclick = toggleMode;
  $('play').onclick = pause;
  $('bail').onclick = eject;
  $('restartFlight').onclick = () => {
    release();
    relaunch({ fromStart: airborne() });
  };
  $('help').onclick = () => actionKey('KeyH');
  guide.addEventListener('close', () => {
    release();
    (header.inert ? fold : toolsMenu.querySelector('summary')).focus({
      preventScroll: true,
    });
  });
  for (const b of document.querySelectorAll('[data-hold]')) {
    const code = b.dataset.hold;
    b.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      b.setPointerCapture(e.pointerId);
      actionKey(code);
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
      b.addEventListener(event, () => {
        if (keys.delete(code)) refresh();
      });
  }
  for (const type of ['keydown', 'keyup'])
    boostControl.addEventListener(type, (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (type === 'keydown') {
        if (!e.repeat) actionKey('ShiftLeft');
      } else if (keys.delete('ShiftLeft')) refresh();
    });
  boostControl.addEventListener('blur', () => {
    if (keys.delete('ShiftLeft')) refresh();
  });
  let lockCandidate = null;
  const canLock = () => matchMedia('(pointer: fine)').matches && flightState.playing
    && !inspecting && !uiState.photo && !uiState.wheel && !guide.open && !nav.open && !perfMode;
  const dragHint = () => { $('mouseHint').textContent = '按住鼠标拖动环视'; };
  if (!canvas.requestPointerLock) dragHint();
  document.addEventListener('pointerlockerror', dragHint);
  document.addEventListener('focusin', e => {
    if (document.pointerLockElement === canvas && e.target.closest('button,summary,a,select'))
      document.exitPointerLock();
  });
  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === canvas;
    if (locked && !canLock()) { document.exitPointerLock(); return; }
    viewState.drag = null;
    $('mouseHint').textContent = locked ? 'Esc 释放鼠标' : '单击画面锁定鼠标';
    if (!locked && keys.size) {
      keys.clear();
      if (!uiState.photo) refresh();
    }
  });
  document.addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas && canLock()) orbitBy(e.movementX, e.movementY);
  });
  canvas.addEventListener('pointerdown', (e) => {
    lockCandidate = null;
    if (uiState.photo || e.button !== 0 || document.pointerLockElement) return;
    if (e.pointerType === 'mouse' && canLock()) lockCandidate = [e.clientX, e.clientY];
    viewState.drag = [e.clientX, e.clientY];
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (uiState.photo) return;
    if (!viewState.drag) return;
    if (lockCandidate && Math.hypot(e.clientX - lockCandidate[0], e.clientY - lockCandidate[1]) > 4)
      lockCandidate = null;
    const [dx, dy] = stageMotion(e.clientX - viewState.drag[0], e.clientY - viewState.drag[1]);
    if (inspecting) {
      viewState.inspectAz -= dx * 0.008;
      viewState.inspectEl = clamp(viewState.inspectEl + dy * 0.005, -0.13, 1.22);
    } else {
      orbitBy(dx, dy);
    }
    viewState.drag = [e.clientX, e.clientY];
  });
  canvas.addEventListener('click', async () => {
    if (!lockCandidate || !canLock() || !canvas.requestPointerLock) return;
    lockCandidate = null;
    try { await canvas.requestPointerLock(); } catch { dragHint(); }
  });
  canvas.addEventListener('pointercancel', () => { lockCandidate = null; });
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    canvas.addEventListener(event, () => (viewState.drag = null));
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (uiState.photo) return;
      e.preventDefault();
      if (inspecting)
        viewState.inspectDistance = clamp(
          viewState.inspectDistance * Math.exp(e.deltaY * 0.001),
          3.3,
          7,
        );
      else viewState.zoom = clamp(viewState.zoom * Math.exp(e.deltaY * 0.001), 0.66, 1.65);
    },
    {
      passive: false,
    },
  );
  document.addEventListener('pointerdown', (e) => {
    if (toolsMenu.open && !toolsMenu.contains(e.target)) toolsMenu.open = false;
  });
  toolsMenu.addEventListener('click', (e) => {
    if (e.target.closest('button')) toolsMenu.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && document.pointerLockElement === canvas) document.exitPointerLock();
    if (e.key === 'Escape' && toolsMenu.open) {
      toolsMenu.open = false;
      toolsMenu.querySelector('summary').focus();
    }
  });
  $('fp').onclick = firstPerson;
  $('model').onclick = () => modelView(!inspecting);
  $('backModel').onclick = () => modelView(false);
  bindOrientation(release);
}

export { bindControls };
