import {normalizePreferences} from './registry.js';

export const PREFERENCE_KEY = 'lecco.console.preferences';
const RECOVERY_KEY = PREFERENCE_KEY + '.recovery-v1';
const MAX_RECOVERY = 4;
const MAX_RAW_LENGTH = 262144;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function classify(raw) {
  if (raw === null) return {kind:'READY', value:{}};
  let value;
  try { value = JSON.parse(raw); } catch { return {kind:'INVALID',value:{}}; }
  if (!object(value)) return {kind:'INVALID',value:{}};
  if (Object.hasOwn(value,'schema') && value.schema !== 2) return {kind:'UNSUPPORTED',value:{}};
  const legacy = !Object.hasOwn(value,'schema') || Object.hasOwn(value,'density') ||
    Object.hasOwn(value,'displayDensity');
  return {kind:legacy ? 'LEGACY' : 'READY',value};
}

export function createPreferenceStorage(storage) {
  let original;
  let state;
  try {
    original = storage.getItem(PREFERENCE_KEY);
    state = classify(original);
  } catch { state = {kind:'UNAVAILABLE',value:{}}; }
  const preferences = normalizePreferences(state.value);

  function recovery() {
    const raw = storage.getItem(RECOVERY_KEY);
    const values = raw === null ? [] : JSON.parse(raw);
    if (!Array.isArray(values) || values.length > MAX_RECOVERY ||
        values.some(value => typeof value !== 'string' || value.length > MAX_RAW_LENGTH))
      throw Error('RECOVERY_INVALID');
    return values;
  }

  function current() {
    if (storage.getItem(PREFERENCE_KEY) !== original) {
      state = {...state,kind:'CONFLICT'};
      return false;
    }
    return true;
  }

  function commit(raw) {
    if (!current()) return false;
    storage.setItem(PREFERENCE_KEY,raw);
    return storage.getItem(PREFERENCE_KEY) === raw;
  }

  function preserve() {
    const entries = recovery();
    if (original === null || entries.includes(original)) return;
    if (entries.length >= MAX_RECOVERY || original.length > MAX_RAW_LENGTH) throw Error('RECOVERY_FULL');
    const raw = JSON.stringify([...entries,original]);
    storage.setItem(RECOVERY_KEY,raw);
    if (storage.getItem(RECOVERY_KEY) !== raw) throw Error('RECOVERY_WRITE');
  }

  function save(next, backedUp) {
    if (state.kind !== 'READY') return false;
    try {
      if (!current()) return false;
      const value = {...state.value,...normalizePreferences(next)};
      if (!next.summarySelectorIdentity) delete value.summarySelectorIdentity;
      const raw = JSON.stringify(value);
      if (backedUp) preserve();
      if (!commit(raw)) return false;
      original = raw;
      state.value = value;
      return true;
    } catch { return false; }
  }

  return {
    preferences,
    get status() { return state.kind; },
    backupCount() { try { return recovery().length; } catch { return 0; } },
    save() { return save(preferences,false); },
    importDisplay(next) { return save(next,true); },
    migrate() {
      if (state.kind !== 'LEGACY') return false;
      try {
        if (!current()) return false;
        const next = {...state.value,...normalizePreferences(state.value)};
        delete next.density;
        delete next.displayDensity;
        preserve();
        return commit(JSON.stringify(next));
      } catch { return false; }
    },
    reset() {
      if (!['INVALID','UNSUPPORTED'].includes(state.kind)) return false;
      try {
        if (!current()) return false;
        preserve();
        return commit(JSON.stringify(normalizePreferences()));
      } catch { return false; }
    },
    restore(index) {
      if (['CONFLICT','UNAVAILABLE'].includes(state.kind)) return false;
      try {
        const saved = recovery()[index];
        if (saved === undefined || !current()) return false;
        if (saved === original) return true;
        preserve();
        return commit(saved);
      } catch { return false; }
    }
  };
}
