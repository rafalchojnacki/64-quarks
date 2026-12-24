import { describe, expect, it } from 'vitest';
import { resolveModelUrl, verifySha256 } from '../src/eval/model-source.js';

describe('resolveModelUrl', () => {
  const fallback = 'https://default.example/model.onnx';

  it('returns the fallback when the variable is unset or empty', () => {
    expect(resolveModelUrl({}, 'VITE_X', fallback)).toBe(fallback);
    expect(resolveModelUrl({ VITE_X: '' }, 'VITE_X', fallback)).toBe(fallback);
    expect(resolveModelUrl({ VITE_X: '   ' }, 'VITE_X', fallback)).toBe(fallback);
    expect(resolveModelUrl(undefined, 'VITE_X', fallback)).toBe(fallback);
  });

  it('returns the configured URL, trimmed', () => {
    expect(resolveModelUrl({ VITE_X: ' /models/dsc.onnx ' }, 'VITE_X', fallback)).toBe('/models/dsc.onnx');
  });
});

describe('verifySha256', () => {
  const bytes = new TextEncoder().encode('abc').buffer;
  const abcDigest = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

  it('skips the check when no digest is configured', async () => {
    await expect(verifySha256(bytes, '')).resolves.toBeUndefined();
    await expect(verifySha256(bytes, undefined)).resolves.toBeUndefined();
  });

  it('accepts a matching digest regardless of case', async () => {
    await expect(verifySha256(bytes, abcDigest)).resolves.toBeUndefined();
    await expect(verifySha256(bytes, abcDigest.toUpperCase())).resolves.toBeUndefined();
  });

  it('rejects a mismatched digest', async () => {
    await expect(verifySha256(bytes, '00'.repeat(32))).rejects.toThrow('SHA-256');
  });
});
