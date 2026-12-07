import { actionForKey, nativeFocusKey, nativeKeyChord } from './input-bindings.js';
import { clamp } from '../core/math.js';
import { $, canvas } from '../core/renderer.js';
import { bindJoystick } from './joystick.js';
import { release } from './input-reset.js';
import { airborne, keys, nextFlightMode } from '../simulation/flight-context.js';
import { flightState, viewState } from '../state/session.js';
import { acts, guide, refresh } from './instruments.js';
import { inspecting, modelView } from './gallery.js';
import { beginAct, engageAutopilot, takeControl } from '../simulation/flight.js';
import { fireWeapon } from '../simulation/ordnance.js';
import { perfMode } from '../diagnostics/benchmark.js';
import { firstPerson } from './camera.js';
import { eject, relaunch } from '../simulation/rescue.js';
import { buzz, feedback, playSound } from './feedback.js';
import { nav } from './navigation.js';
import { uiState } from '../state/ui.js';
import { bindOrientation, stageMotion } from './orientation.js';
import { openPhoto } from './photo.js';

import { clubHandlesControl,clubCanFly,clubSelectStunt } from '../club/client/index.js';
import { clubActive } from '../club/client/mode.js';
import { soloFlare } from '../club/flares.js';
import { lookScale } from '../club/input-settings.js';
import { exitChallenge } from './challenge.js';
import { challenge } from '../state/challenge.js';
import { exitLockPractice, lockPracticeActive, lockPracticeControl } from './lock-practice.js';
import { bindGuide, openGuide } from './guide.js';
import { exitRunway, restartRunway, runwayActive } from './runway-training.js';
import { activeMelee } from '../club/air-melee-mode.js';
function manualCam() {
  if(clubActive())return;
  if (flightState.mode === 'auto' && viewState.camMode !== 4) {
    viewState.camMode = 3;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
  }
  takeControl();
}

function startFreeFlight() {
  if (clubActive()) return;
  toolsMenu.open = false;
  if (inspecting) modelView(false);
  release();
  exitLockPractice();
  exitRunway();
  exitChallenge();
  relaunch({ fromStart: true, parked: true });
  flightState.playing = true;
  manualCam();
  refresh();
}

function startAirshow() {
  if (clubActive()) return;
  exitRunway();
  toolsMenu.open = false;
  if (inspecting) modelView(false);
  release();
  exitChallenge();
  if (!airborne() || flightState.grounded) relaunch({ fromStart: true });
  flightState.playing = true;
  viewState.camMode = 0;
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  beginAct(0, true);
}

function toggleMode() {
  if (clubActive() || runwayActive() || !flightState.playing || !airborne() || flightState.grounded) return;
  switch (nextFlightMode()) {
    case 'manual':
      manualCam();
      break;
    case 'autopilot':
      release();
      exitChallenge();
      engageAutopilot();
      feedback('自动驾驶');
      break;
    case 'auto':
      startAirshow();
      break;
  }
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
  if(clubHandlesControl(code))return;
  if (toolsMenu.open || document.querySelector('dialog[open]:not(#guide):not(#stuntWheel)')) return;
  if (uiState.photo || uiState.wheel) return;
  if (perfMode) return;
  const melee = activeMelee();
  if (melee && !guide.open) return melee.key(code);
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
      openGuide();
      refresh();
    }
    return;
  }
  if (guide.open) return;
  if (lockPracticeControl(code)) return;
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
  if (runwayActive()) {
    if (code === 'KeyR') restartRunway();
    else if (flightState.playing && /^(Key[WASDB]|Shift(Left|Right))$/.test(code)) keys.add(code);
    return;
  }
  if (code === 'KeyR' && challenge.timed && challenge.status !== 'idle') {
    $('challengeRestart').click();
    return;
  }
  if (code === 'KeyR') {
    if (flightState.mode === 'crashed') $('crashRestart').click();
    else relaunch({ fromStart: true, parked: true });
    return;
  }
  if (!flightState.playing) return;
  if (code === 'KeyJ' || code === 'TouchGun' || code === 'KeyK') {
    if (!airborne() || nav.open || toolsMenu.open) return;
    if (code !== 'KeyK') keys.add(code);
    fireWeapon(code === 'KeyK');
    return;
  }
  if (code === 'KeyN') return soloFlare();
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
  if (code === 'KeyB' && airborne()) keys.add(code);
  if (code.startsWith('Shift') && airborne()) {
    keys.add(code);
    feedback('加速');
    playSound('boost');
    buzz(12);
    refresh();
  }
}

const toolsMenu = $('toolsMenu');

function updateTouchMenu() {
  const club = clubActive(), runway = runwayActive(), lock = lockPracticeActive();
  const race = challenge.status !== 'idle';
  const soloAir = !club && !runway && !lock && airborne() && !flightState.grounded;
  const available = {
    play: !club, regionShortcut: true, fp: !club || clubCanFly(), cam: !club || clubCanFly(),
    modeBtn: soloAir && !race, restartFlight: !club && !runway && !lock && !race,
    challengeRestart: !club && race, runwayRetry: runway, stuntToggle: soloAir,
    photoButton: !club && !lock, bail: soloAir, audio: true,
  };
  for (const shortcut of toolsMenu.querySelectorAll('[data-touch-command]')) {
    const { touchCommand } = shortcut.dataset;
    const button = $(touchCommand);
    shortcut.hidden = !available[touchCommand] || button.disabled;
    if (touchCommand === 'play' || touchCommand === 'fp') shortcut.textContent = button.getAttribute('aria-label');
    if (touchCommand === 'audio') shortcut.setAttribute('aria-pressed', button.getAttribute('aria-pressed'));
  }
}

function orbitBy(dx, dy) {
  if (activeMelee()?.look(dx, dy)) return;
  viewState.orbit -= dx * .008;
  viewState.elevation = clamp(viewState.elevation + dy * .005, -.43, .85);
}

function bindControls() {
  bindGuide();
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
    () => clubActive() ? clubCanFly() && !document.querySelector('dialog[open]') :
      flightState.playing &&
      !toolsMenu.open &&
      !document.querySelector('dialog[open]') &&
      !inspecting &&
      !uiState.photo && !uiState.wheel &&
      flightState.mode !== 'crashed',
    () => {
      if (airborne() && !activeMelee()) manualCam();
    },
  );
  window.addEventListener('keydown', (e) => {
    const code = actionForKey(e.code);
    if (uiState.photo || uiState.wheel) return;
    if (nativeKeyChord(e)) return;
    if (
      toolsMenu.open || nav.open ||
      document.querySelector('dialog[open]:not(#guide)') ||
      (guide.open && code !== 'KeyH') ||
      e.target.closest?.('select,input,textarea,[contenteditable]')
    )
      return;
    if (nativeFocusKey(e)) return;
    if (!code || !/^(Key[WASDBECRHFMGPJKNLT]|Digit[1-6]|Shift(Left|Right)|Space)$/.test(code) &&
        !(activeMelee() && /^(Escape|Bracket(Left|Right))$/.test(code))) return;
    e.preventDefault();
    if (!e.repeat) actionKey(code);
  });
  window.addEventListener('keyup', (e) => {
    if (keys.delete(actionForKey(e.code))) refresh();
  });
  document.addEventListener('dudu-bindings-change', release);
  window.addEventListener('blur', release);
  window.addEventListener('pagehide', release);
  toolsMenu.addEventListener('toggle', () => {
    if (!toolsMenu.open) return;
    release();
    updateTouchMenu();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) release();
  });
  acts.forEach((b, i) => (b.onclick = () => clubActive() ? clubSelectStunt(i) : beginAct(i)));
  $('cam').onclick = cycleCamera;
  $('modeBtn').onclick = toggleMode;
  $('play').onclick = pause;
  $('bail').onclick = eject;
  // Native click synthesis is unreliable for a second finger while the stick is held.
  const actions = $('clubCombatControls');
  const taps = new Map();
  actions.addEventListener('pointerdown', event => {
    const button = event.target.closest('#bail,#stuntToggle,#soloFlare,[data-hud]');
    if (event.pointerType !== 'touch' || !button || button.disabled) return;
    taps.set(event.pointerId, button);
    button.setPointerCapture(event.pointerId);
  });
  actions.addEventListener('pointerup', event => {
    const button = taps.get(event.pointerId);
    if (!button) return;
    taps.delete(event.pointerId);
    if (button.contains(document.elementFromPoint(event.clientX, event.clientY))) button.click();
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    actions.addEventListener(type, event => taps.delete(event.pointerId));
  }
  document.addEventListener('dudu-input-reset', () => taps.clear());
  actions.addEventListener('click', event => {
    if ((event.pointerType === 'touch' || event.sourceCapabilities?.firesTouchEvents)
        && event.target.closest('#bail,#stuntToggle,#soloFlare,[data-hud]')) {
      event.stopImmediatePropagation();
      event.preventDefault();
    }
  }, true);
  const captured = new Map();
  function releaseControl(button, pointerId, code) {
    if (captured.get(button)?.pointerId !== pointerId) return;
    captured.delete(button);
    if (button.hasPointerCapture(pointerId)) button.releasePointerCapture(pointerId);
    if (keys.delete(code)) refresh();
  }
  function bindHold(button, code) {
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0 || button.disabled || captured.has(button)) return;
      event.preventDefault();
      captured.set(button, { pointerId: event.pointerId, code });
      button.setPointerCapture(event.pointerId);
      actionKey(code);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => releaseControl(button, event.pointerId, code));
    }
  }
  const gun = $('gunFire');
  bindHold(gun, 'TouchGun');
  gun.addEventListener('click', e => {
    if (!e.detail) { actionKey('TouchGun'); keys.delete('TouchGun'); }
  });
  const missile = $('missileFire');
  missile.addEventListener('pointerdown', e => {
    if (e.button !== 0) return;
    e.preventDefault();
    actionKey('KeyK');
  });
  missile.addEventListener('click', e => {
    if (!e.detail) actionKey('KeyK');
  });
  $('restartFlight').onclick = () => {
    if (runwayActive()) return restartRunway();
    release();
    relaunch({ fromStart: true, parked: true });
  };
  $('help').onclick = () => { toolsMenu.open = false; release(); openGuide(); refresh(); };
  guide.addEventListener('close', () => {
    release();
    (header.inert ? fold : toolsMenu.querySelector('summary')).focus({
      preventScroll: true,
    });
  });
  for (const button of document.querySelectorAll('[data-hold]')) bindHold(button, button.dataset.hold);
  for (const button of [$('boost'), $('runwayBrake')]) {
    const code = button.dataset.hold;
    for (const type of ['keydown', 'keyup']) button.addEventListener(type, (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      if (type === 'keydown') {
        if (!e.repeat) actionKey(code);
      } else if (keys.delete(code)) refresh();
    });
    button.addEventListener('blur', () => { if (keys.delete(code)) refresh(); });
  }
  let lockCandidate = null, cameraPointer = null;
  document.addEventListener('dudu-input-reset', () => {
    for (const [button, { pointerId, code }] of captured) releaseControl(button, pointerId, code);
    lockCandidate = null;
    if (cameraPointer !== null && canvas.hasPointerCapture(cameraPointer)) canvas.releasePointerCapture(cameraPointer);
    cameraPointer = null;
  });
  const canLock = () => matchMedia('(pointer: fine)').matches && flightState.playing && flightState.mode !== 'crashed'
    && !inspecting && !uiState.photo && !uiState.wheel && !toolsMenu.open && !document.querySelector('dialog[open]')
    && !perfMode;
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
    if (document.pointerLockElement === canvas && canLock()) orbitBy(e.movementX * lookScale(), e.movementY * lookScale());
  });
  canvas.addEventListener('pointerdown', (e) => {
    lockCandidate = null;
    if (uiState.photo || e.button !== 0 || document.pointerLockElement || cameraPointer !== null) return;
    if (e.pointerType === 'mouse' && canLock()) lockCandidate = [e.clientX, e.clientY];
    viewState.drag = [e.clientX, e.clientY];
    cameraPointer = e.pointerId;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (uiState.photo) return;
    if (!viewState.drag || cameraPointer !== e.pointerId) return;
    if (lockCandidate && Math.hypot(e.clientX - lockCandidate[0], e.clientY - lockCandidate[1]) > 4)
      lockCandidate = null;
    const [dx, dy] = stageMotion(e.clientX - viewState.drag[0], e.clientY - viewState.drag[1]);
    if (inspecting) {
      viewState.inspectAz -= dx * 0.008;
      viewState.inspectEl = clamp(viewState.inspectEl + dy * 0.005, -0.13, 1.22);
    } else {
      orbitBy(dx * lookScale(), dy * lookScale());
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
    canvas.addEventListener(event, e => {
      if (cameraPointer !== e.pointerId) return;
      cameraPointer = null;
      viewState.drag = null;
    });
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
      else if (!activeMelee()?.freeLook) viewState.zoom = clamp(viewState.zoom * Math.exp(e.deltaY * 0.001), 0.66, 1.65);
    },
    {
      passive: false,
    },
  );
  document.addEventListener('pointerdown', (e) => {
    if (toolsMenu.open && !toolsMenu.contains(e.target)) toolsMenu.open = false;
  });
  toolsMenu.addEventListener('click', (e) => {
    const button = e.target.closest('button');
    if (!button) return;
    toolsMenu.open = false;
    if (!button.dataset.touchCommand) return;
    toolsMenu.querySelector('summary').focus({ preventScroll: true });
    $(button.dataset.touchCommand).click();
  });
  document.addEventListener('keydown', (e) => {
    if (nativeKeyChord(e) || e.target.closest?.('input,textarea,select,[contenteditable]')) return;
    if (e.key === 'Escape' && document.pointerLockElement === canvas) document.exitPointerLock();
    if (actionForKey(e.code) !== 'Escape' || nativeFocusKey(e)) return;
    if (toolsMenu.open) {
      toolsMenu.open = false;
      toolsMenu.querySelector('summary').focus();
      return;
    }
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (e.code !== 'Escape' && dialog && !e.defaultPrevented) {
      e.preventDefault();
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    }
  });
  $('fp').onclick = firstPerson;
  $('model').onclick = () => modelView(!inspecting);
  $('backModel').onclick = () => modelView(false);
  bindOrientation(release);
}

export { actionKey, bindControls, manualCam, orbitBy, startFreeFlight };
