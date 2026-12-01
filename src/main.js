import './styles/index.css';
import { rig } from './models/aircraft.js';
import { animateMascot, pilot, stick } from './models/mascot.js';
import { canopy, rescue } from './models/parachutist.js';
import { airborne, durations, origin } from './simulation/flight-context.js';
import { flightState, rescueState, viewState } from './state/session.js';
import { perfDone, perfFlight, perfMode, setupPerf } from './diagnostics/benchmark.js';
import { clamp } from './core/math.js';
import { $, camera, canvas, renderer, scene } from './core/renderer.js';
import { bindGallery, inspecting, renderStudio } from './ui/gallery.js';
import { gauges, guide, refresh } from './ui/instruments.js';
import { bindNavigation, nav } from './ui/navigation.js';
import { beforeP, beforeQ, contact } from './world/collision.js';
import { updateFlight } from './simulation/flight.js';
import { beginImpact, updateImpact } from './effects/impact.js';
import { impact } from './state/impact.js';
import { rescuePresentation, updateRescue } from './simulation/rescue.js';
import { controlDetail } from './models/control-surfaces.js';
import { resetSmoke, smoke } from './effects/trails.js';
import { scenery } from './world/scenery.js';
import { trackCamera } from './ui/camera.js';
import { sky } from './world/terrain.js';
import { atmosphere } from './world/atmosphere.js';
import { placeMap } from './world/harbors.js';
import { bindControls } from './ui/controls.js';
import { bindFeedback } from './ui/feedback.js';
import { advanceTime, resetTime, timeFraction, timeRevision } from './simulation/timestep.js';
import { Presentation } from './core/presentation.js';
import { bindQuality, sampleQuality } from './ui/quality.js';
import { bindChallenge, stepChallenge, updateChallenge } from './ui/challenge.js';
import { uiState } from './state/ui.js';
import { bindStuntWheel } from './ui/stunt-wheel.js';
import { bindPhoto, renderPhoto } from './ui/photo.js';

for (const event of ['blur', 'focus', 'pageshow']) window.addEventListener(event, resetTime);
document.addEventListener('visibilitychange', resetTime);

bindNavigation();

bindGallery();

bindFeedback();

bindControls();
bindQuality();
bindChallenge();
bindStuntWheel();
bindPhoto();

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
  if (uiState.photo) {
    sampleQuality(now, false);
    renderPhoto();
    return;
  }
  if (inspecting) {
    sampleQuality(now, false);
    renderStudio();
    return;
  }
  const active = flightState.playing && !guide.open && !nav.open && !document.hidden && !uiState.wheel;
  sampleQuality(now, active);
  const tick = advanceTime(now, active, (tick) => {
    presentation.beforeStep();
    flightState.clock += tick;
    beforeP.copy(rig.position);
    beforeQ.copy(rig.quaternion);
    if (perfMode) {
      // Benchmark motion and samples are updated once per display frame below.
    } else if (airborne()) {
      updateFlight(tick);
      const hit = contact(beforeP, beforeQ);
      if (hit) beginImpact(hit, true);
    } else if (flightState.mode !== 'crashed') updateRescue(tick);
    updateImpact(tick);
    if (!perfMode) stepChallenge(beforeP, tick);
  });
  if (perfMode && active) perfFlight(now, tick);
  updateChallenge();
  // Camera, scenery and the aircraft use the same interpolated render pose.
  // Benchmark paths already move at display cadence and bypass interpolation.
  if (!perfMode) presentation.begin(timeFraction(), timeRevision(), flightState.mode);
  try {
    drawFrame(tick, dt);
  } finally {
    if (!perfMode) presentation.end();
  }
}

function drawFrame(tick, dt) {
  if (airborne()) animateMascot(flightState.clock);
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
  renderer.render(scene, camera);
}

placeMap(origin, 0);

resetSmoke();

refresh();

if (perfMode) setupPerf();

requestAnimationFrame(render);
