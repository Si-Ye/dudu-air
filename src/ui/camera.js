import { V, clamp, smooth } from '../core/math.js';
import { airborne, forward, worldUp } from '../simulation/flight-context.js';
import { flightState, viewState } from '../state/session.js';
import { camera } from '../core/renderer.js';
import { impact } from '../state/impact.js';
import { impactView } from '../effects/impact.js';
import { rig } from '../models/aircraft.js';
import { freeJetVelocity } from '../simulation/flight-context.js';
import { glideDirection } from '../simulation/flight.js';
import { groundAt } from '../world/collision.js';
import { rescue } from '../models/parachutist.js';
import { inspecting } from './gallery.js';
import { refresh } from './instruments.js';
import { AIRPORT, AIRPORT_HANGAR } from '../club/shared/airport.js';
import { localAirport } from '../club/shared/world.js';

const look = V(),
  camTarget = V(),
  aim = V(),
  offset = V(),
  renderForward = V();

function trackCamera(dt) {
  if (airborne() && viewState.camMode === 4) {
    cockpitCam();
    return;
  }
  camera.up.copy(worldUp);
  if (camera.fov !== 35) {
    camera.fov = 35;
    camera.updateProjectionMatrix();
  }
  if (!airborne() && flightState.mode !== 'crashed' && viewState.camMode === 3) {
    const focus = impact.locked ? impact.pos : rig.position,
      dir = glideDirection.copy(freeJetVelocity);
    dir.y = 0;
    dir.normalize();
    camTarget.copy(focus).addScaledVector(dir, -16);
    camTarget.y = Math.max(focus.y + 6, groundAt(camTarget.x, camTarget.z) + 1.2);
    camera.position.lerp(camTarget, viewState.first ? 1 : 1 - Math.exp(-dt * 5));
    camera.lookAt(focus.x, focus.y + 1, focus.z);
    viewState.first = false;
    return;
  }
  if (flightState.mode === 'crashed') {
    const j = Math.sin(impact.age * 47) * Math.exp(-impact.age * 5) * 0.45;
    const retreat = 1 + 0.18 * smooth(impact.age / 4);
    camera.position.copy(impactView).multiplyScalar(retreat).add(impact.pos);
    camera.position.y += j;
    camera.position.x += j;
    camera.lookAt(
      aim.copy(impact.pos).add(V(0, 1.35 + (impact.water ? 0 : 1.8 * smooth(impact.age / 4)), 0)),
    );
    viewState.first = true;
    return;
  }
  const fly = airborne(),
    anchor = fly ? rig.position : rescue.position,
    ar = viewState.width / viewState.height,
    chasing = fly && viewState.camMode === 3;
  renderForward.copy(forward).applyQuaternion(rig.quaternion);
  const renderHeading = Math.hypot(renderForward.x, renderForward.z) > .03
    ? Math.atan2(-renderForward.z, renderForward.x) : flightState.heading;
  const az = fly
    ? [0.43, 0.47, -0.76, -1.73][viewState.camMode] +
      (chasing
        ? (flightState.mode === 'manual' || flightState.mode === 'autopilot')
          ? renderHeading
          : flightState.startHeading
        : 0)
    : 0.54;
  const el =
    (fly
      ? [0.175, 0.14, 0.3, 0.28][viewState.camMode]
      : (flightState.mode === 'landed' ? [0.32, 0.21, 0.48] : [0.18, 0.14, 0.37])[
          viewState.camMode % 3
        ]) + viewState.elevation;
  const spread = fly
    ? [14.6, 5.45, 23, 17][viewState.camMode]
    : flightState.mode === 'landed'
      ? [8.9, 6.8, 16][viewState.camMode % 3]
      : [15.4, 11.9, 24][viewState.camMode % 3];
  const distance =
    spread *
    (flightState.mode === 'landed' ? clamp(1.08 / ar, 1, 1.46) : Math.max(1, 1.24 / ar)) *
    viewState.zoom *
    (chasing ? 1 + (flightState.mult - 1) * 0.11 : 1);
  offset
    .set(
      Math.sin(az + viewState.orbit) * Math.cos(el),
      Math.sin(el),
      Math.cos(az + viewState.orbit) * Math.cos(el),
    )
    .multiplyScalar(distance);
  aim.copy(anchor);
  aim.y += fly
    ? viewState.camMode === 1
      ? 1.55
      : 0.65
    : flightState.mode === 'chute'
      ? 1.65
      : flightState.mode === 'landed'
        ? 0.5
        : 1.0;
  if (fly && ar > 1.2 && !chasing) aim.x -= viewState.camMode === 1 ? 0.4 : 0.64;
  if (chasing) {
    aim.x += 2.4 * Math.cos(renderHeading);
    aim.z -= 2.4 * Math.sin(renderHeading);
  }
  camTarget.copy(anchor).add(offset);
  if (!fly) {
    camTarget.y += 1.3;
    if (flightState.mode === 'landed')
      camTarget.y = Math.max(camTarget.y, groundAt(camTarget.x, camTarget.z) + 1.1);
  }
  if (fly) {
    for (let i = 1; i <= 6; i++) {
      const u = i / 6,
        xx = aim.x + (camTarget.x - aim.x) * u,
        zz = aim.z + (camTarget.z - aim.z) * u;
      camTarget.y = Math.max(camTarget.y, aim.y + (groundAt(xx, zz) + 0.45 - aim.y) / u);
    }
    if (flightState.grounded) {
      const local = localAirport(anchor.x, anchor.z), hangar = AIRPORT_HANGAR;
      const x = local.x - hangar.x, z = local.z - hangar.z;
      if (Math.abs(x) < hangar.width / 2 && Math.abs(z) < hangar.depth / 2) {
        const insideWidth = hangar.width / 2 - .75, insideDepth = hangar.depth / 2 - .75;
        camTarget.x = anchor.x - x + clamp(camTarget.x - anchor.x + x, -insideWidth, insideWidth);
        camTarget.z = anchor.z - z + clamp(camTarget.z - anchor.z + z, -insideDepth, insideDepth);
        camTarget.y = Math.min(camTarget.y, AIRPORT.ground + 4.0);
      }
    }
  }
  if (!fly && flightState.mode === 'landed') {
    const hDist = Math.hypot(offset.x, offset.z),
      base = Math.atan2(offset.x, offset.z),
      baseY = anchor.y + offset.y + 1.3;
    let best = Infinity;
    for (const turn of [0, -0.53, 0.53, -1.07, 1.07, -1.6, 1.6, -2.38, 2.38, Math.PI]) {
      const dx = hDist * Math.sin(base + turn),
        dz = hDist * Math.cos(base + turn);
      let cy = baseY;
      for (let k = 1; k <= 8; k++) {
        const u = k / 8,
          h = groundAt(aim.x + dx * u, aim.z + dz * u);
        cy = Math.max(cy, aim.y + (h + 0.38 - aim.y) / u);
      }
      const cost = cy - baseY + Math.abs(turn) * 0.93;
      if (cost < best) {
        best = cost;
        camTarget.set(aim.x + dx, cy, aim.z + dz);
      }
      if (best < 0.1) break;
    }
  }
  camTarget.y = Math.max(camTarget.y, 1);
  const s = viewState.first ? 1 : 1 - Math.exp(-dt * 8.5);
  camera.position.lerp(camTarget, s);
  look.lerp(aim, s);
  camera.lookAt(look);
  viewState.first = false;
}

function firstPerson() {
  if (!airborne() || inspecting) return;
  if (viewState.camMode === 4) viewState.camMode = viewState.oldView;
  else {
    viewState.oldView = viewState.camMode;
    viewState.camMode = 4;
  }
  viewState.first = true;
  viewState.orbit = viewState.elevation = 0;
  viewState.zoom = 1;
  refresh();
}

function cockpitCam() {
  const landscape = viewState.width > viewState.height;
  const fov = landscape ? 73 - 14 * clamp((520 - viewState.height) / 140, 0, 1) : 73;
  if (camera.fov !== fov) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
  camera.position.copy(offset.set(-0.39, 1.76, 0).applyQuaternion(rig.quaternion)).add(rig.position);
  camera.up.set(0, 1, 0).applyQuaternion(rig.quaternion);
  // Short portrait viewports need room below the panel for the touch controls.
  const portraitTilt = landscape ? 0 : clamp((780 - viewState.height) * 0.00054, 0, 0.12);
  const pitch = -0.18 - portraitTilt - viewState.elevation, yaw = viewState.orbit;
  const sight = aim.set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch),
    -Math.cos(pitch) * Math.sin(yaw)).applyQuaternion(rig.quaternion);
  camera.lookAt(sight.add(camera.position));
  viewState.first = true;
}

export { firstPerson, trackCamera };
