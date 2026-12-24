import { describe, expect, it } from 'vitest';
import { ALL_SPEEDS, SPEEDS } from '../src/eval/lichess.js';

describe('SPEEDS', () => {
  it('lists the Lichess speeds with their labels, in display order', () => {
    expect(SPEEDS).toEqual([
      { value: 'ultraBullet', label: 'UltraBullet' },
      { value: 'bullet', label: 'Bullet' },
      { value: 'blitz', label: 'Blitz' },
      { value: 'rapid', label: 'Rapid' },
      { value: 'classical', label: 'Classical' },
      { value: 'correspondence', label: 'Correspondence' },
    ]);
  });

  it('joins every speed for the explorer API', () => {
    expect(ALL_SPEEDS).toBe('ultraBullet,bullet,blitz,rapid,classical,correspondence');
  });
});
