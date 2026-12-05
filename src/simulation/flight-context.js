import { V } from '../core/math.js';
import * as T from 'three';
import { flightState } from '../state/session.js';
import { CRUISE as cruise } from '../club/shared/flight.js';

const names = ['桶滚', '垂直筋斗', '刀锋通场', '半筋斗翻转', '四点横滚', '水平八字'];

const durations = [7.4, 8.8, 6.6, 8.4, 7.6, 14],
  worldUp = V(0, 1, 0),
  forward = V(1, 0, 0);

const ports = [V(-2.18, 0.01, 3.82), V(-4.2, 0.08, 0), V(-2.18, 0.01, -3.82)],
  keys = new Set();

const origin = V(0, 33, 0),
  velocity = V(cruise, 0, 0),
  freeVel = V(),
  exitQ = new T.Quaternion(),
  forwardVec = V(),
  targetQ = new T.Quaternion(),
  targetEuler = new T.Euler(0, 0, 0, 'YZX');

const modes = ['manual', 'autopilot', 'auto'];
const flightModeNames = { manual: '自由飞行', autopilot: '自动驾驶', auto: '自动航展' };
const selectedFlightMode = () => modes.includes(flightState.mode) ? flightState.mode : 'manual';
const nextFlightMode = () => modes[(modes.indexOf(selectedFlightMode()) + 1) % modes.length];
const airborne = () => modes.includes(flightState.mode) || flightState.mode === 'stunt';

export {
  airborne,
  durations,
  exitQ,
  flightModeNames,
  forward,
  forwardVec,
  freeVel,
  keys,
  names,
  nextFlightMode,
  origin,
  ports,
  selectedFlightMode,
  targetEuler,
  targetQ,
  velocity,
  worldUp,
};

export const freeJetVelocity = V();
export const localRight = V(0, 0, 1);
