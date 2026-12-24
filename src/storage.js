// Single place for localStorage and sessionStorage access.
// Every method swallows storage errors (private mode, quota, disabled storage) and never throws.
// The inline script in index.html reads the theme key directly because it runs before modules load;
// keep it in sync with KEY_PREFIX here.

export const KEY_PREFIX = '64-quarks.';

// Builds the accessors over a Storage object. getBackend is called on every access so the
// default exports follow globalThis.localStorage / sessionStorage (and tests can stub them).
export function createStorage(getBackend) {
  const backend = () => {
    try {
      return getBackend() ?? null;
    } catch {
      return null;
    }
  };

  function getString(key, fallback) {
    try {
      const raw = backend()?.getItem(key);
      return raw === null || raw === undefined ? fallback : raw;
    } catch {
      return fallback;
    }
  }

  function setString(key, value) {
    try {
      backend()?.setItem(key, value);
    } catch {
      /* ignore storage errors */
    }
  }

  function getJSON(key, fallback) {
    const raw = getString(key, null);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function setJSON(key, value) {
    try {
      setString(key, JSON.stringify(value));
    } catch {
      /* ignore unserialisable values */
    }
  }

  // Only the literal string 'false' is false; a missing key returns the fallback.
  function getBool(key, fallback) {
    const raw = getString(key, null);
    if (raw === null) return fallback;
    return raw !== 'false';
  }

  function setBool(key, value) {
    setString(key, String(Boolean(value)));
  }

  return { getString, setString, getJSON, setJSON, getBool, setBool };
}

const local = createStorage(() => globalThis.localStorage);
const session = createStorage(() => globalThis.sessionStorage);

export const { getString, setString, getJSON, setJSON, getBool, setBool } = local;
export const { getJSON: sessionGetJSON, setJSON: sessionSetJSON } = session;
