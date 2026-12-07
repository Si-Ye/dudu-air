export const METRES_PER_UNIT = 8;
export const KMH_PER_UNIT = METRES_PER_UNIT * 3.6;

export const FLIGHT = Object.freeze({
  cruise: 400 / KMH_PER_UNIT,
  boost: 720 / KMH_PER_UNIT,
  diveLimit: 850 / KMH_PER_UNIT,
  minimum: 120 / KMH_PER_UNIT,
  normalAcceleration: 4 / METRES_PER_UNIT,
  boostAcceleration: 12 / METRES_PER_UNIT,
  deceleration: 6 / METRES_PER_UNIT,
  airbrake: 8 / METRES_PER_UNIT,
  airbrakeSpeed: 285 / KMH_PER_UNIT,
  rollRate: 100 * Math.PI / 180,
  pitchRate: 42 * Math.PI / 180,
});

export const GROUND = Object.freeze({
  taxiSpeed: 25 / KMH_PER_UNIT,
  taxiAcceleration: 2 / METRES_PER_UNIT,
  rotationSpeed: 285 / KMH_PER_UNIT,
  runwaySpeed: 330 / KMH_PER_UNIT,
  // Drag takes up more of the thrust near rotation. The full roll is about 8.5 seconds.
  runwayAcceleration: 14.1 / METRES_PER_UNIT,
  rollingDrag: .8 / METRES_PER_UNIT,
  brake: 5.2 / METRES_PER_UNIT,
  approachSpeed: 340 / KMH_PER_UNIT,
  touchdownMin: 250 / KMH_PER_UNIT,
  touchdownMax: 295 / KMH_PER_UNIT,
  touchdownSink: 5 / METRES_PER_UNIT,
  gearExtensionHeight: 120 / METRES_PER_UNIT,
  gearRetractionHeight: 40 / METRES_PER_UNIT,
  gearTravel: .95,
});

export const AIRCRAFT_DAMAGE = Object.freeze({ hp: 100, bulletDamage: 16, missileDamage: 66 });
