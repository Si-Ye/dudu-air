// A display frame may contain several collision-checked simulation steps.
const step = 1 / 60;
let previous = null, accumulator = 0, revision = 0;

function resetTime() {
  revision++;
  previous = null;
  accumulator = 0;
}

function advanceTime(now, active, simulate) {
  const elapsed = previous === null ? 0 : (now - previous) / 1000;
  previous = now;
  // Long gaps are interruptions, not a request to fast-forward the flight.
  if (!active || !Number.isFinite(elapsed) || elapsed < 0 || elapsed > 0.25) {
    revision++;
    accumulator = 0;
    return 0;
  }
  accumulator += elapsed;
  let advanced = 0;
  while (accumulator + 1e-9 >= step) {
    simulate(step);
    accumulator -= step;
    advanced += step;
  }
  return advanced;
}

const timeFraction = () => Math.max(0, Math.min(1, accumulator / step));
const timeRevision = () => revision;
export { advanceTime, resetTime, timeFraction, timeRevision };
