import assert from 'node:assert/strict';
import { angle } from '../src/core/math.js';
import { Autopilot } from '../src/simulation/autopilot.js';
import { CRUISE as cruise } from '../src/club/shared/flight.js';
import { mapWidth } from '../src/world/regions.js';

const calm = { x: 0, z: 0 };
const crosswind = { x: 0, z: 1 };
const water = () => 0;
const dt = 1 / 60;

function makeFlight(start, heading = 0, pitch = 0, bank = 0) {
  const autopilot = new Autopilot();
  const position = { ...start };
  const attitude = { heading, pitch, bank };
  autopilot.engage(position, heading);
  return {
    autopilot, position, attitude,
    run(seconds, { destination = null, wind = calm, elevation = water } = {}) {
      for (let i = 0; i < Math.round(seconds / dt); i++) {
        const before = { ...attitude };
        autopilot.step(attitude, position, cruise, wind, dt, destination, elevation);
        assert.ok(Math.abs(angle(attitude.heading - before.heading)) < .014, 'no heading jump');
        assert.ok(Math.abs(attitude.pitch - before.pitch) < .011, 'no pitch jump');
        assert.ok(Math.abs(angle(attitude.bank - before.bank)) < .016, 'no roll jump');
        const xz = Math.cos(attitude.pitch) * cruise;
        position.x += (Math.cos(attitude.heading) * xz + wind.x) * dt;
        position.z += (-Math.sin(attitude.heading) * xz + wind.z) * dt;
        position.y += Math.sin(attitude.pitch) * cruise * dt;
        assert.ok(position.y > elevation(position.x, position.z, 0) + 1, 'stays above the obstruction');
      }
    },
  };
}

const straight = makeFlight({ x: 0, y: 33, z: 0 }, 0, .2, -.28);
straight.run(20, { wind: crosswind });
assert.ok(straight.position.x > 220);
assert.ok(Math.abs(straight.position.z) < 2, 'holds the ground track in a crosswind');
assert.ok(Math.abs(straight.position.y - 33) < .2);
assert.ok(Math.abs(straight.attitude.bank) < .06, 'settles wings level');

const route = makeFlight({ x: -mapWidth / 2 + 40, y: 33, z: 0 }, Math.PI);
const farBank = { x: mapWidth / 2 - 14, z: 10 };
route.run(6, { destination: farBank });
assert.equal(route.autopilot.arrived, farBank, 'uses the short path across the map seam');
const headingAtArrival = route.attitude.heading;
route.run(16, { destination: farBank });
assert.equal(route.autopilot.arrived, farBank, 'does not orbit an arrived destination');
assert.ok(Math.abs(angle(route.attitude.heading - headingAtArrival)) < .06);

const changed = { x: route.position.x, z: route.position.z + 63 };
route.run(1, { destination: changed });
assert.equal(route.autopilot.arrived, null, 'reacts to a changed destination immediately');
route.run(10, { destination: changed });
assert.equal(route.autopilot.arrived, changed, 'steers to a new destination during flight');
route.run(2, { destination: null });
assert.equal(route.autopilot.arrived, null, 'clearing a route resumes straight flight');

const rising = makeFlight({ x: 0, y: 32, z: 0 });
const ridge = (x, z) => (x >= 65 && x <= 110 && Math.abs(z) < 34 ? 44 : 0);
rising.run(17, { elevation: ridge });
assert.ok(rising.position.x > 180);
assert.ok(Math.abs(rising.position.z) < 2, 'returns to the captured track after overflight');

const blocked = makeFlight({ x: 0, y: 33, z: 0 });
const tower = (x, z) => (x >= 42 && x <= 55 && Math.abs(z) < 4 ? 83 : 0);
blocked.run(9, { elevation: tower });
assert.ok(blocked.position.x > 65);
assert.ok(Math.abs(blocked.position.z) > 7, 'turns aside when climb alone cannot clear an obstacle');

blocked.autopilot.engage(blocked.position, blocked.attitude.heading);
assert.equal(blocked.autopilot.arrived, null, 'mode re-entry clears the previous guidance');
console.log('Autopilot checks passed (track, crosswind, navigation, wrap, altitude, and avoidance).');
