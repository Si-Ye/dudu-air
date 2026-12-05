import * as T from 'three';
import { renderer, scene } from '../core/renderer.js';
import { setCloudGraphics } from '../effects/clouds.js';
import { graphicsDefaults, resolveGraphics } from '../core/graphics-preferences.js';
import { rig, skyFill, sun } from '../models/aircraft.js';
import { reflectionSky } from '../club/scenic-kit.js';
import { getPilotProfile, subscribePilotProfile } from '../club/personal/profile.js';
import { classicColors, colorsNow, daylight, fogDensity } from './regions.js';
import { sea, sky } from './terrain.js';
import { skyUniforms } from './daylight-sky.js';
import { calibrationLighting, getGraphicsSettings, quality } from '../ui/quality.js';

let preference = getPilotProfile().lighting;
let probe, prepared = false;
const sunShadow = sun.shadow;
const rim = new T.DirectionalLight(0xc1dbff, 0);
const classicDirection = new T.Vector3(30,53,33).normalize();
const classicFill = new T.Color(0xfff7e4), classicGround = new T.Color(0x9fc9cc);
const classicFog = new T.Color(), cloudFog = new T.Color(0xf1f0df);
rim.visible = false;
scene.add(rim, rim.target, sun.target);
subscribePilotProfile(profile => { preference = profile.lighting; });

function makeShadowState(map) {
  map.autoUpdate = false;
  map.normalBias = .035;
  map.bias = -.00014;
  return { map, extent: 0, size: 0 };
}
const liveShadows = makeShadowState(sunShadow);

export function prepareFlightShadows(group, changes) {
  group.traverse(mesh => {
    if (!mesh.isMesh || mesh === sky || mesh === sea) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (!materials.some(material => material.isMeshStandardMaterial && !material.transparent)) return;
    if (changes) changes.push([mesh, mesh.receiveShadow, mesh.castShadow]);
    // Opaque terrain, fittings and the aircraft cast into the local map.
    mesh.receiveShadow = mesh.castShadow = true;
  });
}

function configureShadows(settings, anchor, state) {
  const { shadowDistance: extent, shadowSize } = settings;
  const map = state.map;
  const size = Math.min(shadowSize, renderer.capabilities.maxTextureSize);
  if (state.size !== size) {
    state.size = size;
    map.dispose();
    map.map = map.mapPass = null;
    map.mapSize.set(size, size);
  }
  if (state.extent !== extent) {
    state.extent = extent;
    Object.assign(map.camera, { left: -extent, right: extent, top: extent, bottom: -extent, near: 1, far: 320 });
    map.camera.updateProjectionMatrix();
  }
  // Keep the followed subject at the same shadow texel during steady flight.
  // Rounding to a world-space grid makes sub-texel details on the pilot swim.
  sun.target.position.copy(anchor);
  sun.position.copy(daylight.direction.value).multiplyScalar(146).add(anchor);
  map.intensity = settings.ultra ? .83 : .66;
  // The airframe, pilot and other aircraft can move independently of the anchor.
  // Render their shadows for this pose. The water reflection reuses the completed map.
  map.needsUpdate = true;
}

let flightGraphics, lastValues, lastLevel, lastLighting;
function currentFlightGraphics() {
  const values = getGraphicsSettings();
  if (values !== lastValues || quality.level !== lastLevel || preference !== lastLighting) {
    lastValues = values;
    lastLevel = quality.level;
    lastLighting = preference;
    flightGraphics = resolveGraphics(values, lastLevel, preference);
  }
  return flightGraphics;
}

function configureScene(settings, anchor, shadows) {
  const { cinematic, ultra, shadowSize, reflections, water, waterReflection, clouds } = settings;
  const seaUniforms = sea.material.uniforms;
  seaUniforms.detail.value = water;
  seaUniforms.reflections.value = waterReflection ? 1 : 0;
  seaUniforms.aircraftShadow.value.copy(rig.position);
  seaUniforms.aircraftVisible.value = rig.visible && shadowSize ? 1 : 0;
  sky.material.uniforms.flightLighting.value = cinematic ? 1 : 0;
  skyUniforms.highClouds.value = clouds === 'full' && cinematic ? 1 : 0;
  setCloudGraphics(clouds);

  sun.castShadow = Boolean(shadowSize);
  if (sun.castShadow) configureShadows(settings, anchor, shadows);
  else {
    sun.target.position.set(0, 0, 0);
    sun.position.copy(daylight.direction.value).multiplyScalar(65);
  }

  skyFill.intensity = settings.classic ? 2.2 : cinematic ? .85 : 1.45;
  sun.intensity = settings.classic ? 2.6 : cinematic ? 3.12 : 2.85;
  rim.visible = cinematic;
  if (cinematic) {
    rim.intensity = ultra ? .43 : .27;
    rim.position.copy(anchor).addScaledVector(daylight.direction.value, -70);
    rim.position.y += 32;
    rim.target.position.copy(anchor);
  }
  if (reflections && !probe) probe = reflectionSky();
  scene.environment = reflections ? probe : null;
  scene.environmentIntensity = ultra ? .43 : .31;
}

function drawFlight(camera, settings) {
  const shadow = renderer.shadowMap.enabled, tone = renderer.toneMapping, exposure = renderer.toneMappingExposure;
  const far = camera.far, skySize = sky.scale.x;
  const limit = settings.distance;
  const seaScale = sea.scale.x;
  const density = scene.fog.density;
  // Preserve the extra opacity of a cloud around the pilot at any horizon setting.
  const baseFog = settings.classic ? .0031 : fogDensity;
  if (!settings.automaticDistance) scene.fog.density = Math.max(0,density - baseFog) + Math.min(baseFog,1.45 / limit);
  sea.scale.setScalar(Math.max(1, (limit + Math.hypot(camera.position.x-sea.position.x,camera.position.z-sea.position.z)) / 1300));
  sky.scale.setScalar(limit * .95 / 1000);
  if (limit !== far) {
    camera.far = limit;
    camera.updateProjectionMatrix();
  }
  renderer.shadowMap.enabled = Boolean(settings.shadowSize);
  if (settings.cinematic) {
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.14;
  }
  try { renderer.render(scene, camera); }
  finally {
    renderer.shadowMap.enabled = shadow;
    renderer.toneMapping = tone;
    renderer.toneMappingExposure = exposure;
    sea.scale.setScalar(seaScale);
    sky.scale.setScalar(skySize);
    scene.fog.density = density;
    if (limit !== far) {
      camera.far = far;
      camera.updateProjectionMatrix();
    }
  }
}

// Scope the historic palette to this draw, including its reflection pass. Home and calibration share the renderer.
function drawScene(camera, settings, anchor, shadows) {
  if (!settings.classic) {
    configureScene(settings, anchor, shadows);
    drawFlight(camera, settings);
    return;
  }
  const direction=daylight.direction.value, lightColor=sun.color;
  const fill=skyFill.color, ground=skyFill.groundColor, fog=scene.fog.color, density=scene.fog.density;
  const mist=Math.max(0,Math.min(1,(density-fogDensity)/.06));
  const uniforms=skyUniforms;
  uniforms.classicLighting.value=1;
  [uniforms.zenith.value,uniforms.airColor.value,uniforms.localWater.value,uniforms.keyColor.value]=classicColors;
  daylight.direction.value=classicDirection;
  sun.color=classicColors[3];skyFill.color=classicFill;skyFill.groundColor=classicGround;
  scene.fog.color=classicFog.copy(classicColors[1]).lerp(cloudFog,mist);
  scene.fog.density=.0031+mist*.07;
  try {
    configureScene(settings,anchor,shadows);
    drawFlight(camera,settings);
  } finally {
    uniforms.classicLighting.value=0;
    [uniforms.zenith.value,uniforms.airColor.value,uniforms.localWater.value,uniforms.keyColor.value]=colorsNow;
    daylight.direction.value=direction;
    sun.color=lightColor;skyFill.color=fill;skyFill.groundColor=ground;
    scene.fog.color=fog;scene.fog.density=density;
  }
}

export function renderFlight(camera, anchor = rig.position) {
  const settings = currentFlightGraphics();
  if (settings.shadowSize && !prepared) {
    prepareFlightShadows(scene);
    prepared = true;
  }
  drawScene(camera,settings,anchor,liveShadows);
}

export function createFlightTestDraw() {
  // Reuse the actual aircraft, terrain and materials. Keep the flight shadow map and camera untouched.
  const shadows = makeShadowState(sunShadow.clone());
  const changes = [];
  if (!prepared) prepareFlightShadows(scene, changes);
  const lighting = calibrationLighting();

  return {
    draw(camera, anchor, level) {
      const settings = resolveGraphics(graphicsDefaults, level, lighting);
      const oldClouds = setCloudGraphics(settings.clouds);
      const highClouds = skyUniforms.highClouds.value;
      const seaUniforms = sea.material.uniforms;
      const skyLighting = sky.material.uniforms.flightLighting;
      const before = {
        sea: [seaUniforms.detail.value, seaUniforms.reflections.value, seaUniforms.aircraftVisible.value],
        aircraftShadow: seaUniforms.aircraftShadow.value.clone(),
        sky: sky.position.clone(), skyLighting: skyLighting.value,
        sun: sun.position.clone(), sunTarget: sun.target.position.clone(),
        sunIntensity: sun.intensity, castShadow: sun.castShadow, fill: skyFill.intensity,
        rim: rim.position.clone(), rimTarget: rim.target.position.clone(),
        rimVisible: rim.visible, rimIntensity: rim.intensity,
        environment: scene.environment, environmentIntensity: scene.environmentIntensity,
      };
      try {
        sun.shadow = shadows.map;
        sky.position.copy(camera.position);
        drawScene(camera,settings,anchor,shadows);
      } finally {
        sun.shadow = sunShadow;
        sun.position.copy(before.sun);
        sun.target.position.copy(before.sunTarget);
        sun.intensity = before.sunIntensity;
        sun.castShadow = before.castShadow;
        skyFill.intensity = before.fill;
        rim.visible = before.rimVisible;
        rim.position.copy(before.rim);
        rim.target.position.copy(before.rimTarget);
        rim.intensity = before.rimIntensity;
        scene.environment = before.environment;
        scene.environmentIntensity = before.environmentIntensity;
        sky.position.copy(before.sky);
        skyLighting.value = before.skyLighting;
        [seaUniforms.detail.value, seaUniforms.reflections.value, seaUniforms.aircraftVisible.value] = before.sea;
        seaUniforms.aircraftShadow.value.copy(before.aircraftShadow);
        skyUniforms.highClouds.value = highClouds;
        setCloudGraphics(oldClouds);
      }
    },
    dispose() {
      shadows.map.dispose();
      if (!prepared) {
        for (const [mesh, receive, cast] of changes) {
          mesh.receiveShadow = receive;
          mesh.castShadow = cast;
        }
      }
    },
  };
}

