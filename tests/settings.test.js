import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, LINE_COUNTS, normalizeSettings, RATINGS } from '../src/eval/settings.js';

describe('normalizeSettings', () => {
  it('returns defaults for non-object input', () => {
    for (const junk of [null, undefined, 'junk', 42, true, []]) {
      expect(normalizeSettings(junk)).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('returns defaults for an empty object', () => {
    expect(normalizeSettings({})).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid values', () => {
    const settings = normalizeSettings({ lines: 5, quality: 'deep', rating: 1500, playRateView: 'peers', chancesView: 'engine', preview: true });
    expect(settings).toMatchObject({ lines: 5, quality: 'deep', rating: 1500, playRateView: 'peers', chancesView: 'engine', preview: true });
  });

  it('falls back to the default line count for values outside LINE_COUNTS', () => {
    for (const lines of [0, 7, -1, 2.5, '3', NaN, null, undefined]) {
      expect(normalizeSettings({ lines }).lines).toBe(DEFAULT_SETTINGS.lines);
    }
    for (const lines of LINE_COUNTS) {
      expect(normalizeSettings({ lines }).lines).toBe(lines);
    }
  });

  it('rejects unknown quality levels and inherited object keys', () => {
    expect(normalizeSettings({ quality: 'ludicrous' }).quality).toBe('standard');
    expect(normalizeSettings({ quality: 'toString' }).quality).toBe('standard');
  });

  it('rejects ratings that are not auto or a known rating step', () => {
    expect(normalizeSettings({ rating: 'auto' }).rating).toBe('auto');
    expect(normalizeSettings({ rating: RATINGS[0] }).rating).toBe(RATINGS[0]);
    expect(normalizeSettings({ rating: 1550 }).rating).toBe('auto');
    expect(normalizeSettings({ rating: 'high' }).rating).toBe('auto');
  });

  it('rejects unknown view values', () => {
    expect(normalizeSettings({ playRateView: 'everything' }).playRateView).toBe(DEFAULT_SETTINGS.playRateView);
    expect(normalizeSettings({ chancesView: 1 }).chancesView).toBe(DEFAULT_SETTINGS.chancesView);
  });

  it('accepts legacy view keys when the new ones are absent', () => {
    expect(normalizeSettings({ probView: 'masters' }).playRateView).toBe('masters');
    expect(normalizeSettings({ resultsView: 'engine' }).chancesView).toBe('engine');
    expect(normalizeSettings({ playRateView: 'off', probView: 'masters' }).playRateView).toBe('off');
  });

  it('coerces booleans strictly', () => {
    expect(normalizeSettings({ preview: 'true' }).preview).toBe(false);
    expect(normalizeSettings({ showEngineArrows: 1 }).showEngineArrows).toBe(false);
    expect(normalizeSettings({ explorerScores: 'no' }).explorerScores).toBe(true);
    expect(normalizeSettings({ showContinuation: false }).showContinuation).toBe(false);
    expect(normalizeSettings({ showContinuation: 0 }).showContinuation).toBe(true);
  });

  it('trims string fields and rejects non-strings', () => {
    expect(normalizeSettings({ token: '  abc  ' }).token).toBe('abc');
    expect(normalizeSettings({ token: 123 }).token).toBe('');
    expect(normalizeSettings({ lichessUsername: ' someone ' }).lichessUsername).toBe('someone');
    expect(normalizeSettings({ lichessUsername: {} }).lichessUsername).toBe('');
  });

  it('keeps only object-typed lichessRatings', () => {
    expect(normalizeSettings({ lichessRatings: { 1500: 0.4 } }).lichessRatings).toEqual({ 1500: 0.4 });
    expect(normalizeSettings({ lichessRatings: 'x' }).lichessRatings).toBeNull();
    expect(normalizeSettings({ lichessRatings: null }).lichessRatings).toBeNull();
  });
});
