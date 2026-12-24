import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStorage, getBool, getJSON, getString, KEY_PREFIX, setBool, setJSON, setString } from '../src/storage.js';

function fakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
  };
}

const throwingStorage = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('quota exceeded');
  },
};

describe('storage', () => {
  it('uses the shared key prefix', () => {
    expect(KEY_PREFIX).toBe('64-quarks.');
  });

  it('round-trips JSON values', () => {
    const backend = fakeStorage();
    const store = createStorage(() => backend);
    const value = { lines: 3, token: '', nested: [1, 2] };
    store.setJSON('64-quarks.eval', value);
    expect(store.getJSON('64-quarks.eval', null)).toEqual(value);
  });

  it('returns the fallback for a missing key', () => {
    const store = createStorage(() => fakeStorage());
    expect(store.getJSON('missing', 'fallback')).toBe('fallback');
    expect(store.getString('missing', 'fallback')).toBe('fallback');
    expect(store.getBool('missing', true)).toBe(true);
    expect(store.getBool('missing', false)).toBe(false);
  });

  it('returns the fallback for corrupt JSON', () => {
    const store = createStorage(() => fakeStorage({ 'k': '{not json' }));
    expect(store.getJSON('k', 'fallback')).toBe('fallback');
  });

  it('stores and reads strings unchanged', () => {
    const backend = fakeStorage();
    const store = createStorage(() => backend);
    store.setString('64-quarks.theme', 'navy');
    expect(store.getString('64-quarks.theme', 'walnut')).toBe('navy');
  });

  it('treats only the string false as false', () => {
    const backend = fakeStorage({ a: 'false', b: 'true', c: 'anything' });
    const store = createStorage(() => backend);
    expect(store.getBool('a', true)).toBe(false);
    expect(store.getBool('b', false)).toBe(true);
    expect(store.getBool('c', false)).toBe(true);
  });

  it('writes bools as the strings true and false', () => {
    const backend = fakeStorage();
    const store = createStorage(() => backend);
    store.setBool('64-quarks.showDests', false);
    expect(backend.data.get('64-quarks.showDests')).toBe('false');
    store.setBool('64-quarks.showDests', true);
    expect(backend.data.get('64-quarks.showDests')).toBe('true');
    expect(store.getBool('64-quarks.showDests', false)).toBe(true);
  });

  it('does not throw when storage throws', () => {
    const store = createStorage(() => throwingStorage);
    expect(() => store.getString('k', 'fallback')).not.toThrow();
    expect(store.getString('k', 'fallback')).toBe('fallback');
    expect(() => store.getJSON('k', 'fallback')).not.toThrow();
    expect(store.getJSON('k', 'fallback')).toBe('fallback');
    expect(() => store.getBool('k', true)).not.toThrow();
    expect(store.getBool('k', true)).toBe(true);
    expect(() => store.setString('k', 'v')).not.toThrow();
    expect(() => store.setJSON('k', { v: 1 })).not.toThrow();
    expect(() => store.setBool('k', false)).not.toThrow();
  });

  it('does not throw when the backend is unavailable', () => {
    const store = createStorage(() => {
      throw new Error('SecurityError');
    });
    expect(store.getJSON('k', 'fallback')).toBe('fallback');
    expect(() => store.setJSON('k', 1)).not.toThrow();
  });
});

describe('default exports', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('use globalThis.localStorage at call time', () => {
    const backend = fakeStorage();
    vi.stubGlobal('localStorage', backend);
    setJSON('64-quarks.eval', { lines: 2 });
    expect(getJSON('64-quarks.eval', null)).toEqual({ lines: 2 });
    setString('64-quarks.theme', 'birch');
    expect(getString('64-quarks.theme', 'walnut')).toBe('birch');
    setBool('64-quarks.showStrips', false);
    expect(getBool('64-quarks.showStrips', true)).toBe(false);
  });

  it('fall back when globalThis.localStorage throws', () => {
    vi.stubGlobal('localStorage', throwingStorage);
    expect(getString('64-quarks.theme', 'walnut')).toBe('walnut');
    expect(() => setString('64-quarks.theme', 'navy')).not.toThrow();
  });
});
