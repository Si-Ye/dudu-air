import { Vector3 } from 'three';
import { clamp } from './shared/math.js';
import { MELEE_START } from './shared/air-melee.js';
import { terrainHeight } from './shared/world.js';

const pitchLimit = Math.PI / 2 - .015;
const surfaceHeight = (x, z) => terrainHeight(x, z) + 2.5;

export class MeleeObserver {
  position = new Vector3();
  sight = new Vector3();
  aim = new Vector3();

  reset(focus = MELEE_START) {
    this.position.set(focus.x - 35, focus.y + 72, focus.z + 46);
    this.pointAt(this.aim.set(focus.x, focus.y, focus.z).sub(this.position));
  }

  pointAt(direction) {
    this.heading = Math.atan2(-direction.z, direction.x);
    this.pitch = clamp(Math.atan2(direction.y, Math.hypot(direction.x, direction.z)), -pitchLimit, pitchLimit);
  }

  takeCamera(camera) {
    this.position.copy(camera.position);
    this.pointAt(camera.getWorldDirection(this.sight));
  }

  look(dx, dy) {
    this.heading -= dx * .003;
    this.pitch = clamp(this.pitch - dy * .003, -pitchLimit, pitchLimit);
  }

  direction() {
    const horizontal = Math.cos(this.pitch);
    return this.sight.set(Math.cos(this.heading) * horizontal, Math.sin(this.pitch), -Math.sin(this.heading) * horizontal);
  }

  move(right, forward, up, fast, dt) {
    if (!right && !forward && !up) return;
    const { position } = this;
    const step = (fast ? 184 : 55) * dt / Math.max(1, Math.hypot(right, forward));
    const x = Math.cos(this.heading), z = Math.sin(this.heading);
    const nextX = position.x + (forward * x + right * z) * step;
    const nextZ = position.z + (-forward * z + right * x) * step;
    position.y = clamp(position.y + up * 45 * dt, surfaceHeight(position.x, position.z), 620);
    if (position.y >= surfaceHeight(nextX, nextZ)) {
      position.x = nextX;
      position.z = nextZ;
    } else if (position.y >= surfaceHeight(nextX, position.z)) {
      position.x = nextX;
    } else if (position.y >= surfaceHeight(position.x, nextZ)) {
      position.z = nextZ;
    }
  }

  draw(camera) {
    camera.position.copy(this.position);
    camera.up.set(0, 1, 0);
    if (camera.fov !== 69) {
      camera.fov = 69;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(this.aim.copy(this.position).add(this.direction()));
  }
}
