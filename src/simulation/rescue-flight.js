import { Euler, Quaternion } from 'three';
import { V, angle, clamp, damp, smooth } from '../core/math.js';

function setRescueMove(out, x, y, orbit, speed) {
  const az = .54 + orbit;
  const gain = speed / Math.max(1, Math.hypot(x, y));
  return out.set(
    (x * Math.cos(az) - y * Math.sin(az)) * gain,
    0,
    (-x * Math.sin(az) - y * Math.cos(az)) * gain,
  );
}

const steer = V(), front = V(), tilt = new Euler(0, 0, 0, 'YXZ'), target = new Quaternion();

class ParachuteFlight {
  start(velocity, rotation, offLedge = false) {
    front.set(0, 0, 1).applyQuaternion(rotation);
    this.yaw = Math.hypot(velocity.x, velocity.z) > .3 ?
      Math.atan2(velocity.x, velocity.z) : Math.atan2(front.x, front.z);
    this.offLedge = offLedge;
  }

  accelerate(velocity, wind, x, y, orbit, deploy, dt) {
    const force = Math.min(1, Math.hypot(x, y));
    const canopy = smooth(deploy);
    setRescueMove(steer, x, y, orbit, this.offLedge ? 1.6 : 7);
    const glide = 2.7 * canopy * (1 - force);
    steer.x += Math.sin(this.yaw) * glide + wind.x * (.22 + .78 * canopy);
    steer.z += Math.cos(this.yaw) * glide + wind.z * (.22 + .78 * canopy);
    const response = .7 + 1.5 * force + 2.3 * canopy;
    velocity.x = damp(velocity.x, steer.x, response, dt);
    velocity.z = damp(velocity.z, steer.z, response, dt);
    velocity.y = damp(velocity.y, -22 + 19.35 * canopy, .56 + 5.8 * canopy, dt);
  }

  faceVelocity(rotation, velocity, deploy, time, dt) {
    const speed = Math.hypot(velocity.x, velocity.z);
    const turn = speed > .12 ? angle(Math.atan2(velocity.x, velocity.z) - this.yaw) : 0;
    this.yaw += turn * (1 - Math.exp(-5.1 * dt));
    const canopy = smooth(deploy);
    const pitch = (.39 - .29 * canopy) * smooth(speed / 4.5) + .03 * Math.sin(time * 2.4);
    const bank = -clamp(turn * (.34 + .3 * canopy), -.46, .46) + .034 * Math.sin(time * 2);
    rotation.slerp(target.setFromEuler(tilt.set(pitch, this.yaw, bank)), 1 - Math.exp(-7.8 * dt));
  }
}

export { ParachuteFlight, setRescueMove };
