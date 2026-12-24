import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_THEME, LEGACY_THEME_NAMES, normalizePieceSet, normalizeTheme, THEMES } from '../src/themes.js';

describe('normalizeTheme', () => {
  it('keeps known theme names', () => {
    for (const name of THEMES) expect(normalizeTheme(name)).toBe(name);
  });

  it('maps legacy names to their replacement', () => {
    expect(normalizeTheme('blue')).toBe('navy');
    expect(normalizeTheme('modern')).toBe('navy');
    expect(normalizeTheme('classic')).toBe('walnut');
    expect(normalizeTheme('wood')).toBe('walnut');
    expect(normalizeTheme('gray')).toBe('graphite');
    expect(normalizeTheme('mono')).toBe('graphite');
    expect(normalizeTheme('light')).toBe('birch');
  });

  it('falls back to the default for missing or unknown names', () => {
    expect(normalizeTheme(null)).toBe(DEFAULT_THEME);
    expect(normalizeTheme('')).toBe(DEFAULT_THEME);
    expect(normalizeTheme('unknown')).toBe(DEFAULT_THEME);
    expect(normalizeTheme('constructor')).toBe(DEFAULT_THEME);
  });

  it('matches the legacy mapping and theme list used by the inline script in index.html', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const legacyLine = /var legacy = (\{[^}]*\});/.exec(html);
    const allowedLine = /\['(walnut[^\]]*)\]\.indexOf/.exec(html);
    expect(legacyLine, 'legacy map in index.html').not.toBeNull();
    expect(allowedLine, 'theme list in index.html').not.toBeNull();
    const legacy = Function(`return ${legacyLine[1]}`)();
    expect(legacy).toEqual(LEGACY_THEME_NAMES);
    const allowed = allowedLine[1].split(/'\s*,\s*'/).map((n) => n.replace(/^'|'$/g, ''));
    expect(allowed).toEqual(THEMES);
  });
});

describe('normalizePieceSet', () => {
  it('keeps known piece sets and falls back to staunty', () => {
    expect(normalizePieceSet('maestro')).toBe('maestro');
    expect(normalizePieceSet('cburnett')).toBe('cburnett');
    expect(normalizePieceSet('nope')).toBe('staunty');
    expect(normalizePieceSet(null)).toBe('staunty');
  });
});
