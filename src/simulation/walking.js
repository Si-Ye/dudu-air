import { Matrix4, Quaternion } from 'three';
import { TAU, V, angle, clamp, damp, smooth, wrap } from '../core/math.js';
import { ankleHeight, ball, heel, hipDepth, hipHeight, hipWidth, softLimit } from '../models/standing-legs.js';

const stanceEnd = 0.63,
  swingSpan = 1 - stanceEnd,
  standingHeight = 0.977,
  right = V(1, 0, 0),
  pivot = V(),
  pitchRotation = new Quaternion();

function footPose() {
  return { center: V(), surface: new Quaternion(), pitch: 0, toe: 0 };
}

function copyFoot(out, from) {
  out.center.copy(from.center);
  out.surface.copy(from.surface);
  out.pitch = from.pitch;
  out.toe = from.toe;
}

function blendFoot(out, from, to, t) {
  out.center.lerpVectors(from.center, to.center, t);
  out.surface.slerpQuaternions(from.surface, to.surface, t);
  out.pitch = from.pitch + (to.pitch - from.pitch) * t;
  out.toe = from.toe + (to.toe - from.toe) * t;
}

function ankleFromFoot(foot, position, quaternion) {
  const lever = foot.pitch < 0 ? heel : ball;
  pivot.set(0, 0, lever).applyQuaternion(foot.surface).add(foot.center);
  quaternion.copy(foot.surface).multiply(pitchRotation.setFromAxisAngle(right, foot.pitch));
  return position.set(0, ankleHeight, -lever).applyQuaternion(quaternion).add(pivot);
}

function makeFoot(side) {
  return { side, pose: footPose(), plant: footPose(), from: footPose(), goal: footPose(),
    plan: V(), yaw: 0, nextYaw: 0, progress: -1, recovering: false, stepped: false };
}

class WalkingGait {
  constructor(heightAt) {
    this.heightAt = heightAt;
    this.feet = [makeFoot(-1), makeFoot(1)];
    this.position = V();
    this.forward = V();
    this.across = V();
    this.up = V();
    this.ankle = V();
    this.sole = new Quaternion();
    this.basis = new Matrix4();
    this.ready = false;
    this.phase = this.effort = this.grade = this.turning = this.arm = this.lean = this.roll = this.twist = 0;
  }

  placeFoot(foot, x, z, yaw, leadX, leadZ, surface) {
    const heading = yaw + 0.07 * foot.side;
    const sx = Math.sin(heading), cz = Math.cos(heading);
    const height = this.heightAt;
    let dx = foot.side * hipWidth * Math.cos(yaw) + leadX;
    let dz = -foot.side * hipWidth * Math.sin(yaw) + leadZ;
    const base = height(x, z);
    let y = height(x + dx, z + dz);
    for (let i = 0; i < 4 && (Math.abs(y - base) > 0.25 || (y <= 0.001 && base > 0.001)); i++) {
      dx *= 0.72;
      dz *= 0.72;
      y = height(x + dx, z + dz);
    }
    x += dx;
    z += dz;
    const tap = 0.16;
    const riseAlong = clamp((height(x + sx * tap, z + cz * tap) - height(x - sx * tap, z - cz * tap)) / (2 * tap), -1.15, 1.15);
    const riseAcross = clamp((height(x + cz * tap, z - sx * tap) - height(x - cz * tap, z + sx * tap)) / (2 * tap), -1.15, 1.15);
    this.up.set(-sx * riseAlong - cz * riseAcross, 1, -cz * riseAlong + sx * riseAcross).normalize();
    this.forward.set(sx, 0, cz);
    this.forward.addScaledVector(this.up, -this.forward.dot(this.up)).normalize();
    this.across.crossVectors(this.up, this.forward);
    surface.surface.setFromRotationMatrix(this.basis.makeBasis(this.across, this.up, this.forward));
    // A short correction makes the whole tread clear curved ledges as well
    // as locally planar slopes. The contact frame then stays fixed in world space.
    const f = this.forward;
    const lift = Math.max(0, height(x + f.x * heel, z + f.z * heel) - y - f.y * heel,
      height(x + f.x * ball, z + f.z * ball) - y - f.y * ball);
    surface.center.set(x, y + clamp(lift, 0, 0.16) + 0.002, z);
    surface.pitch = surface.toe = 0;
  }

  reset(root, yaw, floor) {
    this.position.copy(root);
    this.phase = this.effort = this.grade = this.turning = this.arm = this.lean = this.roll = this.twist = 0;
    this.floor = floor;
    this.yaw = yaw;
    this.walking = false;
    this.ready = true;
    for (const foot of this.feet) {
      foot.progress = -1;
      foot.recovering = foot.stepped = false;
      foot.yaw = yaw;
      this.placeFoot(foot, root.x, root.z, yaw, 0, 0, foot.plant);
      copyFoot(foot.pose, foot.plant);
    }
  }

  launch(foot, recovering, root, yaw, dx, dz, stride) {
    copyFoot(foot.from, foot.pose);
    foot.progress = 0;
    foot.recovering = recovering;
    this.target(foot, root, yaw, dx, dz, stride, true);
  }

  target(foot, root, yaw, dx, dz, stride, first = false) {
    const prediction = foot.recovering ? 0 : (1 - foot.progress) * swingSpan * stride;
    const lead = foot.recovering ? 0 : ((this.grade < -0.15 ? 0.25 : 0.285) - 0.05 * this.turning) * stride;
    const turn = Math.hypot(dx, dz) > 0.01 ? angle(Math.atan2(dx, dz) - yaw) : 0;
    const face = yaw + clamp(turn, -0.85, 0.85) * 0.65;
    const x = root.x + dx * (prediction + lead), z = root.z + dz * (prediction + lead);
    if (first || Math.hypot(x - foot.plan.x, z - foot.plan.z) > 0.026 || Math.abs(angle(face - foot.nextYaw)) > 0.055) {
      foot.plan.set(x, 0, z);
      foot.nextYaw = face;
      this.placeFoot(foot, root.x + dx * prediction, root.z + dz * prediction,
        face, dx * lead, dz * lead, foot.goal);
    }
    if (!foot.recovering) foot.goal.pitch = -0.23 * (0.39 + this.effort * 0.61);
  }

  swing(foot, dt, advance, root, yaw, dx, dz, stride) {
    if (!foot.recovering && foot.progress < 0.67 + 0.16 * this.turning) this.target(foot, root, yaw, dx, dz, stride);
    foot.progress = Math.min(1, foot.progress + (foot.recovering ? dt / 0.22 : advance / swingSpan));
    const u = foot.progress;
    const arc = Math.sin(Math.PI * u) ** 1.55;
    const pose = foot.pose;
    blendFoot(pose, foot.from, foot.goal, smooth(u));
    const rise = Math.max(0, this.heightAt(pose.center.x, pose.center.z) - pose.center.y);
    pose.center.y += arc * (foot.recovering ? 0.12 : 0.17 + 0.10 * this.effort + rise);
    pose.pitch -= (foot.recovering ? 0.05 : 0.12) * arc;
    if (u < 1) return;
    copyFoot(foot.plant, foot.goal);
    foot.yaw = foot.nextYaw;
    foot.progress = -1;
  }

  update(dt, root, yaw, floor, hasInput) {
    let x = root.x - this.position.x, z = root.z - this.position.z;
    let travel = Math.hypot(x, z);
    if (!this.ready || travel > 0.62) {
      if (this.ready || root.y > floor + 1.2) root.y = floor + standingHeight;
      else root.y = Math.max(root.y, floor + 0.76);
      this.reset(root, yaw, floor);
      travel = x = z = 0;
    }
    this.position.copy(root);
    const grade = travel > 0.003 ? clamp((floor - this.floor) / travel, -2, 2) : this.grade;
    const turnRate = dt ? Math.abs(angle(yaw - this.yaw)) / dt : 0;
    this.grade = damp(this.grade, grade, 13, dt);
    this.turning = damp(this.turning, smooth((turnRate - 0.65) / 2.6), 20, dt);
    this.floor = floor;
    this.yaw = yaw;
    const speed = dt ? travel / dt : 0;
    const dx = travel ? x / travel : 0, dz = travel ? z / travel : 0;
    const walking = speed > 0.055 && (hasInput || speed > 0.48);
    this.effort = damp(this.effort, walking ? Math.min(1, speed / 2.6) : 0, 10, dt);
    const strength = 0.39 + this.effort * 0.61;
    const stride = (0.81 + 0.96 * smooth(speed / 3))
      * (1 - 0.34 * smooth((Math.abs(this.grade) - 0.1) / 0.45)) * (1 - 0.25 * this.turning);
    const co = Math.cos(yaw), si = Math.sin(yaw);
    if (walking && !this.walking) {
      const [left, right] = this.feet;
      const rightLeads = (right.pose.center.x - left.pose.center.x) * dx + (right.pose.center.z - left.pose.center.z) * dz;
      this.phase = rightLeads >= -0.001 ? 0.07 : 0.57;
      left.stepped = right.stepped = false;
    }
    const advance = walking ? travel / stride : 0;
    const previous = this.phase;
    this.phase = wrap(previous + advance, 1);
    this.walking = walking;

    let free = !this.feet.some(foot => foot.progress >= 0);
    let leastAligned, leastScore = -1;
    for (const foot of this.feet) {
      foot.error = Math.hypot(foot.plant.center.x - root.x - foot.side * hipWidth * co,
        foot.plant.center.z - root.z + foot.side * hipWidth * si);
      foot.turn = Math.abs(angle(foot.yaw - yaw));
      const score = foot.error + 0.25 * foot.turn;
      if (score > leastScore) {
        leastScore = score;
        leastAligned = foot;
      }
    }
    for (const foot of this.feet) {
      const offset = foot.side < 0 ? 0.5 : 0;
      const before = wrap(previous + offset, 1), phase = wrap(this.phase + offset, 1);
      if (phase < before) foot.stepped = false;
      if (foot.progress >= 0) {
        if (!walking && !foot.recovering) this.launch(foot, true, root, yaw, dx, dz, stride);
        this.swing(foot, dt, advance, root, yaw, dx, dz, stride);
        continue;
      }
      const cross = before < stanceEnd && before + advance >= stanceEnd;
      const release = (before >= 0.55 && foot.error > 0.58) || (before >= 0.48 && foot.turn > 0.83);
      const pivotStep = foot === leastAligned && this.turning > 0.39 && (foot.error > 0.43 || foot.turn > 0.54);
      const settle = !walking && foot === leastAligned && (foot.error > 0.13 || foot.turn > 0.27);
      if (free && ((walking && (pivotStep || !foot.stepped && (cross || release || phase >= stanceEnd))) || settle)) {
        foot.stepped = walking;
        this.launch(foot, settle, root, yaw, dx, dz, stride);
        this.swing(foot, dt, advance, root, yaw, dx, dz, stride);
        free = false;
        continue;
      }
      const contact = 1 - smooth(phase / 0.105);
      const push = smooth((phase - 0.37) / (stanceEnd - 0.37));
      const pitch = (-0.23 * contact + 0.42 * push) * strength;
      foot.pose.pitch = damp(foot.pose.pitch, walking ? pitch : 0, 29, dt);
      foot.pose.toe = damp(foot.pose.toe, walking ? -0.17 * push * strength : 0, 25, dt);
    }

    this.arm = -Math.cos(TAU * this.phase);
    this.lean = 0.057 * this.effort;
    this.roll = Math.sin(TAU * this.phase) * 0.024 * this.effort;
    this.twist = -0.095 * this.arm * this.effort;
    this.raiseBody(dt, root, floor, co, si);
  }

  raiseBody(dt, root, floor, co, si) {
    let average = 0, supporting = 0, ceiling = Infinity;
    for (const foot of this.feet) {
      const planted = foot.progress < 0;
      if (planted) {
        average += foot.plant.center.y;
        supporting++;
      } else if (foot.progress < 0.58) continue;
      const ankle = ankleFromFoot(planted ? foot.pose : foot.goal, this.ankle, this.sole);
      const x = ankle.x - (root.x + foot.side * hipWidth * co + hipDepth * si);
      const z = ankle.z - (root.z - foot.side * hipWidth * si + hipDepth * co);
      const limit = ankle.y - hipHeight + Math.sqrt(Math.max(0, (softLimit - 0.016) ** 2 - x * x - z * z));
      const weight = planted ? 1 : smooth((foot.progress - 0.58) / 0.4);
      // Lower the hips gradually before reaching the next downhill tread.
      ceiling = Math.min(ceiling, limit + (1 - weight) * 0.38);
    }
    const support = supporting ? clamp(average / supporting - floor, -0.19, 0.18) : 0;
    const bob = -Math.cos(TAU * (2 * this.phase - 0.06)) * this.effort * 0.029;
    const expected = floor + standingHeight + support * 0.37 + bob;
    const ledgeLimit = Math.max(floor + 0.79 - Math.min(0.11, Math.abs(this.grade) * 0.15), ceiling);
    const proposed = Math.min(damp(root.y, Math.min(expected, ledgeLimit), 18, dt), ledgeLimit + 0.02);
    root.y += clamp(proposed - root.y, -3.5 * dt, 3.5 * dt);
  }
}

export { WalkingGait, ankleFromFoot, blendFoot, copyFoot, footPose };
