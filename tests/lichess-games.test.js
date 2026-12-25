// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildLichessGameRow,
  createLichessGames,
  formatRatingDiff,
  groupLichessGamesBySection,
  lichessGameEventTitle,
  lichessGameSectionTitle,
  filterLichessGamesByResult,
  lichessGameOutcome,
  lichessGamesFilterOptions,
  lichessOwnerColor,
  normalizeLichessGamesFilter,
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

describe('lichessGameOutcome', () => {
  it('is a win, loss or draw for the owner colour', () => {
    expect(lichessGameOutcome(apiGame({ winner: 'white' }), 'white')).toBe('win');
    expect(lichessGameOutcome(apiGame({ winner: 'white' }), 'black')).toBe('loss');
    expect(lichessGameOutcome(apiGame({ winner: undefined }), 'white')).toBe('draw');
  });

  it('filters loaded games by result for the user', () => {
    const games = [
      apiGame({ id: 'won', winner: 'white' }),
      apiGame({ id: 'lost', winner: 'black' }),
      apiGame({ id: 'drawn', winner: undefined }),
    ];
    expect(filterLichessGamesByResult(games, 'all', 'alice').map((g) => g.id)).toEqual(['won', 'lost', 'drawn']);
    expect(filterLichessGamesByResult(games, 'win', 'alice').map((g) => g.id)).toEqual(['won']);
    expect(filterLichessGamesByResult(games, 'loss', 'alice').map((g) => g.id)).toEqual(['lost']);
    expect(filterLichessGamesByResult(games, 'draw', 'alice').map((g) => g.id)).toEqual(['drawn']);
  });
});

describe('lichess games filter options', () => {
  it('starts every filter with "any" and keeps unknown values out', () => {
    for (const key of ['tempo', 'result', 'ratedType', 'side']) {
      expect(lichessGamesFilterOptions(key)[0].value).toBe('all');
    }
    expect(normalizeLichessGamesFilter('tempo', 'blitz')).toBe('blitz');
    expect(normalizeLichessGamesFilter('tempo', 'chess960')).toBe('all');
    expect(normalizeLichessGamesFilter('result', 'loss')).toBe('loss');
    expect(normalizeLichessGamesFilter('side', 'red')).toBe('all');
  });

  it('offers every speed as a tempo choice', () => {
    const values = lichessGamesFilterOptions('tempo').map((option) => option.value);
    expect(values).toContain('blitz');
    expect(values).toContain('correspondence');
  });
});

describe('createLichessGames filters', () => {
  // Builds the dialog with fakes. `fetchLichessGames` is a fake the test controls.
  function setup(fetchLichessGames, fetchPlayerSuggestions = async () => []) {
    document.body.innerHTML = `
      <button id="games-btn"></button>
      <div id="games-dialog"></div>
      <button id="games-close"></button>
      <p id="games-warning" hidden></p>
      <span id="games-status"></span>
      <button id="games-more"></button>
      <div id="games-list"></div>
      <div id="games-filters"></div>`;
    const byId = (id) => document.getElementById(id);
    const controller = createLichessGames({
      elements: {
        button: byId('games-btn'),
        dialog: byId('games-dialog'),
        close: byId('games-close'),
        warning: byId('games-warning'),
        status: byId('games-status'),
        more: byId('games-more'),
        list: byId('games-list'),
        filters: byId('games-filters'),
      },
      createDialog: () => ({ open() {}, close() {}, isOpen: () => true }),
      Chessground: () => ({ set() {} }),
      getSettings: () => ({ token: 'tok-dialog', lichessUsername: 'alice' }),
      updateSettings() {},
      getAnalysisState: () => ({ willOverride: false }),
      fetchLichessGames,
      fetchLichessAccount: async () => 'alice',
      fetchPlayerSuggestions,
      LichessError: class LichessError extends Error {},
      formatTimeControl: (value) => value,
      onImportGame: () => true,
    });
    return { controller, byId };
  }

  // Opens the dropdown of the filter `key` and picks the choice with `value`.
  function pick(key, value) {
    const wrap = document.querySelector(`[data-filter="${key}"]`);
    wrap.querySelector('.eval-dd-btn').click();
    wrap.querySelector(`.eval-dd-item[data-value="${value}"]`).click();
  }

  function rowIds() {
    return [...document.querySelectorAll('#games-list .import-lichess-miniboard')].map((node) => node.id.replace('lichess-miniboard-', ''));
  }

  // Resolves to a game list whose first game has the given id.
  const gamesWithId = (id) => [apiGame({ id })];

  it('shows a dropdown per filter with the title above, and a labelled opponent field', () => {
    setup(async () => []);
    const titles = [...document.querySelectorAll('.import-lichess-filter-title')].map((node) => node.textContent);
    expect(titles).toEqual(['Tempo', 'Result', 'Rated / casual', 'Side', 'Opponent']);
    expect(document.querySelector('[data-filter="tempo"] .eval-dd-btn').textContent).toBe('Any tempo');
    expect(document.querySelector('[data-filter="result"] .eval-dd-btn').textContent).toBe('Any');
    expect(document.querySelector('[data-filter="tempo"] .eval-dd-item.selected').textContent).toBe('Any tempo');
  });

  it('reloads the first page with the chosen speed, and without a filter for any tempo', async () => {
    const calls = [];
    setup(async (...args) => {
      calls.push(args);
      return [];
    });

    pick('tempo', 'blitz');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]).toEqual(['alice', 'tok-dialog', 10, { perfType: 'blitz', rated: null, color: null, vs: null }]);

    pick('tempo', 'all');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toEqual(['alice', 'tok-dialog', 10, { perfType: null, rated: null, color: null, vs: null }]);
  });

  it('sends the rated/casual and side choices to Lichess', async () => {
    const calls = [];
    setup(async (...args) => {
      calls.push(args[3]);
      return [];
    });

    pick('ratedType', 'casual');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].rated).toBe(false);

    pick('ratedType', 'rated');
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].rated).toBe(true);

    pick('side', 'black');
    await vi.waitFor(() => expect(calls).toHaveLength(3));
    expect(calls[2]).toEqual({ perfType: null, rated: true, color: 'black', vs: null });
  });

  it('sends the opponent name on change and clears it when emptied', async () => {
    const calls = [];
    setup(async (...args) => {
      calls.push(args[3]);
      return [];
    });
    const input = document.querySelector('[data-filter="opponent"]');

    input.value = ' bob ';
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].vs).toBe('bob');

    input.value = '';
    input.dispatchEvent(new Event('change'));
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1].vs).toBeNull();
  });

  it('asks for suggestions only from four characters, and typing alone does not search games', async () => {
    const games = [];
    const suggestionCalls = [];
    setup(
      async (...args) => {
        games.push(args);
        return [];
      },
      async (term) => {
        suggestionCalls.push(term);
        return ['Magnus'];
      },
    );
    const input = document.querySelector('[data-filter="opponent"]');

    input.value = 'mag';
    input.dispatchEvent(new Event('input'));
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(suggestionCalls).toEqual([]);

    input.value = 'magn';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(suggestionCalls).toEqual(['magn']));
    expect(games).toEqual([]);
  });

  it('shows the suggestions and searches for the one picked', async () => {
    const games = [];
    setup(
      async (...args) => {
        games.push(args[3]);
        return [];
      },
      async () => ['Magnus', 'MagnusFan'],
    );
    const input = document.querySelector('[data-filter="opponent"]');
    input.value = 'magn';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(document.querySelectorAll('#games-opponent-list [role="option"]')).toHaveLength(2));

    document.querySelector('#games-opponent-list [role="option"]:nth-child(2)').click();
    await vi.waitFor(() => expect(games).toHaveLength(1));
    expect(games[0].vs).toBe('MagnusFan');
    expect(input.value).toBe('MagnusFan');
    expect(document.getElementById('games-opponent-list').hidden).toBe(true);
  });

  it('moves through the suggestions with the arrow keys and picks with Enter', async () => {
    const games = [];
    setup(
      async (...args) => {
        games.push(args[3]);
        return [];
      },
      async () => ['Magnus', 'MagnusFan'],
    );
    const input = document.querySelector('[data-filter="opponent"]');
    input.value = 'magn';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(document.querySelectorAll('#games-opponent-list [role="option"]')).toHaveLength(2));

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    expect(input.getAttribute('aria-activedescendant')).toBe('games-opponent-option-0');
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await vi.waitFor(() => expect(games).toHaveLength(1));
    expect(games[0].vs).toBe('Magnus');
  });

  it('closes the suggestions on Escape', async () => {
    setup(async () => [], async () => ['Magnus']);
    const input = document.querySelector('[data-filter="opponent"]');
    input.value = 'magn';
    input.dispatchEvent(new Event('input'));
    await vi.waitFor(() => expect(document.getElementById('games-opponent-list').hidden).toBe(false));

    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(document.getElementById('games-opponent-list').hidden).toBe(true);
  });

  it('searches at once on Enter or when leaving the field, without waiting for the pause', () => {
    vi.useFakeTimers();
    try {
      const calls = [];
      setup(async (...args) => {
        calls.push(args[3]);
        return [];
      });
      const input = document.querySelector('[data-filter="opponent"]');

      input.value = 'bob';
      input.dispatchEvent(new Event('input'));
      input.dispatchEvent(new Event('change'));
      expect(calls).toHaveLength(1);
      expect(calls[0].vs).toBe('bob');

      // The pending debounced search was cancelled, so no second request follows.
      vi.advanceTimersByTime(1000);
      expect(calls).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('filters the loaded games by result without asking Lichess again', async () => {
    const calls = [];
    setup(async (...args) => {
      calls.push(args);
      return [
        apiGame({ id: 'won', winner: 'white' }),
        apiGame({ id: 'lost', winner: 'black' }),
        apiGame({ id: 'drawn', winner: undefined }),
      ];
    });
    await vi.waitFor(() => expect(rowIds()).toHaveLength(0));
    document.getElementById('games-btn').click();
    await vi.waitFor(() => expect(rowIds()).toEqual(['won', 'lost', 'drawn']));

    pick('result', 'loss');
    expect(rowIds()).toEqual(['lost']);
    pick('result', 'draw');
    expect(rowIds()).toEqual(['drawn']);
    expect(calls).toHaveLength(1);
  });

  it('says so when no loaded game matches the result', async () => {
    setup(async () => [apiGame({ id: 'won', winner: 'white' })]);
    document.getElementById('games-btn').click();
    await vi.waitFor(() => expect(rowIds()).toEqual(['won']));

    pick('result', 'draw');
    expect(rowIds()).toEqual([]);
    expect(document.getElementById('games-status').hidden).toBe(false);
    expect(document.getElementById('games-status').textContent).toMatch(/No loaded games match/);
  });

  it('drops the response of an earlier load when a filter changed meanwhile', async () => {
    const pending = [];
    setup((username, token, count, options) => new Promise((resolve) => {
      pending.push({ options, resolve });
    }));

    pick('tempo', 'bullet');
    pick('tempo', 'rapid');
    await vi.waitFor(() => expect(pending).toHaveLength(2));

    // The rapid request answers first; the stale bullet answer arrives after it.
    pending[1].resolve(gamesWithId('rapid-game'));
    await vi.waitFor(() => expect(rowIds()).toEqual(['rapid-game']));
    pending[0].resolve(gamesWithId('bullet-game'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(rowIds()).toEqual(['rapid-game']);
  });
});
