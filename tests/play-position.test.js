import { describe, expect, it } from 'vitest';
import {
  LICHESS_PLAY_LEVEL,
  lichessGameUrl,
  MAIA_PLAY_RATINGS,
  maiaPlayUrl,
  normalizePlayPrefs,
} from '../src/play-position.js';

const FEN = 'r5k1/pBp2ppp/1b1p1q2/8/2P2n2/1PN5/PB1n2PP/4R2K w - - 0 19';

describe('LICHESS_PLAY_LEVEL', () => {
  it('is the strongest Lichess AI level', () => {
    expect(LICHESS_PLAY_LEVEL).toBe(8);
  });
});

describe('normalizePlayPrefs', () => {
  it('defaults to Lichess at the first Maia rating when nothing is stored', () => {
    expect(normalizePlayPrefs(null)).toEqual({ platform: 'lichess', maiaRating: 1100 });
  });

  it('keeps a valid stored choice', () => {
    expect(normalizePlayPrefs({ platform: 'maia', maiaRating: 2000 })).toEqual({ platform: 'maia', maiaRating: 2000 });
  });

  it('replaces unknown or out-of-range values with the defaults', () => {
    expect(normalizePlayPrefs({ platform: 'chesscom', maiaRating: 1150 })).toEqual({ platform: 'lichess', maiaRating: 1100 });
    expect(normalizePlayPrefs('not an object')).toEqual(normalizePlayPrefs(null));
  });

  it('drops the Lichess level, which is no longer a choice', () => {
    expect(normalizePlayPrefs({ platform: 'lichess', lichessLevel: 3, maiaRating: 1500 })).toEqual({ platform: 'lichess', maiaRating: 1500 });
  });
});

describe('Maia ratings', () => {
  it('lists the ratings the Maia play page offers, in order', () => {
    expect(MAIA_PLAY_RATINGS).toEqual([600, 800, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2200, 2400, 2600]);
  });
});

describe('maiaPlayUrl', () => {
  it('builds an unlimited practice game from the position, with the page parameters', () => {
    const url = new URL(maiaPlayUrl({ fen: FEN, side: 'black', rating: 2000, simulateMaiaTime: true }));
    expect(url.origin + url.pathname).toBe('https://www.maiachess.com/play/maia');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      playType: 'againstMaia',
      player: 'black',
      maiaVersion: 'maia_kdd_2000',
      timeControl: 'unlimited',
      isBrain: 'false',
      sampleMoves: 'true',
      simulateMaiaTime: 'true',
      startFen: FEN,
      practice: 'true',
    });
  });

  it('turns simulated thinking time off when asked', () => {
    const url = new URL(maiaPlayUrl({ fen: FEN, side: 'white', rating: 600, simulateMaiaTime: false }));
    expect(url.searchParams.get('simulateMaiaTime')).toBe('false');
  });

  it('refuses a side or rating the page does not offer', () => {
    expect(() => maiaPlayUrl({ fen: FEN, side: 'random', rating: 1500 })).toThrow();
    expect(() => maiaPlayUrl({ fen: FEN, side: 'white', rating: 1150 })).toThrow();
  });
});

describe('lichessGameUrl', () => {
  it('builds the game page from an 8-character id', () => {
    expect(lichessGameUrl('AbCd1234')).toBe('https://lichess.org/AbCd1234');
  });

  it('refuses ids that are not 8 characters', () => {
    expect(() => lichessGameUrl('../admin')).toThrow();
    expect(() => lichessGameUrl('')).toThrow();
  });
});
