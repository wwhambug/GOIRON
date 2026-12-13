import { createState } from './state.js';

export const SAVE_KEY = 'scrapyard-game-save';
export const SAVE_VERSION = 2;

/** Migrations keyed by the version they upgrade FROM. */
const MIGRATIONS = {
  // v1 -> v2: car progression / automation / prestige sector fields.
  // Missing fields are filled from createState defaults during merge.
  1: (old) => ({ ...old }),
};

export function serialize(state) {
  return JSON.stringify({ version: SAVE_VERSION, savedAt: Date.now(), state });
}

export function deserialize(json) {
  if (!json) return null;
  let data;
  try {
    data = JSON.parse(json);
  } catch {
    return null;
  }
  let { version, state } = data ?? {};
  if (typeof version !== 'number' || !state) return null;
  while (version < SAVE_VERSION) {
    const migrate = MIGRATIONS[version];
    if (!migrate) return null;
    state = migrate(state);
    version += 1;
  }
  // Merge over defaults so new fields never break old saves.
  const merged = { ...createState(state.seed), ...state };
  merged.inventory = { ...createState(state.seed).inventory, ...state.inventory };
  return merged;
}

/**
 * Storage adapter: pass localStorage in the browser, a Map-backed fake
 * in tests. Anything with getItem/setItem/removeItem works.
 */
export function createSaver(storage) {
  return {
    save(state) {
      storage.setItem(SAVE_KEY, serialize(state));
    },
    load() {
      return deserialize(storage.getItem(SAVE_KEY));
    },
    clear() {
      storage.removeItem(SAVE_KEY);
    },
  };
}

export function memoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}
