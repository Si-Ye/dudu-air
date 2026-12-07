import { lighthouseTimeLimit } from './challenge.js';

export const traceInterval = 0.1;
const storageKey = (course, practice) =>
  `dudu-air-race:lighthouse:${course.rulesVersion}:${course.level}:${practice ? 'practice' : 'timed'}`;

function valid(record, course, practice) {
  if (!Number.isFinite(record?.time) || record.time <= 0 || record.time > lighthouseTimeLimit) return false;
  const { splits, trace } = record;
  if (!Array.isArray(splits) || splits.length !== course.gates.length || splits.at(-1) !== record.time ||
      !splits.every((split, i) => Number.isFinite(split) && split > (splits[i - 1] ?? 0))) return false;
  if (practice) return true;
  return Array.isArray(trace) && trace.length >= 2 && trace.length <= lighthouseTimeLimit / traceInterval + 2 &&
    trace[0]?.[0] === 0 && trace.at(-1)?.[0] === record.time && trace.every((sample, i) =>
      Array.isArray(sample) && sample.length === 8 && sample.every(Number.isFinite) &&
      (!i || sample[0] > trace[i - 1][0]) &&
      Math.abs(Math.hypot(sample[4], sample[5], sample[6], sample[7]) - 1) < 0.01);
}

export function readRaceBest(course, practice = false) {
  try {
    const record = JSON.parse(localStorage.getItem(storageKey(course, practice)));
    return valid(record, course, practice) ? record : null;
  } catch {
    return null;
  }
}

export function saveRaceBest(course, record, practice) {
  if (!valid(record, course, practice)) return 'invalid';
  const previous = readRaceBest(course, practice);
  if (previous && previous.time <= record.time) return 'kept';
  try {
    localStorage.setItem(storageKey(course, practice), JSON.stringify(record));
    return 'saved';
  } catch {
    return 'unavailable';
  }
}
