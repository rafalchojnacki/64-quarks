import { describe, expect, it } from 'vitest';
import { DSC_MASTERS_QUERY } from '../src/eval/dsc.js';

describe('DSC_MASTERS_QUERY', () => {
  it('describes a 2578 FIDE over-the-board classical game', () => {
    expect({ ...DSC_MASTERS_QUERY }).toEqual({
      ratings: [2578],
      timeControl: 'classical',
      ratingSystem: 'fide',
      venue: 'otb',
    });
  });

  it('cannot be mutated through its ratings array', () => {
    expect(Object.isFrozen(DSC_MASTERS_QUERY.ratings)).toBe(true);
  });
});
