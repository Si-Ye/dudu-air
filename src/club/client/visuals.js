import * as T from 'three';
import { prepareFlightShadows, renderFlight } from '../../world/flight-lighting.js';
import { silenceGroundAlert, updateGroundAlert } from '../../ui/ground-alert.js';
import { $, camera, renderer, scene } from '../../core/renderer.js';
import { fire, rig, weaponStations } from '../../models/aircraft.js';
import { animateMascot, pilot } from '../../models/mascot.js';
import { rescue } from '../../models/parachutist.js';
import { applyLocalPilotProfile, createPersonalAircraft, setLocalTeamMark } from '../../models/personal-aircraft.js';
import { controlDetail } from '../../models/control-surfaces.js';
import { makeOrdnanceEffects, projectileModel } from '../../effects/ordnance.js';
import { velocity } from '../../simulation/flight-context.js';
import { resetTime } from '../../simulation/timestep.js';
import { flightState, viewState } from '../../state/session.js';
import { trackCamera } from '../../ui/camera.js';
import { gauges, refresh } from '../../ui/instruments.js';
import { clearTargetLock } from '../../ui/target-lock.js';
import { scenery } from '../../world/scenery.js';
import { sky } from '../../world/terrain.js';
import { paintAtmosphere } from '../../world/atmosphere.js';
import { atmosphere } from '../../world/atmosphere.js';
import { groundAt } from '../../world/collision.js';
import { getPilotProfile } from '../personal/profile.js';
import { MAP_DEPTH, MAP_WIDTH, ZONES, worldDelta } from '../shared/world.js';
import { FLARE_RELEASE_SECONDS, WEAPON_STATIONS } from '../shared/weapons.js';
import { AirspaceBoundary } from './airspace.js';
import { updateFlares } from '../flares.js';

const forward = new T.Vector3(1, 0, 0);
const identity = new T.Quaternion();
const hiddenSceneNames = new Set(['航展烟带', '飞行弹迹', '穿环航线', '碰撞粒子']);
const localMounts = weaponStations.map(station => station.missileMount);

function nearest(position, anchor, out) {
  return out.set(anchor.x + worldDelta(position.x - anchor.x, MAP_WIDTH), position.y,
    anchor.z + worldDelta(position.z - anchor.z, MAP_DEPTH));
}

function appearanceKey(player) { return JSON.stringify([player.appearance, player.livery, player.team]); }

import {playSound} from '../audio/manager.js';

export class ClubVisuals {
  constructor({ updateFlightAudio, emitFlares, clearFlares }) {
    this.updateFlightAudio = updateFlightAudio;
    this.emitFlares = emitFlares;
    this.clearFlares = clearFlares;
    this.group = new T.Group();
    this.group.name = '飞行俱乐部联机实体';
    this.group.visible = false;
    this.boundary = new AirspaceBoundary(this.group);
    this.fx = makeOrdnanceEffects(this.group);
    this.models = new Map();
    this.projectiles = new Map();
    this.projectilePool = { bullet: [], missile: [] };
    this.anchor = new T.Vector3();
    this.wanted = new T.Vector3();
    this.direction = new T.Vector3();
    this.fxPoint = new T.Vector3();
    this.orientation = new T.Quaternion();
    this.observer = new T.Vector3();
    this.events = [];
    this.mountEvents = new Map();
    this.localAppearance = '';
    this.frameStamp = 0;
    scene.add(this.group);
  }

  enter() {
    if (this.saved) return;
    this.saved = {
      flight: { ...flightState }, view: { ...viewState }, position: rig.position.clone(), rotation: rig.quaternion.clone(),
      cameraPosition: camera.position.clone(), cameraRotation: camera.quaternion.clone(), cameraFov: camera.fov,
      velocity: velocity.clone(), hidden: [],
      mounts: localMounts.map(mount => mount.visible),
    };
    for (const child of scene.children) if (hiddenSceneNames.has(child.name) || child === rescue) {
      this.saved.hidden.push([child, child.visible]);
      child.visible = false;
    }
    this.saved.hidden.push([rig, rig.visible], [pilot, pilot.visible], [fire, fire.visible]);
    clearTargetLock();
    this.clearFlares?.();
    flightState.mode = 'manual';
    flightState.playing = true;
    viewState.camMode = 3;
    viewState.orbit = viewState.elevation = 0;
    viewState.zoom = 1;
    viewState.first = true;
    this.group.visible = true;
    refresh();
  }

  clear() {
    this.boundary.hide();
    this.fx.clear();
    this.events.length = 0;
    this.mountEvents.clear();
    this.watchedId = null;
    this.localLife = null;
    this.observerSet = false;
    for (const model of this.models.values()) model.dispose();
    this.models.clear();
    for (const [id, entity] of this.projectiles) this.removeProjectile(id, entity);
  }

  leave() {
    this.clear();
    this.group.visible = false;
    if (!this.saved) return;
    this.clearFlares?.();
    silenceGroundAlert();
    this.updateFlightAudio?.(camera, false, 0, 0);
    const { flight, view, position, rotation, cameraPosition, cameraRotation, cameraFov, velocity: oldVelocity,
      hidden, mounts } = this.saved;
    this.saved = null;
    this.localAppearance = '';
    Object.assign(flightState, flight, { then: performance.now() });
    const { width, height } = viewState;
    Object.assign(viewState, view, { width, height, first: true });
    rig.position.copy(position);
    rig.quaternion.copy(rotation);
    camera.position.copy(cameraPosition);
    camera.quaternion.copy(cameraRotation);
    camera.fov = cameraFov;
    camera.updateProjectionMatrix();
    velocity.copy(oldVelocity);
    for (const [object, visible] of hidden) object.visible = visible;
    for (const [i, mount] of localMounts.entries()) mount.visible = mounts[i];
    setLocalTeamMark(null);
    applyLocalPilotProfile(getPilotProfile());
    resetTime();
    refresh();
  }

  queue(event) {
    if (event.kind === 'missile' && WEAPON_STATIONS.some(station => station.key === event.station)) {
      let stations = this.mountEvents.get(event.playerId);
      if (!stations) this.mountEvents.set(event.playerId, stations = new Map());
      stations.set(event.station, event);
    }
    if (Number.isFinite(event.x) && Number.isFinite(event.y) && Number.isFinite(event.z)) {
      if (this.events.length === 48) this.events.shift();
      this.events.push(event);
    }
  }

  position(position, out = new T.Vector3()) { return nearest(position, this.anchor, out); }

  drawMounts(mounts, player, weapons, snapshotTime) {
    const events = this.mountEvents.get(player.id);
    for (const [i, mount] of mounts.entries()) {
      if (!mount) continue;
      const station = WEAPON_STATIONS[i].key;
      const launch = events?.get(station);
      const awaitingSnapshot = launch && launch.lifeId === player.lifeId && launch.serverTime > snapshotTime;
      if (!awaitingSnapshot) events?.delete(station);
      mount.visible = weapons && !awaitingSnapshot && player.missileMounts?.[i] !== false;
    }
    if (events?.size === 0) this.mountEvents.delete(player.id);
  }

  draw({ snapshot, sampled, local, predicted, watched, room, dt, hud, liveAudio, serverNow = snapshot.serverTime }) {
    this.enter();
    this.frameStamp += dt;
    const target = local?.alive ? predicted : watched;
    const zone = ZONES[room.settings.zone] ?? ZONES.coast;
    const nextWatchedId = target?.id ?? null;
    const newView = this.watchedId !== nextWatchedId || (local?.alive && this.localLife !== local.lifeId) || !this.observerSet;
    if (!this.observerSet) {
      this.observer.set(zone.x, 36, zone.z);
      this.anchor.copy(this.observer);
      this.observerSet = true;
    }
    if (newView) viewState.first = true;
    this.watchedId = nextWatchedId;
    this.localLife = local?.lifeId;
    this.position(target ?? this.observer, this.wanted);
    const smoothing = newView || !local?.alive ? 1 : 1 - Math.exp(-dt * 22);
    this.anchor.lerp(this.wanted, smoothing);
    this.boundary.update(room.settings.mode === 'team' ? zone : null,this.anchor);
    rig.position.copy(this.anchor);
    if (target?.q) {
      this.orientation.fromArray(target.q);
      rig.quaternion.slerp(this.orientation, newView ? 1 : 1 - Math.exp(-dt * 25));
    } else rig.quaternion.copy(identity);
    rig.visible = Boolean(local?.alive);
    const livePlayer = local?.alive ? local : null;
    const weapons = room.settings.mode === 'team' || room.settings.showWeapons !== false;
    if (livePlayer) {
      if (this.localAppearance !== appearanceKey(livePlayer)) {
        this.localAppearance = appearanceKey(livePlayer);
        setLocalTeamMark(room.settings.mode === 'team' ? livePlayer.team : null);
        applyLocalPilotProfile({ appearance: livePlayer.appearance, liveryId: livePlayer.livery });
      }
      pilot.visible = viewState.camMode !== 4;
      fire.visible = livePlayer.mult > 1.08;
      this.drawMounts(localMounts, livePlayer, weapons, snapshot.serverTime);
      if (livePlayer.flareUntil > serverNow) {
        this.emitFlares?.(rig,livePlayer.lifeId,(livePlayer.flareUntil-serverNow)/1000);
      }
      animateMascot(this.frameStamp);
      controlDetail(dt);
    }
    flightState.clock = snapshot.worldTime ?? snapshot.tick / 30;
    flightState.heading = target?.heading ?? 0;
    flightState.actualSpeed = target?.speed ?? 0;
    flightState.mult = target?.mult ?? 1;
    velocity.set(target?.vx ?? 0, target?.vy ?? 0, target?.vz ?? 0);
    scenery(this.anchor, dt);
    const localCamera = viewState.camMode;
    if (!local?.alive) viewState.camMode = 3;
    trackCamera(dt);
    viewState.camMode = localCamera;
    camera.updateMatrixWorld();
    sky.position.copy(camera.position);
    paintAtmosphere(this.anchor, this.frameStamp);
    atmosphere(dt, this.anchor);
    if (local?.alive && viewState.camMode === 4) gauges();
    $('alt').textContent = Math.round(Math.max(0, this.anchor.y) * 8);
    $('spd').textContent = Math.round((target?.speed ?? 0) * 28.8);
    const ownsAircraft = liveAudio && local?.alive && !document.querySelector('dialog[open]') && !document.getElementById('toolsMenu').open;
    updateGroundAlert(ownsAircraft ? 'club-' + local.id + '-' + local.lifeId : null, target, dt, velocity, target?.q ? this.orientation.fromArray(target.q) : rig.quaternion);
    this.updateFlightAudio?.(camera, liveAudio && Boolean(local?.alive), target?.speed ?? 0, this.anchor.y);
    const teamWatch = Boolean(local?.alive || watched);
    const remote = this.drawPlayers(sampled.players, snapshot, local, teamWatch, room.settings.mode === 'team', weapons, serverNow);
    this.drawProjectiles(sampled.projectiles, teamWatch, dt);
    this.drawEvents(snapshot.players, teamWatch, local?.id, serverNow);
    updateFlares(dt);
    if (teamWatch && target?.hp <= 55 && Math.floor(this.frameStamp * 14) !== Math.floor((this.frameStamp - dt) * 14)) {
      this.fx.trail(this.fxPoint.copy(rig.position).addScaledVector(this.direction.copy(forward).applyQuaternion(rig.quaternion), -4));
    }
    this.fx.step(dt);
    hud.radar(remote, { id: target?.id, team: target?.team, position: this.anchor }, camera, room.settings.mode, local?.lockTargetId, teamWatch);
    renderFlight(camera, this.anchor);
  }

  drawPlayers(players, authority, local, viewPeers, teamMode, weapons, serverNow) {
    const rendered = [];
    const remaining = new Set(this.models.keys());
    const emitSmoke = Math.floor(this.frameStamp * 10) !== Math.floor((this.frameStamp - .017) * 10);
    for (const current of authority.players) {
      const { id } = current;
      if (id === local?.id) continue;
      let model = this.models.get(id);
      if (!model && current.alive && viewPeers) {
        model = createPersonalAircraft();
        prepareFlightShadows(model.rig);
        model.rig.name = `联机飞机 ${id}`;
        model.rig.userData.clubPlayerId = id;
        model.mounts = WEAPON_STATIONS.map(({ label }) => model.rig.getObjectByName(`${label}挂弹`));
        this.group.add(model.rig);
        this.models.set(id, model);
      }
      if (!model) continue;
      remaining.delete(id);
      const oldPose = players.find(player => player.id === id);
      const pose = oldPose?.lifeId === current.lifeId ? oldPose : current;
      this.position(pose, model.rig.position);
      model.rig.quaternion.fromArray(pose.q);
      const visible = current.alive && viewPeers && model.rig.position.distanceToSquared(this.anchor) < 620 ** 2;
      model.rig.visible = visible;
      const distance=model.rig.position.distanceToSquared(camera.position);
      if(visible && local?.alive && model.approaching && distance<16**2){
        playSound('flyby',model.rig.position,{volume:.4});
        model.approaching=false;
      }else if(distance>32**2)model.approaching=true;
      if (!visible) continue;
      if (current.flareUntil > serverNow) {
        this.emitFlares?.(model.rig,current.lifeId,(current.flareUntil-serverNow)/1000);
      }
      const key = appearanceKey(current);
      if (key !== model.appearanceKey) {
        model.appearanceKey = key;
        model.setLivery(current.livery);
        model.setPilotAppearance(current.appearance);
        model.setTeamMark(teamMode ? current.team : null);
      }
      this.drawMounts(model.mounts, current, weapons, authority.serverTime);
      model.animate({ roll: current.rollRate, pitch: current.pitchRate, boost: current.mult > 1.08, time: this.frameStamp });
      if (current.hp <= 55 && emitSmoke) this.fx.trail(this.fxPoint.copy(model.rig.position).addScaledVector(this.direction.copy(forward).applyQuaternion(model.rig.quaternion), -4));
      rendered.push({ ...current, position: model.rig.position });
    }
    for (const id of remaining) {
      this.models.get(id).dispose();
      this.models.delete(id);
      this.mountEvents.delete(id);
    }
    return rendered;
  }

  removeProjectile(id, entity) {
    entity.object.visible = false;
    this.projectiles.delete(id);
    this.projectilePool[entity.kind].push(entity.object);
  }

  drawProjectiles(projectiles, viewPeers, dt) {
    const existing = new Set(this.projectiles.keys());
    if (viewPeers) for (const p of projectiles) {
      if (this.position(p, this.fxPoint).distanceToSquared(this.anchor) > 360 ** 2) continue;
      let entity = this.projectiles.get(p.id);
      if (!entity) {
        const object = this.projectilePool[p.kind]?.pop() ?? projectileModel(p.kind === 'missile');
        this.group.add(object);
        object.visible = true;
        entity = { object, kind: p.kind, trail: 0 };
        this.projectiles.set(p.id, entity);
      }
      existing.delete(p.id);
      entity.object.position.copy(this.fxPoint);
      this.direction.set(p.vx, p.vy, p.vz).normalize();
      if (this.direction.lengthSq() > .01) entity.object.quaternion.setFromUnitVectors(forward, this.direction);
      if (p.kind === 'missile') {
        entity.trail += dt;
        if (entity.trail > .046) {
          entity.trail = 0;
          this.fx.trail(this.fxPoint.addScaledVector(this.direction, -1.2));
        }
      }
    }
    for (const id of existing) this.removeProjectile(id, this.projectiles.get(id));
  }

  drawEvents(players, visible, localId, serverNow) {
    for (const event of this.events.splice(0)) {
      if (!visible) continue;
      this.position(event, this.fxPoint);
      if (this.fxPoint.distanceToSquared(this.anchor) > 390 ** 2) continue;
      if (event.kind === 'death' || event.kind === 'hit' || event.kind === 'impact') {
        this.fx.burst(this.fxPoint, this.fxPoint.y < 1 && groundAt(this.fxPoint.x, this.fxPoint.z) < .1,
          event.kind === 'death' || event.kind === 'impact' || event.weapon === 'missile');
      } else if (event.kind === 'gun' || event.kind === 'missile') {
        this.fx.muzzle(this.fxPoint, event.kind === 'missile');
      } else if (event.kind === 'flare') {
        const player = players.find(item => item.id === event.playerId);
        const source = event.playerId === localId ? rig : this.models.get(event.playerId)?.rig;
        if (player?.alive && (event.lifeId == null || player.lifeId === event.lifeId)) {
          const end = player.flareUntil || (event.serverTime ?? serverNow) + FLARE_RELEASE_SECONDS * 1000;
          this.emitFlares?.(source,player.lifeId,(end-serverNow)/1000);
        }
      }
    }
  }
}
