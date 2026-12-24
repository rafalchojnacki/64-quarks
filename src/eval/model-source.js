// Model URL and integrity helpers shared by maia.js and dsc.js. Kept free of
// side effects so they can be unit tested with a plain env-like object.

// Returns env[key] when it is a non-empty string, otherwise the fallback.
export function resolveModelUrl(env, key, fallback) {
  const value = env?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

// Throws when a SHA-256 hex digest is configured and the bytes do not match.
// An empty or missing expected digest disables the check.
export async function verifySha256(buffer, expectedHex) {
  const expected = String(expectedHex ?? '').trim().toLowerCase();
  if (!expected) return;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
  const actual = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
  if (actual !== expected) {
    throw new Error('model file failed SHA-256 verification');
  }
}
