import { normalizeTouchLayouts } from '../touch-preferences.js';
import { normalizeAppearance, normalizeLiveryId, normalizePilotName } from './catalog.js';

import { audioDefaults, controlDefaults, controlRanges, defaultHomeScene, defaultTheme, homeScenes, lightingModes, interfaceThemes, typeDefaults, typeRanges, typefaces } from '../preferences.js';

export const PILOT_PROFILE_KEY = 'dudu-air-pilot';
const SCHEMA_VERSION = 1;
function preferences(value, defaults, ranges = {}) {
  return Object.fromEntries(Object.entries(defaults).flatMap(([key, fallback]) => {
    const setting = value?.[key];
    if (typeof fallback === 'boolean') return typeof setting === 'boolean' ? [[key, setting]] : [];
    if (!Number.isFinite(setting)) return [];
    const [min, max] = ranges[key] ?? [0, 1];
    return [[key, Math.min(max, Math.max(min, setting))]];
  }));
}

function normalizeProfile(value) {
  const name = normalizePilotName(value?.name);
  return {
    schemaVersion: SCHEMA_VERSION,
    name,
    onboarded: Boolean(name) || value?.onboarded === true,
    appearance: normalizeAppearance(value?.appearance),
    liveryId: normalizeLiveryId(value?.liveryId),
    uiTheme: typeof value?.uiTheme === 'string' && Object.hasOwn(interfaceThemes, value.uiTheme) ? value.uiTheme : defaultTheme,
    homeScene: typeof value?.homeScene === 'string' && Object.hasOwn(homeScenes, value.homeScene) ? value.homeScene : defaultHomeScene,
    typography: {
      ...typeDefaults,
      ...preferences(value?.typography, { scale:1, spacing:0 }, typeRanges),
      face:typeof value?.typography?.face === 'string' && Object.hasOwn(typefaces, value.typography.face) ? value.typography.face : typeDefaults.face,
    },
    lighting: Object.hasOwn(lightingModes, value?.lighting) ? value.lighting : 'auto',
    touchLayouts: normalizeTouchLayouts(value?.touchLayouts),
    controls: preferences(value?.controls, controlDefaults, controlRanges),
    audio: preferences(value?.audio, audioDefaults),
  };
}

function isFutureProfile(record) {
  return record && typeof record === 'object' && !Array.isArray(record) && record.schemaVersion > SCHEMA_VERSION;
}

function copyLayout(layout) {
  return Object.fromEntries(Object.entries(layout).map(([control, options]) => [control, { ...options }]));
}

export function createPilotProfileStore(storage) {
  let current = normalizeProfile(null);
  let state = 'saved';
  const listeners = new Set();
  try {
    const record = storage.getItem(PILOT_PROFILE_KEY);
    if (record !== null) {
      try {
        const parsed = JSON.parse(record);
        if (isFutureProfile(parsed)) {
          state = 'future';
        } else if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          state = 'invalid';
        } else {
          current = normalizeProfile(parsed);
        }
      } catch {
        state = 'invalid';
      }
    }
  } catch {
    state = 'unavailable';
  }

  function get() {
    const { appearance, touchLayouts, controls, audio } = current;
    return {
      ...current,
      appearance: { ...appearance },
      typography: { ...current.typography },
      touchLayouts: { portrait: copyLayout(touchLayouts.portrait), landscape: copyLayout(touchLayouts.landscape) },
      controls: { ...controls },
      audio: { ...audio },
    };
  }
  function save(change) {
    let base = current;
    let canWrite = false;
    if (state !== 'future') {
      try {
        const record = storage.getItem(PILOT_PROFILE_KEY);
        let parsed;
        try { parsed = JSON.parse(record); } catch { /* A damaged record can be replaced. */ }
        if (isFutureProfile(parsed)) {
          state = 'future';
        } else {
          if (state === 'saved' && parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            base = normalizeProfile(parsed);
          }
          canWrite = true;
        }
      } catch {
        state = 'unavailable';
      }
    }
    current = normalizeProfile(change(base));
    if (canWrite) {
      try {
        storage.setItem(PILOT_PROFILE_KEY, JSON.stringify(current));
        state = 'saved';
      } catch {
        state = 'unavailable';
      }
    }
    for (const listener of listeners) listener(get(), state);
    return get();
  }

  function update(patch) {
    return save(base => ({ ...base, ...patch,
      appearance: { ...base.appearance, ...patch.appearance },
      typography: { ...base.typography, ...patch.typography },
      touchLayouts: { ...base.touchLayouts, ...patch.touchLayouts },
      controls: { ...base.controls, ...patch.controls },
      audio: { ...base.audio, ...patch.audio },
    }));
  }

  return {
    get, update, status: () => state,
    setName(value) {
      const name = normalizePilotName(value);
      if (!name) return false;
      update({ name, onboarded: true });
      return true;
    },
    reset: () => save(() => ({ onboarded: true })),
    resetSettings: () => save(base => ({ ...base, uiTheme: defaultTheme, homeScene: defaultHomeScene,
      lighting: 'auto', typography: {}, touchLayouts: {}, controls: {}, audio: {} })),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const storage = {
  getItem: key => globalThis.localStorage.getItem(key),
  setItem: (key, value) => globalThis.localStorage.setItem(key, value),
};
const store = createPilotProfileStore(storage);
export const getPilotProfile = store.get;
export const getPilotStorageStatus = store.status;
export const updatePilotProfile = store.update;
export const setPilotName = store.setName;
export const subscribePilotProfile = store.subscribe;
export const resetPilotProfile = store.reset;
export const resetPilotSettings = store.resetSettings;
