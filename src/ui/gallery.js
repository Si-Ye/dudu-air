import * as T from 'three';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { flightArms, pilot, relaxedArms } from '../models/mascot.js';
import { footPair, kit, legs, localFoot, poseArms, poseLeg, standMode } from '../models/parachutist.js';
import { $, renderer } from '../core/renderer.js';
import { viewState } from '../state/session.js';
import { mesh, oval } from '../core/geometry.js';
import { resetStick } from './joystick.js';
import { keys } from '../simulation/flight-context.js';
import { refresh } from './instruments.js';
import { resetTime } from '../simulation/timestep.js';

let inspecting = false;

const studio = new T.Scene();

studio.background = new T.Color(0xf0e7cc);

const studioCam = new T.PerspectiveCamera(34, 1, 0.05, 20);

studio.add(new T.HemisphereLight(0xfff8e4, 0xd7b992, 2.25));

const softbox = new T.DirectionalLight(0xfff1d3, 2.0);

softbox.position.set(-3, 5, 3);

studio.add(softbox);

let gallery;

function ensureGallery() {
  if (gallery) return;
  // The studio owns its bone transforms. Only the immutable meshes and
  // materials are shared with the pilot in the game.
  const saved = [];
  pilot.traverse(node => saved.push({ node, visible: node.visible,
    position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(),
    geometry: node.geometry }));
  try {
    standMode(false);
    footPair.visible = false;
    kit.visible = false;
    flightArms.visible = false;
    relaxedArms.visible = true;
    const exhibit = cloneSkeleton(pilot);

    exhibit.name = '肥嘟嘟 · 完整坐姿';
    exhibit.scale.setScalar(1);
    exhibit.getObjectByName('坐姿后肢').scale.setScalar(1);
    exhibit.position.set(0, 0.43, 0);
    exhibit.rotation.set(0, 0, 0);
    exhibit.getObjectByName('握杆前爪').visible = false;
    exhibit.getObjectByName('抱腹前爪').visible = true;
    studio.add(exhibit);

    function galleryPose(underCanopy) {
      standMode(true);
      footPair.visible = true;
      kit.visible = underCanopy;
      flightArms.visible = relaxedArms.visible = false;
      for (const l of legs)
        poseLeg(
          l,
          localFoot.set(l.side * 0.37, underCanopy ? -0.72 : -0.885, underCanopy ? 0.12 : 0),
          underCanopy ? 0.14 : 0,
        );
      poseArms(underCanopy ? 'canopy' : 'walk');
      const model = cloneSkeleton(pilot);
      model.scale.setScalar(1);
      model.rotation.set(0, 0, 0);
      model.position.set(0, underCanopy ? 0.91 : 1.025, 0);
      model.name = underCanopy ? '伞降装备展示' : '完整站姿';
      model.visible = false;
      studio.add(model);
      return model;
    }

    gallery = [exhibit, galleryPose(false), galleryPose(true)];
    gallery.forEach((g, i) => { g.visible = i === Number($('poseSelect').value); });
  } finally {
    for (const s of saved) {
      s.node.visible = s.visible;
      s.node.position.copy(s.position);
      s.node.quaternion.copy(s.quaternion);
      s.node.scale.copy(s.scale);
      if (s.geometry) s.node.geometry = s.geometry;
    }
    pilot.updateMatrixWorld(true);
  }
}

const platform = mesh(studio, new T.CylinderGeometry(1.47, 1.53, 0.11, 96), 0xc6b897, 0, -0.045, 0);

oval(studio, 0, 0.016, -0.12, 0.79, 0.013, 0.95, 0xc1a973);

function modelView(on) {
  resetTime();
  inspecting = on;
  document.body.classList.toggle('inspecting', on);
  $('modelBar').hidden = !on;
  $('model').setAttribute('aria-pressed', String(on));
  resetStick();
  keys.clear();
  viewState.drag = null;
  if (on) {
    ensureGallery();
    viewState.inspectAz = 0;
    viewState.inspectEl = 0.12;
    viewState.inspectDistance = Number($('poseSelect').value) ? 6.5 : 5.75;
  }
  refresh();
}

function renderStudio() {
  const ar = viewState.width / viewState.height,
    d = viewState.inspectDistance * Math.max(1, 0.85 / ar);
  const focusY = $('poseSelect').value === '0' ? 1.26 : 1.44;
  studioCam.aspect = ar;
  studioCam.updateProjectionMatrix();
  studioCam.position.set(
    d * Math.sin(viewState.inspectAz) * Math.cos(viewState.inspectEl),
    focusY + d * Math.sin(viewState.inspectEl),
    d * Math.cos(viewState.inspectAz) * Math.cos(viewState.inspectEl),
  );
  studioCam.lookAt(0, focusY, 0);
  renderer.render(studio, studioCam);
}

function bindGallery() {
  $('poseSelect').onchange = () => {
    const selected = Number($('poseSelect').value);
    ensureGallery();
    gallery.forEach((g, i) => (g.visible = i === selected));
    viewState.inspectDistance = selected ? 6.5 : 5.75;
    viewState.inspectEl = 0.12;
  };
}

export { bindGallery, inspecting, modelView, renderStudio };
