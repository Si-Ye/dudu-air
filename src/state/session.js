import { CRUISE as cruise } from '../club/shared/flight.js';

const flightState = {
  mode: 'auto',
  playing: true,
  act: 0,
  tAct: 0,
  heading: 0,
  pitch: 0,
  bank: 0.24,
  startPitch: 0.045,
  startBank: 0.24,
  startHeading: 0,
  mult: 1,
  clock: 0,
  actualSpeed: cruise,
  smokeTime: 0,
  rollRate: 0,
  pitchRate: 0,
  airspeed: cruise,
  lastRoll: 0,
  grounded: false,
  gear: 0,
  gearDown: false,
  then: performance.now(),
};

const rescueState = {
  jumpTime: 0,
  deploy: 0,
  landWater: false,
  departureSpeed: cruise,
  freeJetAge: 0,
};

const viewState = {
  camMode: 0,
  orbit: 0,
  elevation: 0,
  zoom: 1,
  drag: null,
  first: true,
  width: 0,
  height: 0,
  oldView: 3,
  inspectAz: 0,
  inspectEl: 0.12,
  inspectDistance: 5.6,
};

const navigationState = { destination: null, arrived: null };

export { flightState, navigationState, rescueState, viewState };
