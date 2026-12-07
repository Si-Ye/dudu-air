import './styles/index.css';
import { silenceGroundAlert, updateGroundAlert } from './ui/ground-alert.js';
import { bindFlightHome } from './club/flight-home.js';
import { renderFlight } from './world/flight-lighting.js';
import { clearFlares, emitFlares, updateFlares } from './club/flares.js';
import { clubFrame, initClub } from './club/client/index.js';
import { rumble } from './club/input-settings.js';
import { playSound as localSound, updateFlightAudio as soloAudio } from './club/audio/manager.js';
import { rig } from './models/aircraft.js';
import { animateMascot, pilot, stick } from './models/mascot.js';
import { canopy, rescue } from './models/parachutist.js';
import { airborne, durations, origin, velocity } from './simulation/flight-context.js';
import { flightState, rescueState, viewState } from './state/session.js';
import { perfDone, perfFlight, perfMode, setupPerf } from './diagnostics/benchmark.js';
import { V, clamp } from './core/math.js';
import { $, camera, canvas, renderer } from './core/renderer.js';
import { bindGallery, inspecting, renderStudio } from './ui/gallery.js';
import { gauges, paintGearStatus, refresh } from './ui/instruments.js';
import { bindNavigation } from './ui/navigation.js';
import { beforeP, beforeQ, contact } from './world/collision.js';
import { updateFlight } from './simulation/flight.js';
import { stepOrdnance } from './simulation/ordnance.js';
import { beginImpact, updateImpact } from './effects/impact.js';
import { impact } from './state/impact.js';
import { rescuePresentation, updateRescue } from './simulation/rescue.js';
import { controlDetail } from './models/control-surfaces.js';
import { animateLandingGear } from './models/landing-gear.js';
import { horizontalInput } from './ui/joystick.js';
import { resetSmoke, smoke } from './effects/trails.js';
import { scenery } from './world/scenery.js';
import { trackCamera } from './ui/camera.js';
import { sky } from './world/terrain.js';
import { atmosphere } from './world/atmosphere.js';
import { bindControls } from './ui/controls.js';
import { bindImmersion } from './ui/immersion.js';
import { bindInputHints, pollGamepad } from './ui/gamepad.js';
import { clearTargetLock, updateTargetLock } from './ui/target-lock.js';
import { bindFeedback } from './ui/feedback.js';
import { advanceTime, resetTime, timeFraction, timeRevision } from './simulation/timestep.js';
import { Presentation } from './core/presentation.js';
import { bindQuality, sampleQuality } from './ui/quality.js';
import { bindChallenge, renderRaceGhost, stepChallenge, updateChallenge } from './ui/challenge.js';
import { uiState } from './state/ui.js';
import { bindStuntWheel } from './ui/stunt-wheel.js';
import { bindPhoto, renderPhoto } from './ui/photo.js';
import './styles/touch-flight.css';
import './styles/themes.css';
import './styles/deck-panels.css';
import './styles/deck-instruments.css';
import { bindDesktopHints } from './ui/desktop-hints.js';
import { bindTouchLayout } from './ui/touch-layout.js';
import { bindLockPractice, lockPracticeActive, renderLockPractice, stepLockPractice } from './ui/lock-practice.js';
import { hideAirLock } from './ui/air-lock-display.js';
import { activeMelee } from './club/air-melee-mode.js';
import { bindRunway, runwayActive, runwayGroundQuiet, renderRunway, stepRunway } from './ui/runway-training.js';
import './styles/flight-menus.css';
import './styles/flight-customization.css';
import './styles/component-surfaces.css';
import './ui/practice-hud.css';
import './styles/mobile-flight.css';

for (const event of ['blur', 'focus', 'pageshow']) window.addEventListener(event, resetTime);
document.addEventListener('visibilitychange', resetTime);

bindNavigation();

bindGallery();

bindFeedback();

bindControls();
bindInputHints();
bindImmersion();
bindQuality();
bindChallenge();
bindLockPractice();
bindRunway();
bindStuntWheel();
bindPhoto();
initClub({
  onExit: practice => document.dispatchEvent(new CustomEvent(practice ? 'duel-left' : 'club-left', { detail: practice })),
  playSound: localSound, updateFlightAudio: soloAudio, emitFlares, clearFlares,
  rumble: kind => rumble(kind === 'crash' ? 170 : kind === 'hurt' ? 100 : 45),
});
bindDesktopHints();
bindTouchLayout();

rig.name = '航展飞机';

pilot.name = '肥嘟嘟';

rescue.name = '跳伞飞行员';

canopy.name = '降落伞';

stick.name = '驾驶杆';

rig.position.copy(origin);

rig.rotation.set(flightState.bank, flightState.heading, flightState.pitch, 'YZX');
const presentation = new Presentation(rig, rescue);
presentation.attach(rescuePresentation);

function render(now) {
  if (perfDone) return;
  requestAnimationFrame(render);
  const dt = clamp((now - flightState.then) / 1000, 0, 0.1);
  flightState.then = now;
  const home = $('clubHome');
  if (home.open) {
    pollGamepad(dt);
    hideAirLock();
    silenceGroundAlert();
    soloAudio(camera, false);
    sampleQuality(now, false);
    advanceTime(now, false, () => {});
    return;
  }
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  if (w !== viewState.width || h !== viewState.height) {
    viewState.width = w;
    viewState.height = h;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  pollGamepad(dt);
  const melee = activeMelee();
  if (melee?.observing) {
    silenceGroundAlert();
    sampleQuality(now, !melee.paused && !document.hidden);
    melee.draw(now, dt);
    return;
  }
  // The native full-screen settings surface covers the canvas. Network snapshots still arrive independently.
  if ($('clubSettings')?.open) {
    hideAirLock();
    silenceGroundAlert();
    soloAudio(camera, false);
    sampleQuality(now, false);
    advanceTime(now, false, () => {});
    return;
  }
  if (clubFrame(now, dt)) return;
  if (uiState.photo) {
    silenceGroundAlert();
    soloAudio(camera,false);
    clearTargetLock();
    sampleQuality(now, false);
    renderPhoto();
    return;
  }
  if (inspecting) {
    silenceGroundAlert();
    soloAudio(camera,false);
    clearTargetLock();
    sampleQuality(now, false);
    renderStudio();
    return;
  }
  const active = flightState.playing && !document.hidden && document.hasFocus() &&
    !$('toolsMenu').open && !document.querySelector('dialog[open]') && !uiState.wheel;
  sampleQuality(now, active);
  const tick = advanceTime(now, active, (tick) => {
    presentation.beforeStep();
    flightState.clock += tick;
    beforeP.copy(rig.position);
    beforeQ.copy(rig.quaternion);
    if (perfMode) {
      // Benchmark motion and samples are updated once per display frame below.
    } else if (lockPracticeActive()) {
      stepLockPractice(tick);
    } else if (runwayActive()) {
      stepRunway(tick);
    } else if (airborne()) {
      const wasGrounded = flightState.grounded;
      const { touchdown, groundImpact } = updateFlight(tick) ?? {};
      const hit = contact(beforeP, beforeQ);
      const wheelStrike = groundImpact || (touchdown?.reason ? touchdown : null);
      if (hit && (!wheelStrike || hit.t < wheelStrike.t)) beginImpact(hit, true);
      else if (wheelStrike) beginImpact({ point: V(wheelStrike.x, wheelStrike.y, wheelStrike.z),
        water: wheelStrike.water, label: groundImpact ? '滑出可用地面' : '接地失事' }, true);
      else if (wasGrounded !== flightState.grounded) {
        if (flightState.grounded) localSound('land');
        refresh();
      }
    } else if (flightState.mode !== 'crashed') updateRescue(tick);
    updateImpact(tick);
    if (!perfMode && !runwayActive()) stepOrdnance(tick);
    if (!perfMode) stepChallenge(beforeP, beforeQ, tick);
  });
  if (perfMode && active) perfFlight(now, tick);
  updateGroundAlert(active && airborne() && !flightState.grounded && !perfMode && !lockPracticeActive() && !runwayGroundQuiet() ? 'solo' : null,
    rig.position, tick, velocity, rig.quaternion);
  updateChallenge();
  // Camera, scenery and the aircraft use the same interpolated render pose.
  // Benchmark paths already move at display cadence and bypass interpolation.
  if (!perfMode) presentation.begin(timeFraction(), timeRevision(), flightState.mode);
  try {
    drawFrame(tick, dt, active);
  } finally {
    if (!perfMode) presentation.end();
  }
}

let stepAt=0;
function drawFrame(tick, dt, active) {
  soloAudio(camera,active && airborne(),flightState.actualSpeed,rig.position.y);
  if (active && flightState.mode==='landed' && flightState.actualSpeed>.15 && flightState.clock>stepAt){
    localSound(rescueState.landWater?'paddle':'step');
    stepAt=flightState.clock+(rescueState.landWater?.8:.42);
  }
  if (airborne()) animateMascot(flightState.clock);
  const gear = airborne() ? flightState.gear : 0, onWheels = airborne() && flightState.grounded;
  animateLandingGear(rig, gear, onWheels ? tick * flightState.actualSpeed : 0, onWheels ? horizontalInput() : 0);
  paintGearStatus(gear, flightState.gearDown, airborne() && !runwayActive());
  if (!runwayActive()) {
    const brake = $('runwayBrake');
    brake.hidden = !airborne() || perfMode || lockPracticeActive();
    brake.disabled = !flightState.playing;
  }
  controlDetail(tick);
  smoke(tick);
  const anchor = airborne()
    ? rig.position
    : flightState.mode === 'crashed'
      ? impact.pos
      : rescue.position;
  const watchingJet = !airborne() && flightState.mode !== 'crashed' && viewState.camMode === 3;
  scenery(watchingJet ? (impact.locked ? impact.pos : rig.position) : anchor, tick);
  trackCamera(dt);
  renderRaceGhost();
  if (runwayActive()) renderRunway();
  else if (lockPracticeActive()) renderLockPractice();
  else updateTargetLock(tick, active && airborne() && !perfMode && !$('toolsMenu').open);
  sky.position.copy(camera.position);
  atmosphere(tick, anchor);
  if (airborne() && viewState.camMode === 4) gauges();
  const infoAnchor = watchingJet ? (impact.locked ? impact.pos : rig.position) : anchor,
    infoSpeed = watchingJet
      ? impact.locked
        ? 0
        : rescueState.departureSpeed
      : flightState.actualSpeed;
  $('alt').textContent = Math.round(Math.max(0, infoAnchor.y) * 8);
  $('spd').textContent = Math.round(infoSpeed * 28.8);
  $('progress').style.transform =
    'scaleX(' +
    (flightState.mode === 'auto' || flightState.mode === 'stunt'
      ? flightState.tAct / durations[flightState.act]
      : 0) +
    ')';
  updateFlares(tick);
  renderFlight(camera, anchor);
}

scenery(origin, 0);

resetSmoke();

refresh();

if (perfMode) setupPerf();

export const flightHome = bindFlightHome();
requestAnimationFrame(render);
