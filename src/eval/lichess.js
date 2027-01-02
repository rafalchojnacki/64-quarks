// Lichess opening explorer, used for the Peer chances and Masters columns.
// https://lichess.org/api#tag/Opening-Explorer

import { START_FEN } from '../rules.js';

const LICHESS_URL = 'https://explorer.lichess.org/lichess';
const MASTERS_URL = 'https://explorer.lichess.org/masters';

// A database is used for a position only when it has at least this many games there.
export const MIN_DB_GAMES = 100;

// Lichess speeds offered in the UI, in display order, with their labels.
export const SPEEDS = [
  { value: 'ultraBullet', label: 'UltraBullet' },
  { value: 'bullet', label: 'Bullet' },
  { value: 'blitz', label: 'Blitz' },
  { value: 'rapid', label: 'Rapid' },
  { value: 'classical', label: 'Classical' },
  { value: 'correspondence', label: 'Correspondence' },
];

// Every speed as the comma-separated list the explorer API takes.
export const ALL_SPEEDS = SPEEDS.map(({ value }) => value).join(',');

// Rating groups the Lichess database accepts. Each group runs from its value up
// to the next one.
const RATING_GROUPS = [0, 1000, 1200, 1400, 1600, 1800, 2000, 2200, 2500];

// After an HTTP 429, no request is sent for this long.
const RATE_LIMIT_COOLDOWN_MS = 60_000;
const CACHE_LIMIT = 100;

export class LichessError extends Error {}

// Origins that may receive the Authorization header. The explorer is served from
// its own host, so it is listed alongside lichess.org. Compared by exact origin, so
// a lookalike host such as lichess.org.example.com is refused.
const TOKEN_ORIGINS = new Set(['https://lichess.org', 'https://explorer.lichess.org']);

// Throws unless `url` is on a Lichess origin. Call it before sending any request that
// carries the token.
export function assertTokenOrigin(url) {
  let origin;
  try {
    origin = new URL(url).origin;
  } catch {
    origin = null;
  }
  if (!TOKEN_ORIGINS.has(origin)) throw new LichessError(`refusing to send the Lichess token to ${origin ?? 'an invalid URL'}`);
}

// The Lichess rating group that contains `rating` (e.g. 1500 -> 1400).
export function ratingGroup(rating) {
  return RATING_GROUPS.filter((group) => group <= rating).at(-1);
}

// Label of the rating group that contains `rating`, e.g. "2000-2199" or "2500+".
export function ratingGroupLabel(rating) {
  const group = ratingGroup(rating);
  const next = RATING_GROUPS[RATING_GROUPS.indexOf(group) + 1];
  return next === undefined ? `${group}+` : `${group}-${next - 1}`;
}

// Speed used when the game's time control is unknown.
export const FALLBACK_SPEED = 'blitz';

// Classifies a PGN TimeControl value ("900+10", seconds) the way Lichess does:
// the estimated duration is base + 40 * increment, compared with the thresholds
// below. Lichess's ultraBullet (under 30 s) is treated as bullet, so the four
// speeds shown in the UI are the only ones used. Returns null when the value is
// missing or not a clock time control (e.g. "-" or "1/86400").
export function speedForTimeControl(value) {
  const text = String(value ?? '').trim();
  if (/^\d+\/\d+$/.test(text)) return 'correspondence';
  const match = /^(\d+)(?:\+(\d+))?$/.exec(text);
  if (!match) return null;
  const estimated = Number(match[1]) + 40 * Number(match[2] ?? 0);
  if (estimated < 30) return 'ultraBullet';
  if (estimated < 180) return 'bullet';
  if (estimated < 480) return 'blitz';
  if (estimated < 1500) return 'rapid';
  return 'classical';
}

export function gameSpeed(timeControl) {
  return speedForTimeControl(timeControl) ?? FALLBACK_SPEED;
}

// The explorer writes castling as the king moving onto its rook (e1h1); chess
// moves and engine lines use the king's destination (e1g1).
const CASTLING_UCI = { e1h1: 'e1g1', e1a1: 'e1c1', e8h8: 'e8g8', e8a8: 'e8c8' };

// Turns a raw explorer response into { total, moves: Map<uci, {white, draws, black}> }.
// Counts are from White's point of view.
function normalize(data) {
  const total = (data.white ?? 0) + (data.draws ?? 0) + (data.black ?? 0);
  const moves = new Map();
  for (const move of data.moves ?? []) {
    const uci = CASTLING_UCI[move.uci] ?? move.uci;
    moves.set(uci, { white: move.white, draws: move.draws, black: move.black, averageRating: move.averageRating ?? null });
  }
  return {
    total,
    moves,
    opening: data.opening ?? null,
    counts: { white: data.white ?? 0, draws: data.draws ?? 0, black: data.black ?? 0 },
    // Example games. Only the game-list queries ask for these.
    games: { top: data.topGames ?? [], recent: data.recentGames ?? [] },
  };
}

function authHeaders(token) {
  return { Accept: 'application/json', Authorization: `Bearer ${token}` };
}

// Query limits for the game list of a position: no move table, and the most
// games each database returns. Lichess caps recent games at 8 (fewer when banned
// users are dropped); Masters has no recent list, so its top games (max 15) are used.
const LICHESS_GAME_LIST = { moves: 0, topGames: 0, recentGames: 8 };
const MASTERS_GAME_LIST = { moves: 0, topGames: 10 };

// Adds the time range to an explorer request. `years` is { from, to } (either end
// may be null, meaning open) or null for all games. The peer database takes
// YYYY-MM months, the masters database plain years.
function addYears(params, years, monthly) {
  if (!years) return params;
  const bound = (year, end) => (monthly ? `${year}-${end ? '12' : '01'}` : String(year));
  if (years.from != null) params.set('since', bound(years.from, false));
  if (years.to != null) params.set('until', bound(years.to, true));
  return params;
}

// Lichess Syzygy tablebases. Public, no token required.
const TABLEBASE_URL = 'https://tablebase.lichess.org/standard';

// Builds a Lichess API client. Each client has its own request queue, rate-limit
// cooldown and response caches, so separate clients do not share state.
//   fetch:      used for every request (defaults to the global fetch)
//   now:        clock in milliseconds, used for the rate-limit cooldown
//   cacheLimit: maximum number of cached responses per cache
export function createLichessClient({ fetch = globalThis.fetch, now = Date.now, cacheLimit = CACHE_LIMIT } = {}) {
  // Requests go one at a time, as the Lichess API asks.
  let queue = Promise.resolve();
  let cooldownUntil = 0;
  // Successful responses by URL. Failed requests are not cached.
  const cache = new Map();
  const tablebaseCache = new Map();

  function enqueue(task) {
    const result = queue.then(task);
    // The queue must go on after a failed task. That failure reaches the caller
    // through `result`, so the queue copy is dropped on purpose.
    queue = result.catch(() => {});
    return result;
  }

  // The explorer rejects anonymous requests, so every request needs a token.
  // Callers check for a token first; this guard keeps that rule in one place.
  async function getExplorer(url, token, requireToken = true) {
    if (requireToken && !token) throw new LichessError('a Lichess API token is required');
    if (cache.has(url)) return cache.get(url);
    return enqueue(async () => {
      if (cache.has(url)) return cache.get(url);
      if (now() < cooldownUntil) throw new LichessError('rate limited, try again later');

      if (token) assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, token ? { headers: authHeaders(token) } : {});
      } catch {
        throw new LichessError('network error');
      }
      if (response.status === 429) {
        cooldownUntil = now() + RATE_LIMIT_COOLDOWN_MS;
        throw new LichessError('rate limited, try again later');
      }
      if (response.status === 401 || response.status === 403) {
        throw new LichessError('Lichess rejected the API token');
      }
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');

      const data = normalize(await response.json());
      if (cache.size >= cacheLimit) cache.delete(cache.keys().next().value);
      cache.set(url, data);
      return data;
    });
  }

  // Checks that the explorer accepts the token. Resolves when it does and throws a
  // LichessError otherwise. Not cached, so each check reaches the server.
  function validateLichessToken(token) {
    const url = `${MASTERS_URL}?${new URLSearchParams({ fen: START_FEN })}`;
    return enqueue(async () => {
      assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, { headers: authHeaders(token) });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 401 || response.status === 403) {
        throw new LichessError('Lichess rejected this token');
      }
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      return true;
    });
  }

  // Fetches the account behind a token, so the connected username can be shown.
  // Resolves with the username string, or throws a LichessError.
  function fetchLichessAccount(token) {
    return enqueue(async () => {
      const url = 'https://lichess.org/api/account';
      assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, { headers: authHeaders(token) });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 401 || response.status === 403) {
        throw new LichessError('Lichess rejected this token');
      }
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      const data = await response.json();
      if (!data || !data.username) throw new LichessError('Lichess did not return a username');
      return data.username;
    });
  }

  // Fetches the most recent games of a Lichess user. Resolves with an array of
  // game objects (NDJSON), newest first. Optional filters, each null for "no filter":
  //   perfType: a speed value from SPEEDS
  //   rated:    true for rated games only, false for casual games only
  //   color:    'white' or 'black', the side the user played
  //   vs:       username of the opponent
  // Needs a token for the user's own games; anonymous access is throttled and only
  // sees public games.
  function fetchLichessGames(username, token, max = 10, { perfType = null, rated = null, color = null, vs = null } = {}) {
    const params = new URLSearchParams({ max: String(max), opening: 'true', clocks: 'true' });
    if (perfType) params.set('perfType', perfType);
    if (rated !== null) params.set('rated', String(rated));
    if (color) params.set('color', color);
    if (vs) params.set('vs', vs);
    const url = `https://lichess.org/api/games/user/${encodeURIComponent(username)}?${params}`;
    return enqueue(async () => {
      if (token) assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, {
          headers: {
            Accept: 'application/x-ndjson',
            ...(token ? authHeaders(token) : {}),
          },
        });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 401 || response.status === 403) {
        throw new LichessError('Lichess rejected the API token');
      }
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      const text = await response.text();
      return text
        .trim()
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            throw new LichessError('invalid response from Lichess');
          }
        });
    });
  }

  // Usernames that start with `term` (the API needs at least 4 characters). Resolves
  // with an array of usernames in their preferred casing. The token is optional and is
  // sent only when given.
  function fetchPlayerSuggestions(term, token = '') {
    const url = `https://lichess.org/api/player/autocomplete?${new URLSearchParams({ term, names: 'true' })}`;
    return enqueue(async () => {
      if (token) assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, { headers: { Accept: 'application/json', ...(token ? authHeaders(token) : {}) } });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 401 || response.status === 403) {
        throw new LichessError('Lichess rejected the API token');
      }
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      const data = await response.json();
      if (!Array.isArray(data)) throw new LichessError('invalid response from Lichess');
      return data.filter((name) => typeof name === 'string');
    });
  }

  // Fetches the account's ratings per speed. Resolves with
  // { bullet, blitz, rapid, classical } (numbers or null), or throws.
  function fetchLichessRatings(token) {
    return enqueue(async () => {
      const url = 'https://lichess.org/api/account';
      assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, { headers: authHeaders(token) });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 401 || response.status === 403) {
        throw new LichessError('Lichess rejected this token');
      }
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      const data = await response.json();
      const perfs = data?.perfs || {};
      const get = (key) => (perfs[key] && typeof perfs[key].rating === 'number' ? perfs[key].rating : null);
      return Object.fromEntries(SPEEDS.map(({ value }) => [value, get(value)]));
    });
  }

  // Lichess games for the position, limited to the rating group of `rating` and
  // to games of the same speed (bullet, blitz, rapid or classical). The speed is
  // derived from the game's PGN TimeControl (see gameSpeed/speedForTimeControl)
  // and defaults to blitz when it is missing or not a clock time control.
  // Needs a token.
  function fetchPeerDatabase({ fen, rating, speed, years = null, token, limits = null }) {
    const params = addYears(new URLSearchParams({
      variant: 'standard',
      fen,
      ratings: String(ratingGroup(rating)),
      speeds: speed,
      ...limits,
    }), years, true);
    return getExplorer(`${LICHESS_URL}?${params}`, token, true);
  }

  // Masters database (all recorded classical games between strong players). It is
  // not filtered by speed or rating: every game in it is classical, so the time
  // control is effectively fixed to classical. Needs a token.
  function fetchMastersDatabase({ fen, years = null, token, limits = null }) {
    const params = addYears(new URLSearchParams({ fen, ...limits }), years, false);
    return getExplorer(`${MASTERS_URL}?${params}`, token, false);
  }

  // Example games after a position for the Lichess database, newest first.
  // Resolves with { top, recent } arrays of game objects.
  function fetchPeerGames(query) {
    return fetchPeerDatabase({ ...query, limits: LICHESS_GAME_LIST }).then((data) => data.games);
  }

  // Top games of the Masters database after a position. Resolves with { top, recent: [] }.
  function fetchMastersGames(query) {
    return fetchMastersDatabase({ ...query, limits: MASTERS_GAME_LIST }).then((data) => data.games);
  }

  // PGN of one game from the Lichess or Masters database. `id` must be an 8-character
  // game id (the only shape either site issues), so it cannot change the URL's path.
  // Resolves with the PGN text.
  function fetchGamePgn({ source, id, token = '' }) {
    if (!/^[A-Za-z0-9]{8}$/.test(id)) return Promise.reject(new LichessError('invalid game id'));
    const url = source === 'masters'
      ? `${MASTERS_URL}/pgn/${id}`
      : `https://lichess.org/game/export/${id}`;
    return enqueue(async () => {
      if (token) assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, { headers: token ? authHeaders(token) : {} });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 404) throw new LichessError('game not found');
      if (response.status === 401 || response.status === 403) throw new LichessError('Lichess rejected the API token');
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      return response.text();
    });
  }

  function fetchTablebase(input) {
    const fen = typeof input === 'string' ? input : input?.fen;
    if (!fen) throw new LichessError('a FEN is required');
    if (tablebaseCache.has(fen)) return Promise.resolve(tablebaseCache.get(fen));
    const url = `${TABLEBASE_URL}?${new URLSearchParams({ fen })}`;
    return enqueue(async () => {
      if (tablebaseCache.has(fen)) return tablebaseCache.get(fen);
      let response;
      try {
        response = await fetch(url);
      } catch {
        throw new LichessError('network error');
      }
      if (response.status === 429) {
        cooldownUntil = now() + RATE_LIMIT_COOLDOWN_MS;
        throw new LichessError('rate limited, try again later');
      }
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      const data = await response.json();
      if (tablebaseCache.size >= cacheLimit) tablebaseCache.delete(tablebaseCache.keys().next().value);
      tablebaseCache.set(fen, data);
      return data;
    });
  }

  // Starts a game against the Lichess AI, with no clock (an unlimited game). The game
  // is played on lichess.org. Resolves with the 8-character game id. Needs a token with
  // the challenge:write, bot:play and board:play scopes. `fen` is the starting position;
  // `color` is 'white' or 'black'; `level` is 1 to 8.
  function createAiChallenge({ token, level, color, fen }) {
    const url = 'https://lichess.org/api/challenge/ai';
    const body = new URLSearchParams({ level: String(level), color, fen });
    return enqueue(async () => {
      if (!token) throw new LichessError('a Lichess API token is required');
      assertTokenOrigin(url);
      let response;
      try {
        response = await fetch(url, {
          method: 'POST',
          headers: { ...authHeaders(token), 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
      } catch {
        throw new LichessError('network error, try again');
      }
      if (response.status === 400) throw new LichessError('Lichess did not accept this position');
      if (response.status === 401) throw new LichessError('Lichess rejected the API token');
      if (response.status === 403) throw new LichessError('Lichess did not allow a game with this API token');
      if (response.status === 429) throw new LichessError('rate limited, try again later');
      if (!response.ok) throw new LichessError('Lichess is not responding right now, try again later');
      const data = await response.json();
      if (!data || !/^[A-Za-z0-9]{8}$/.test(String(data.id ?? ''))) throw new LichessError('invalid response from Lichess');
      return data.id;
    });
  }

  return {
    getExplorer,
    createAiChallenge,
    validateLichessToken,
    fetchLichessAccount,
    fetchLichessGames,
    fetchPlayerSuggestions,
    fetchLichessRatings,
    fetchPeerDatabase,
    fetchMastersDatabase,
    fetchPeerGames,
    fetchMastersGames,
    fetchGamePgn,
    fetchTablebase,
  };
}

// The default client used by the app. It reads the global fetch and clock on each
// call, so stubs installed after this module loads still take effect.
export const lichess = createLichessClient({
  fetch: (...args) => globalThis.fetch(...args),
  now: () => Date.now(),
});

export const {
  createAiChallenge,
  validateLichessToken,
  fetchLichessAccount,
  fetchLichessGames,
  fetchPlayerSuggestions,
  fetchLichessRatings,
  fetchPeerDatabase,
  fetchMastersDatabase,
  fetchPeerGames,
  fetchMastersGames,
  fetchGamePgn,
  fetchTablebase,
} = lichess;

export function isTablebaseAvailable(data) {
  return Boolean(data && Array.isArray(data.moves) && data.category && data.category !== 'unknown');
}

export function tablebasePositionScore(data) {
  if (!isTablebaseAvailable(data)) return null;
  const category = data.category;
  if (category === 'draw' || category === 'insufficient_material') {
    return { cp: 0 };
  }
  if (category === 'win') {
    return { mate: data.dtm != null ? data.dtm : 1 };
  }
  if (category === 'loss') {
    return { mate: data.dtm != null ? data.dtm : -1 };
  }
  return null;
}

export function tablebaseMoveScore(entry) {
  if (!entry) return null;
  const category = entry.category;
  if (category === 'unknown') return null;
  if (category === 'draw' || category === 'insufficient_material' || entry.insufficient_material) {
    return { cp: 0 };
  }
  if (category === 'win') {
    const distance = entry.dtm != null ? Math.abs(entry.dtm) + 1 : 1;
    return { mate: -distance };
  }
  if (category === 'loss') {
    const distance = entry.dtm != null ? Math.abs(entry.dtm) + 1 : 1;
    return { mate: distance };
  }
  if (entry.checkmate) {
    return { mate: -1 };
  }
  if (entry.stalemate) {
    return { cp: 0 };
  }
  return null;
}
