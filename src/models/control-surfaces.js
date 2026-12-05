import { lampMaterial, movingSurfaces } from './aircraft.js';
import { horizontalInput, verticalInput } from '../ui/joystick.js';
import { damp } from '../core/math.js';
import { flightState } from '../state/session.js';

function controlDetail(dt) {
  const a = horizontalInput(),
    pull = -verticalInput();
  for (const surface of movingSurfaces) {
    const { pivot, axis, side } = surface;
    surface.angle = damp(
      surface.angle,
      flightState.mode === 'manual' ? -(side ? a * side * 0.42 : pull * 0.42) : 0,
      8,
      dt,
    );
    pivot.quaternion.setFromAxisAngle(axis, surface.angle);
  }
  lampMaterial.emissiveIntensity = Math.sin(flightState.clock * 5.8) > 0.91 ? 2.8 : 0.48;
}

export { controlDetail };
