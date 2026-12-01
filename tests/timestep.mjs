import assert from 'node:assert/strict';
import { advanceTime, resetTime } from '../src/simulation/timestep.js';
for (const fps of [10, 30, 60]) {
  resetTime();
  let clock = 0, steps = 0;
  const tick = dt => { clock += dt; steps++; };
  advanceTime(0, true, tick);
  for (let i = 1; i <= fps * 30; i++) advanceTime(i * 1000 / fps, true, tick);
  assert.ok(Math.abs(clock - 30) < 1e-9);
  assert.equal(steps, 1800);
  advanceTime(31000, true, tick);
  assert.equal(steps, 1800, 'long interruption is discarded');
  advanceTime(31100, false, tick);
  advanceTime(35000, false, tick);
  resetTime();
  advanceTime(50000, true, tick);
  assert.equal(steps, 1800, 'resume does not catch up');
}
console.log('PASS fixed steps at 10/30/60 FPS, pause and interrupted timestamps');
