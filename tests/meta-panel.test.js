import { describe, expect, it } from 'vitest';
import { formatMetaDate, formatTimeControl, metaElo, metaValue } from '../src/meta-panel.js';

describe('metaValue', () => {
  it('drops empty and placeholder values', () => {
    expect(metaValue(' Carlsen ')).toBe('Carlsen');
    expect(metaValue('?')).toBe(null);
    expect(metaValue('*')).toBe(null);
    expect(metaValue('')).toBe(null);
    expect(metaValue(undefined)).toBe(null);
  });
});

describe('formatMetaDate', () => {
  it('formats full, month-only and year-only dates', () => {
    expect(formatMetaDate('2026.10.01')).toBe('1 Oct 2026');
    expect(formatMetaDate('2026.03.??')).toBe('Mar 2026');
    expect(formatMetaDate('2026.??.??')).toBe('2026');
  });

  it('returns null when the year is unknown', () => {
    expect(formatMetaDate('????.??.??')).toBe(null);
  });

  it('shows other values as they are', () => {
    expect(formatMetaDate('2026-10-01')).toBe('2026-10-01');
    expect(formatMetaDate(undefined)).toBe(null);
  });
});

describe('metaElo', () => {
  it('wraps numeric ratings in brackets', () => {
    expect(metaElo('2830')).toBe('(2830)');
  });

  it('returns null for missing or non-numeric ratings', () => {
    expect(metaElo('?')).toBe(null);
    expect(metaElo('2830+')).toBe(null);
    expect(metaElo(undefined)).toBe(null);
  });
});

describe('formatTimeControl', () => {
  it('shows whole minutes in minutes and other base times in seconds', () => {
    expect(formatTimeControl('300+3')).toBe('5+3');
    expect(formatTimeControl('180')).toBe('3');
    expect(formatTimeControl('90+1')).toBe('90s+1');
  });

  it('shows values outside the clock format as they are', () => {
    expect(formatTimeControl('1/86400')).toBe('1/86400');
  });

  it('returns null when there is no value', () => {
    expect(formatTimeControl('-')).toBe(null);
    expect(formatTimeControl(undefined)).toBe(null);
  });
});
