const storageKey = 'dudu-air-graphics';
const schemaVersion = 2;

// The navigation chart represents each world unit as eight metres.
const oldDistances = { near:420, medium:880, far:1700 };
export const distanceSteps = 200;
const minDistance = 32, maxDistance = 16000;
export function distanceAtStep(step) {
  return Math.round(minDistance * (maxDistance / minDistance) ** (step / distanceSteps));
}
export function stepAtDistance(distance) {
  return Math.round(distanceSteps * Math.log(distance / minDistance) / Math.log(maxDistance / minDistance));
}
export function distanceLabel(distance) {
  const metres = distance * 8;
  return metres < 1000 ? metres + ' 米' : Number((metres / 1000).toFixed(2)) + ' 公里';
}

export const graphicsOptions = {
  target: [['auto', '自动'], ['30', '30 帧/秒'], ['60', '60 帧/秒'], ['120', '120 帧/秒']],
  renderScale: [['auto', '随画质'], ['50', '50%'], ['75', '75%'], ['100', '100%'], ['125', '125%']],
  shadows: [['auto', '随光影'], ['off', '关闭'], ['512', '低 · 512'], ['1024', '中 · 1024'], ['2048', '高 · 2048']],
  shadowDistance: [['auto', '随光影'], ['near', '近'], ['medium', '中'], ['far', '远']],
  reflections: [['auto', '随光影'], ['off', '关闭'], ['on', '开启']],
  water: [['auto', '随画质与光影'], ['simple', '简洁水面'], ['waves', '动态波纹'], ['detailed', '精细水面']],
  clouds: [['auto', '随画质'], ['off', '关闭绘制'], ['light', '简洁云层'], ['full', '精细云层']],
};

const defaults = Object.fromEntries(Object.keys(graphicsOptions).map(key => [key, 'auto']));
export const graphicsDefaults = Object.freeze({ ...defaults, distance:'auto', calibratedLevel: null, calibratedTarget: null });

function normalizeGraphics(record) {
  const result = { ...graphicsDefaults };
  const storedDistance = record?.distance;
  const distance = typeof storedDistance === 'string' ? oldDistances[storedDistance] : storedDistance;
  if (Number.isFinite(distance)) result.distance = Math.max(minDistance, Math.min(maxDistance, Math.round(distance)));
  for (const [key, options] of Object.entries(graphicsOptions)) {
    if (options.some(([value]) => value === record?.[key])) result[key] = record[key];
  }
  if (Number.isInteger(record?.calibratedLevel) && record.calibratedLevel >= 0 && record.calibratedLevel <= 2) {
    result.calibratedLevel = record.calibratedLevel;
  }
  if ([30, 60, 120].includes(record?.calibratedTarget)) result.calibratedTarget = record.calibratedTarget;
  return result;
}

function parse(record) {
  try { return JSON.parse(record); } catch { return null; }
}

export function createGraphicsStore(storage, canWrite = () => true) {
  let state = 'saved';
  let current = { ...graphicsDefaults };
  try {
    const data = parse(storage.getItem(storageKey));
    if (data?.schemaVersion > schemaVersion) state = 'future';
    else current = normalizeGraphics(data);
  } catch {
    state = 'unavailable';
  }
  return {
    get: () => current,
    status: () => state,
    writable() {
      try {
        if (parse(storage.getItem(storageKey))?.schemaVersion > schemaVersion) state = 'future';
        return state !== 'future' && canWrite();
      } catch { return false; }
    },
    save(changes) {
      const previous = current;
      current = Object.freeze(normalizeGraphics({ ...current, ...changes }));
      if (state === 'future' || !canWrite()) return false;
      try {
        const latest = parse(storage.getItem(storageKey));
        if (latest?.schemaVersion > schemaVersion) {
          state = 'future';
          return false;
        }
        const base = state === 'unavailable' ? previous : latest;
        current = Object.freeze(normalizeGraphics({ ...base, ...changes }));
        storage.setItem(storageKey, JSON.stringify({ schemaVersion, ...current }));
        state = 'saved';
        return true;
      } catch {
        state = 'unavailable';
        return false;
      }
    },
  };
}

const lightingLevels = ['basic', 'cinema', 'ultra'];
const ranges = { near: 28, medium: 48, far: 78 };
export const automaticDistance = level => level === 0 ? oldDistances.medium : oldDistances.far;

export function resolveGraphics(settings, level, lighting) {
  const light = lighting === 'auto' ? lightingLevels[level] : lighting;
  const classic = light === 'classic';
  const cinematic = light === 'cinema' || light === 'ultra';
  const ultra = light === 'ultra';
  return {
    classic,
    cinematic,
    ultra,
    shadowSize: settings.shadows === 'auto' ? (ultra ? 2048 : cinematic ? 1024 : 0)
      : settings.shadows === 'off' ? 0 : Number(settings.shadows),
    shadowDistance: settings.shadowDistance === 'auto' ? (ultra ? ranges.far : ranges.medium) : ranges[settings.shadowDistance],
    waterReflection: classic ? settings.reflections === 'on' : settings.reflections !== 'off',
    reflections: settings.reflections === 'auto' ? cinematic : settings.reflections === 'on',
    water: settings.water === 'auto' ? (ultra ? 3 : cinematic ? 2 : level > 0 ? 1 : 0)
      : settings.water === 'detailed' ? 3 : settings.water === 'waves' ? 1 : 0,
    clouds: settings.clouds === 'auto' ? (level === 0 ? 'light' : 'full') : settings.clouds,
    distance: settings.distance === 'auto' ? automaticDistance(level) : settings.distance,
    automaticDistance: settings.distance === 'auto',
  };
}

export function graphicsTarget(settings) {
  return settings.target === 'auto' ? settings.calibratedTarget : Number(settings.target);
}

export function percentile(samples, portion) {
  return samples.slice().sort((a, b) => a - b)[Math.ceil(samples.length * portion) - 1];
}

export function meetsGraphicsTarget(renderMs, frameMs, target, firstFrameMs = renderMs) {
  const budget = 1000 / target;
  // Leave room for gameplay and DOM work that is paused during the test.
  // Spread initial scene setup over the first ten seconds of this flight.
  const amortized = renderMs + Math.max(0, firstFrameMs - renderMs) / (target * 10);
  return amortized <= budget * .9 && frameMs <= budget * 1.15;
}


export function selectMeasuredGraphics(tested, preferredTarget, autoTarget) {
  const targets = autoTarget ? [120,60,30].filter(fps => fps <= preferredTarget) : [preferredTarget];
  // Samples arrive from highest quality to lowest. Prefer the highest sustainable frame rate.
  for (const target of targets) {
    const sample = tested.find(s => meetsGraphicsTarget(s.renderMs, s.frameMs, target, s.firstFrameMs));
    if (sample) return { level:sample.level, target, sample, tested, metTarget:true };
  }
  const sample = tested.at(-1);
  return { level:sample.level, target:targets.at(-1), sample, tested, metTarget:false };
}
