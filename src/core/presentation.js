// Render between the previous and current fixed simulation poses. Restore the
// authoritative state before returning to input, collision and the next step.
class Presentation {
  constructor(...objects) {
    this.poses = objects.map(object => ({ object,
      previousPosition: object.position.clone(), previousQuaternion: object.quaternion.clone(),
      currentPosition: object.position.clone(), currentQuaternion: object.quaternion.clone(),
      currentRotation: object.rotation.clone() }));
    this.revision = -1;
    this.mode = null;
  }
  attach(adapter) {
    this.adapter = adapter;
  }
  beforeStep() {
    for (const p of this.poses) {
      p.previousPosition.copy(p.object.position);
      p.previousQuaternion.copy(p.object.quaternion);
    }
    this.adapter?.beforeStep();
  }
  begin(alpha, revision, mode) {
    const discontinuity = revision !== this.revision || mode !== this.mode;
    for (const p of this.poses) {
      p.currentPosition.copy(p.object.position);
      p.currentQuaternion.copy(p.object.quaternion);
      p.currentRotation.copy(p.object.rotation);
      if (discontinuity) {
        p.previousPosition.copy(p.currentPosition);
        p.previousQuaternion.copy(p.currentQuaternion);
      }
      p.object.position.lerpVectors(p.previousPosition, p.currentPosition, alpha);
      p.object.quaternion.slerpQuaternions(p.previousQuaternion, p.currentQuaternion, alpha);
    }
    this.adapter?.begin(alpha, discontinuity, mode);
    this.revision = revision;
    this.mode = mode;
  }
  end() {
    this.adapter?.end();
    for (const p of this.poses) {
      p.object.position.copy(p.currentPosition);
      // Walking uses a continuous yaw Euler angle. Copying a quaternion back
      // canonicalizes yaw beyond 90° and would flip the planted-foot math.
      p.object.rotation.copy(p.currentRotation);
      // Child world matrices must also describe physics outside the render pass.
      p.object.updateWorldMatrix(true, true);
    }
  }
}
export { Presentation };
