import * as T from 'three';
import { mapWidth, mapDepth, worldDelta } from '../world/regions.js';

const outline = [
  [3.1, 0, 0], [.65, 0, 1], [-.65, 0, 4.2], [-1.3, 0, 4.2], [-1.2, 0, .85],
  [-2.7, 0, 1.85], [-3.1, 0, 1.85], [-2.85, 0, 0], [-3.1, 0, -1.85],
  [-2.7, 0, -1.85], [-1.2, 0, -.85], [-1.3, 0, -4.2], [-.65, 0, -4.2], [.65, 0, -1],
];

export class RaceGhost {
  constructor(scene) {
    const points = outline.map(p => new T.Vector3(...p));
    const shell = new T.LineLoop(new T.BufferGeometry().setFromPoints(points),
      new T.LineBasicMaterial({ color: 0x7cf9ff, transparent: true, opacity: .94, depthWrite: false }));
    const plane = new T.ShapeGeometry(new T.Shape(points.map(({ x, z }) => new T.Vector2(x, -z))));
    plane.rotateX(-Math.PI / 2);
    const fill = new T.Mesh(plane, new T.MeshBasicMaterial({
      color: 0x7cf9ff, transparent: true, opacity: .26, depthWrite: false, side: T.DoubleSide,
    }));
    const spine = new T.Line(new T.BufferGeometry().setFromPoints([
      new T.Vector3(3.1, 0, 0), new T.Vector3(.5, .6, 0), new T.Vector3(-2.85, 0, 0),
      new T.Vector3(-2.85, 1.28, 0), new T.Vector3(-1.65, 0, 0),
    ]), shell.material);
    this.rig = new T.Group();
    this.rig.name = '个人最佳残影';
    this.rig.add(fill, shell, spine);
    this.next = new T.Quaternion();
    this.setTrace(null);
    scene.add(this.rig);
  }

  setTrace(trace) {
    this.trace = trace;
    this.index = 0;
    this.rig.visible = false;
  }

  draw(elapsed, anchor, active) {
    const { trace, rig } = this;
    rig.visible = Boolean(active && trace && elapsed <= trace.at(-1)[0]);
    if (!rig.visible) return;
    while (this.index < trace.length - 2 && elapsed > trace[this.index + 1][0]) this.index++;
    const [time, x, y, z] = trace[this.index];
    const [nextTime, nx, ny, nz] = trace[this.index + 1];
    const t = (elapsed - time) / (nextTime - time);
    const px = x + t * worldDelta(nx - x, mapWidth), pz = z + t * worldDelta(nz - z, mapDepth);
    rig.position.set(anchor.x + worldDelta(px - anchor.x, mapWidth), y + t * (ny - y),
      anchor.z + worldDelta(pz - anchor.z, mapDepth));
    rig.quaternion.fromArray(trace[this.index], 4).normalize().slerp(this.next.fromArray(trace[this.index + 1], 4).normalize(), t);
  }
}
