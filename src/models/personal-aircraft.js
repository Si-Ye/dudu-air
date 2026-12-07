import * as T from 'three';
import { cockpit, jet, movingSurfaces } from './aircraft.js';
import { flightArms, hindLegs, mascotSkin, pilot } from './mascot.js';
import { launchOffset, restRotation } from './parachutist.js';
import { disposePilotAppearance, setPilotAppearance } from './wardrobe.js';
import { disposeAirframePaint, setLivery, setTeamMark } from './airframe-paint.js';
import { disposeLandingGear } from './landing-gear.js';

const seatedTemplate = pilot.clone(false);
seatedTemplate.name = '肥嘟嘟';
seatedTemplate.position.copy(launchOffset);
seatedTemplate.rotation.copy(restRotation);
for (const original of [mascotSkin, hindLegs, flightArms, pilot.getObjectByName('飞行员头部')]) {
  const part = original.clone(true);
  part.visible = true;
  seatedTemplate.add(part);
}

// Capture only static airframe components. The local view can hide parts,
// move the character outside the cockpit or change pose while others join.
const aircraftTemplate = new T.Group();
aircraftTemplate.name = '飞行俱乐部机体';
for (const original of jet.children) {
  if (original === cockpit) {
    const seat = cockpit.clone(false);
    for (const part of cockpit.children) if (part !== pilot) seat.add(part.clone(true));
    seat.add(seatedTemplate);
    aircraftTemplate.add(seat);
  } else {
    aircraftTemplate.add(original.clone(true));
  }
}

// Opaque paint panels can share one draw per material on each remote wing or
// hull. Reuse the original attributes and give every instance one shared index.
aircraftTemplate.traverse(node => {
  const source = node.geometry;
  if (node.userData.livery !== true || !source?.index || !Array.isArray(node.material)) return;
  const grouped = new T.BufferGeometry(), indices = [];
  for (const [name, attribute] of Object.entries(source.attributes)) grouped.setAttribute(name, attribute);
  for (const role of node.material.keys()) {
    const start = indices.length;
    for (const part of source.groups) {
      if (part.materialIndex !== role) continue;
      for (let i = part.start; i < part.start + part.count; i++) indices.push(source.index.getX(i));
    }
    if (indices.length > start) grouped.addGroup(start, indices.length - start, role);
  }
  grouped.setIndex(indices);
  node.geometry = grouped;
});

export function createPersonalAircraft() {
  const rig = new T.Group(), airframe = aircraftTemplate.clone(true);
  rig.add(airframe);
  const seat = airframe.children.find(node => node.name === cockpit.name);
  const mascot = seat.children.find(node => node.userData.pilot);
  const flame = airframe.children.find(node => node.userData.engineFlame);
  const surfaces = movingSurfaces.map(({ axis, pivot, side }) => ({ axis, side, node: airframe.getObjectByName(pivot.name) }));
  return {
    rig,
    setLivery: id => setLivery(airframe, id),
    setPilotAppearance: appearance => setPilotAppearance(mascot, appearance),
    setTeamMark: team => setTeamMark(airframe, team),
    animate({ roll = 0, pitch = 0, boost = false, time = 0 } = {}) {
      flame.visible = Boolean(boost);
      mascot.position.y = launchOffset.y + 0.007 * Math.sin(time * 1.65);
      for (const { node, axis, side } of surfaces) node.quaternion.setFromAxisAngle(axis, side ? roll * side * 0.25 : pitch * 0.25);
    },
    setPilotVisible(visible) { mascot.visible = Boolean(visible); },
    dispose() {
      disposeLandingGear(rig);
      disposePilotAppearance(mascot);
      disposeAirframePaint(airframe);
      rig.removeFromParent();
    },
  };
}

export function applyLocalPilotProfile(profile) {
  setPilotAppearance(pilot, profile.appearance);
  setLivery(jet, profile.liveryId);
}

export function setLocalTeamMark(team) {
  setTeamMark(jet, team);
}
