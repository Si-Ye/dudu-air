import * as T from 'three';
import { scene } from '../core/renderer.js';
import { rig, weaponStations } from '../models/aircraft.js';
import { airborne, forward, keys } from './flight-context.js';
import { flightState } from '../state/session.js';
import { makeOrdnanceEffects, projectileModel } from '../effects/ordnance.js';
import { breakScenery, projectileContact } from '../world/projectile-contact.js';
import { playSound } from '../ui/feedback.js';
import { clearTargetLock, lockedScenery, targetPoint } from '../ui/target-lock.js';
import { padInput } from '../state/gamepad.js';
import { clubActive } from '../club/client/mode.js';
import { SOLO_WEAPONS } from '../club/shared/weapons.js';

const shots = [], next = new T.Vector3();
const layer = new T.Group();
layer.name = '飞行弹迹';
scene.add(layer);
let effects, gunDelay = 0, missileDelay = 0, gunSide = 0, missileSide = 0;
const refill = [0, 0], targetPosition = new T.Vector3();

function retire(shot) {
  shot.model.visible=false;
  shot.voice?.stop();
  shot.voice=null;
  shot.soundLife=(shot.soundLife||0)+1;
}
export function fireWeapon(missile) {
  if (clubActive() || !airborne() || !flightState.playing ||
      (missile ? Math.max(missileDelay, refill[missileSide]) : gunDelay) > 0) return;
  let shot = shots.find(item => item.missile === missile && !item.model.visible);
  if (!shot) {
    const model = projectileModel(missile);
    model.name = missile ? '航展导弹' : '黄色曳光';
    layer.add(model);
    shot = { missile, model, velocity: new T.Vector3(), flame: model.getObjectByName('尾焰'),
      exhaust: model.getObjectByName('渐隐尾迹'), path: missile ? new T.QuadraticBezierCurve3() : null };
    shots.push(shot);
  }
  effects ??= makeOrdnanceEffects(layer);
  const { model } = shot;
  const station = weaponStations[missile ? missileSide : gunSide];
  if (missile) {
    station.missileMount.getWorldPosition(model.position);
    station.missileMount.visible = false;
    refill[missileSide] = SOLO_WEAPONS.rackRefill / 1000;
    missileSide = 1 - missileSide;
    missileDelay = SOLO_WEAPONS.missileCooldown / 1000;
  } else {
    station.gunMuzzle.getWorldPosition(model.position);
    gunSide = 1 - gunSide;
    gunDelay = SOLO_WEAPONS.gunInterval / 1000;
  }
  effects.muzzle(model.position, missile);
  model.quaternion.copy(rig.quaternion);
  if (missile) shot.exhaust.scale.x = .01;
  shot.speed = flightState.airspeed + (missile ? 42 : 80);
  shot.velocity.copy(forward).applyQuaternion(rig.quaternion).multiplyScalar(shot.speed);
  if (!missile) model.position.addScaledVector(shot.velocity, 1.1 / shot.speed);
  shot.target = missile ? lockedScenery() : null;
  if (shot.target) {
    targetPoint(shot.target, shot.path.v2);
    const distance = model.position.distanceTo(shot.path.v2);
    shot.duration = Math.max(.18, distance / shot.speed);
    shot.path.v0.copy(model.position);
    shot.path.v1.copy(model.position).addScaledVector(shot.velocity, Math.min(12, distance * .38) / shot.speed);
    shot.path.v1.y += Math.min(3, distance * .06);
  }
  shot.age = shot.trailTime = 0;
  model.visible = true;
  playSound(missile ? 'missile' : 'gun',model.position);
  if(missile){
    const life=shot.soundLife;
    playSound('missileFlight',model.position,{loop:true,volume:.32}).then(v=>{
      if(shot.model.visible && life===shot.soundLife)shot.voice=v;
      else v?.stop();
    });
  }
}

export function stepOrdnance(dt) {
  gunDelay = Math.max(0, gunDelay - dt);
  missileDelay = Math.max(0, missileDelay - dt);
  for (let i = 0; i < refill.length; i++) {
    if (refill[i] <= 0) continue;
    refill[i] -= dt;
    if (refill[i] <= 0) weaponStations[i].missileMount.visible = true;
  }
  if (keys.has('KeyJ') || keys.has('TouchGun') || padInput.gun) fireWeapon(false);
  for (const shot of shots) {
    const { model, missile } = shot;
    if (!model.visible) continue;
    shot.age += dt;
    if (shot.target && (!targetPoint(shot.target, targetPosition) ||
        targetPosition.distanceToSquared(shot.path.v2) > 25)) shot.target = null;
    if (shot.target) {
      shot.path.v2.copy(targetPosition);
      shot.path.getPoint(Math.min(1, shot.age / shot.duration), next);
      shot.velocity.subVectors(next, model.position).normalize();
      model.quaternion.setFromUnitVectors(forward, shot.velocity);
      shot.velocity.multiplyScalar(shot.speed);
    } else next.copy(model.position).addScaledVector(shot.velocity, dt);
    // Sweep through the picked surface by a small tolerance for edge-on triangles.
    if (shot.target && shot.age>=shot.duration)next.addScaledVector(shot.velocity,.015);
    const hit = projectileContact(model.position, next);
    if(shot.target && shot.age>=shot.duration)shot.target=null;
    if (hit) {
      if (missile) breakScenery(hit);
      effects.burst(hit.point, hit.water === true, missile);
      playSound(missile ? 'explosion' : 'hit',hit.point);
      retire(shot);
      continue;
    }
    model.position.copy(next);
    shot.voice?.move(next);
    if (missile) {
      shot.flame.scale.x = .95 + .29 * Math.sin(shot.age * 55);
      shot.exhaust.scale.x = Math.min(5.5, shot.age * shot.speed);
      shot.trailTime -= dt;
      if (shot.trailTime <= 0) {
        effects.trail(model.position);
        shot.trailTime += .035;
      }
    }
    if (shot.age >= (missile ? 4.4 : 1.55)) {
      if (missile) effects.burst(model.position, false, true);
      retire(shot);
    }
  }
  effects?.step(dt);
}

export function clearOrdnance() {
  for (const shot of shots) retire(shot);
  effects?.clear();
  clearTargetLock();
  for (const station of weaponStations) station.missileMount.visible = true;
  refill.fill(0);
  gunSide = missileSide = 0;
  gunDelay = missileDelay = 0;
}
