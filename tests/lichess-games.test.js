// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildLichessGameRow,
  formatRatingDiff,
  groupLichessGamesBySection,
  lichessGameEventTitle,
  lichessGameSectionTitle,
  lichessOwnerColor,
} from '../src/lichess-games.js';

// Hand-written game objects shaped like the Lichess API data the import dialog reads.
function apiGame(overrides = {}) {
  return {
    id: 'abc12345',
    rated: true,
    speed: 'blitz',
    createdAt: Date.UTC(2026, 0, 10, 12),
    winner: 'white',
    moves: 'e4 e5 Nf3',
    clock: { initial: 180, increment: 2 },
    players: {
      white: { user: { id: 'alice', name: 'Alice' }, rating: 1500, ratingDiff: 7 },
      black: { user: { id: 'bob', name: 'Bob' }, rating: 1400, ratingDiff: -7 },
    },
    ...overrides,
  };
}

const NOON = new Date(2026, 5, 15, 12, 0, 0);

describe('lichessOwnerColor', () => {
  it('returns the colour of the player whose id matches the username', () => {
    expect(lichessOwnerColor(apiGame(), 'Alice')).toBe('white');
    expect(lichessOwnerColor(apiGame(), 'BOB')).toBe('black');
  });

  it('falls back to white when the username matches neither side', () => {
    expect(lichessOwnerColor(apiGame(), 'carol')).toBe('white');
    expect(lichessOwnerColor(apiGame(), '')).toBe('white');
  });
});

describe('lichessGameSectionTitle', () => {
  it('groups games from today, yesterday and earlier', () => {
    const today = apiGame({ createdAt: new Date(2026, 5, 15, 8).getTime() });
    const yesterday = apiGame({ createdAt: new Date(2026, 5, 14, 22).getTime() });
    const older = apiGame({ createdAt: new Date(2026, 4, 1, 10).getTime() });
    expect(lichessGameSectionTitle(today, NOON)).toBe('Today');
    expect(lichessGameSectionTitle(yesterday, NOON)).toBe('Yesterday');
    expect(lichessGameSectionTitle(older, NOON)).toBe('Earlier');
  });

  it('groups games into sections in order of first appearance', () => {
    const games = [
      apiGame({ id: 'a', createdAt: new Date(2026, 4, 1, 10).getTime() }),
      apiGame({ id: 'b', createdAt: new Date(2026, 5, 15, 8).getTime() }),
      apiGame({ id: 'c', createdAt: new Date(2026, 4, 2, 10).getTime() }),
    ];
    const sections = groupLichessGamesBySection(games, NOON);
    expect(sections.map((s) => s.title)).toEqual(['Earlier', 'Today']);
    expect(sections[0].games.map((g) => g.id)).toEqual(['a', 'c']);
  });
});

describe('lichessGameEventTitle', () => {
  it('uses the arena tour name when the game belongs to a tour', () => {
    expect(lichessGameEventTitle(apiGame({ arenaTour: { name: 'Hourly Blitz Arena' } })))
      .toBe('Hourly Blitz Arena');
  });

  it('describes a normal game by rating type and speed', () => {
    expect(lichessGameEventTitle(apiGame())).toBe('Rated blitz game');
    expect(lichessGameEventTitle(apiGame({ rated: false, speed: 'classical' }))).toBe('Casual classical game');
  });
});

describe('formatRatingDiff', () => {
  it('signs gains and marks them as up', () => {
    expect(formatRatingDiff(7)).toEqual({ text: '+7', className: 'import-rating-diff import-rating-diff--up' });
    expect(formatRatingDiff(0)).toEqual({ text: '+0', className: 'import-rating-diff import-rating-diff--up' });
  });

  it('shows losses with their minus sign and marks them as down', () => {
    expect(formatRatingDiff(-12)).toEqual({ text: '-12', className: 'import-rating-diff import-rating-diff--down' });
  });

  it('returns null when there is no rating change', () => {
    expect(formatRatingDiff(undefined)).toBeNull();
  });
});

describe('buildLichessGameRow', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const formatTimeControl = (value) => value;

  it('renders player names and ratings as text', () => {
    const { box } = buildLichessGameRow(apiGame(), { username: 'alice', formatTimeControl });
    document.body.append(box);
    const names = [...box.querySelectorAll('.meta-line-player > span:not(.meta-side):not(.meta-elo):not(.import-rating-diff)')];
    expect(names.map((node) => node.textContent)).toEqual(['Alice', 'Bob']);
    expect([...box.querySelectorAll('.meta-elo')].map((node) => node.textContent)).toEqual(['1500', '1400']);
    expect([...box.querySelectorAll('.import-rating-diff')].map((node) => node.textContent)).toEqual(['+7', '-7']);
    const marker = box.querySelector('.meta-side-white');
    expect(marker.getAttribute('aria-hidden')).toBe('true');
  });

  it('does not parse a player name containing markup as HTML', () => {
    const payload = '<img src=x onerror="window.__pwned = true">';
    const game = apiGame({
      players: {
        white: { user: { id: 'evil', name: payload }, rating: 1500 },
        black: { user: { id: 'bob', name: 'Bob' }, rating: 1400 },
      },
    });
    const { box } = buildLichessGameRow(game, { username: '', formatTimeControl });
    document.body.append(box);
    const span = [...box.querySelectorAll('.meta-line-player span')].find((node) => node.textContent === payload);
    expect(span).toBeTruthy();
    expect(box.querySelector('img')).toBeNull();
    expect(window.__pwned).toBeUndefined();
  });
});
