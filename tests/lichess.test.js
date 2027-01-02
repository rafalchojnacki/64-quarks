import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_SPEEDS,
  assertTokenOrigin,
  createLichessClient,
  fetchLichessAccount,
  fetchLichessRatings,
  fetchPeerDatabase,
  LichessError,
  SPEEDS,
} from '../src/eval/lichess.js';

// Replaces globalThis.fetch with a stub that answers every call with `respond(url, init)`.
function stubFetch(respond) {
  const calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    calls.push({ url: String(url), init });
    return respond(String(url), init);
  }));
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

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

describe('token origin', () => {
  it('accepts Lichess origins', () => {
    expect(() => assertTokenOrigin('https://lichess.org/api/account')).not.toThrow();
    expect(() => assertTokenOrigin('https://explorer.lichess.org/masters?fen=x')).not.toThrow();
  });

  it('refuses other origins, including lookalike hosts', () => {
    for (const url of ['https://evil.example/api', 'https://lichess.org.evil.example/api', 'http://lichess.org/api/account', 'not a url']) {
      expect(() => assertTokenOrigin(url)).toThrow(LichessError);
    }
  });

  it('sends the token only to lichess.org for the account request', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify({ username: 'someone' }), { status: 200 }));
    await expect(fetchLichessAccount('tok-account')).resolves.toBe('someone');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://lichess.org/api/account');
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok-account');
  });

  it('sends the token to the explorer host for explorer requests', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify({ white: 1, draws: 0, black: 0, moves: [] }), { status: 200 }));
    await fetchPeerDatabase({ fen: '8/8/8/8/8/8/8/K6k w - - 0 1', rating: 1500, speed: 'blitz', token: 'tok-explorer' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.startsWith('https://explorer.lichess.org/lichess?')).toBe(true);
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok-explorer');
  });

  it('surfaces a rejected token as a LichessError', async () => {
    stubFetch(() => new Response('', { status: 401 }));
    await expect(fetchLichessRatings('bad')).rejects.toThrow(LichessError);
  });

  it('sets a cooldown after HTTP 429 in a fresh module instance', async () => {
    vi.resetModules();
    const lichess = await import('../src/eval/lichess.js');
    const calls = stubFetch(() => new Response('', { status: 429 }));
    const request = { fen: '8/8/8/8/8/8/8/K6k w - - 0 1', rating: 1500, speed: 'blitz', token: 'tok-429' };
    await expect(lichess.fetchPeerDatabase(request)).rejects.toThrow('rate limited');
    await expect(lichess.fetchPeerDatabase(request)).rejects.toThrow('rate limited');
    // The second call is refused by the cooldown without another request.
    expect(calls).toHaveLength(1);
  });
});

describe('fetchLichessGames', () => {
  it('asks for the games of one speed when perfType is given', async () => {
    const calls = stubFetch(() => new Response('', { status: 200 }));
    const client = createLichessClient();
    await client.fetchLichessGames('alice', 'tok-games', 10, { perfType: 'blitz' });
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/api/games/user/alice');
    expect(url.searchParams.get('perfType')).toBe('blitz');
    expect(url.searchParams.get('max')).toBe('10');
  });

  it('adds the rated, side and opponent filters when given', async () => {
    const calls = stubFetch(() => new Response('', { status: 200 }));
    const client = createLichessClient();
    await client.fetchLichessGames('alice', 'tok-games', 10, { rated: false, color: 'black', vs: 'bob' });
    const url = new URL(calls[0].url);
    expect(url.searchParams.get('rated')).toBe('false');
    expect(url.searchParams.get('color')).toBe('black');
    expect(url.searchParams.get('vs')).toBe('bob');
    expect(url.searchParams.has('perfType')).toBe(false);
  });

  it('sends no perfType filter when none is given', async () => {
    const calls = stubFetch(() => new Response('', { status: 200 }));
    const client = createLichessClient();
    await client.fetchLichessGames('alice', 'tok-games', 20);
    const url = new URL(calls[0].url);
    expect(url.searchParams.has('perfType')).toBe(false);
    expect(url.searchParams.has('rated')).toBe(false);
    expect(url.searchParams.has('color')).toBe(false);
    expect(url.searchParams.has('vs')).toBe(false);
    expect(url.searchParams.get('max')).toBe('20');
    expect(url.searchParams.get('clocks')).toBe('true');
  });
});

describe('fetchPlayerSuggestions', () => {
  it('asks for usernames that start with the term, in their preferred casing', async () => {
    const calls = stubFetch(() => new Response(JSON.stringify(['Magnus', 'MagnusFan']), { status: 200 }));
    const client = createLichessClient();
    const names = await client.fetchPlayerSuggestions('magn');
    const url = new URL(calls[0].url);
    expect(url.pathname).toBe('/api/player/autocomplete');
    expect(url.searchParams.get('term')).toBe('magn');
    expect(url.searchParams.get('names')).toBe('true');
    expect(calls[0].init.headers.Authorization).toBeUndefined();
    expect(names).toEqual(['Magnus', 'MagnusFan']);
  });

  it('sends the token only when one is given', async () => {
    const calls = stubFetch(() => new Response('[]', { status: 200 }));
    const client = createLichessClient();
    await client.fetchPlayerSuggestions('magn', 'tok-suggest');
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok-suggest');
  });

  it('reports a rate limit and a malformed response as LichessError', async () => {
    stubFetch(() => new Response('', { status: 429 }));
    await expect(createLichessClient().fetchPlayerSuggestions('magn')).rejects.toThrow(LichessError);

    stubFetch(() => new Response('{"not": "a list"}', { status: 200 }));
    await expect(createLichessClient().fetchPlayerSuggestions('magn')).rejects.toThrow('invalid response');
  });
});

describe('createLichessClient', () => {
  it('keeps the 429 cooldown inside the client and ends it when the clock passes it', async () => {
    let t = 1_000_000;
    const fakeFetch = vi.fn(async () => new Response('', { status: 429 }));
    const client = createLichessClient({ fetch: fakeFetch, now: () => t });
    const request = { fen: '8/8/8/8/8/8/8/K6k w - - 0 1', rating: 1500, speed: 'blitz', token: 'tok-client' };

    await expect(client.fetchPeerDatabase(request)).rejects.toThrow('rate limited');
    expect(fakeFetch).toHaveBeenCalledTimes(1);

    // Inside the 60 s cooldown no request is sent.
    t += 30_000;
    await expect(client.fetchPeerDatabase(request)).rejects.toThrow('rate limited');
    expect(fakeFetch).toHaveBeenCalledTimes(1);

    // After the cooldown the request goes out again.
    t += 31_000;
    await expect(client.fetchPeerDatabase(request)).rejects.toThrow('rate limited');
    expect(fakeFetch).toHaveBeenCalledTimes(2);
  });
});

describe('game list queries and game PGN', () => {
  const emptyExplorer = { white: 0, draws: 0, black: 0, moves: [], topGames: [], recentGames: [] };
  const fen = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq e3 0 1';

  it('asks for recent games only, without the move table, for Lichess', async () => {
    const calls = [];
    const client = createLichessClient({ fetch: async (url) => { calls.push(String(url)); return { ok: true, status: 200, json: async () => emptyExplorer }; } });
    const games = await client.fetchPeerGames({ fen, rating: 1500, speed: 'blitz', token: 't' });
    expect(calls[0]).toContain('recentGames=8');
    expect(calls[0]).toContain('topGames=0');
    expect(calls[0]).toContain('moves=0');
    expect(games).toEqual({ top: [], recent: [] });
  });

  it('asks Masters for its top 10 games', async () => {
    const calls = [];
    const client = createLichessClient({ fetch: async (url) => { calls.push(String(url)); return { ok: true, status: 200, json: async () => emptyExplorer }; } });
    await client.fetchMastersGames({ fen, token: '' });
    expect(calls[0]).toContain('topGames=10');
    expect(calls[0]).not.toContain('recentGames');
  });

  it('fetches a Lichess game PGN without a token and refuses a malformed id', async () => {
    const calls = [];
    const client = createLichessClient({ fetch: async (url, init) => { calls.push({ url: String(url), init }); return { ok: true, status: 200, text: async () => '1. e4 *' }; } });
    expect(await client.fetchGamePgn({ source: 'lichess', id: 'AbCd1234' })).toBe('1. e4 *');
    expect(calls[0].url).toBe('https://lichess.org/game/export/AbCd1234');
    expect(calls[0].init.headers).toEqual({});
    await expect(client.fetchGamePgn({ source: 'lichess', id: '../../x' })).rejects.toThrow(LichessError);
  });

  it('labels a rating group by its range', async () => {
    const { ratingGroupLabel } = await import('../src/eval/lichess.js');
    expect(ratingGroupLabel(2050)).toBe('2000-2199');
    expect(ratingGroupLabel(2600)).toBe('2500+');
  });
});

describe('createAiChallenge', () => {
  const FEN = 'r5k1/pBp2ppp/1b1p1q2/8/2P2n2/1PN5/PB1n2PP/4R2K w - - 0 19';

  // Responds with `status` and, when ok, the JSON body given.
  function challengeClient(status, body = {}) {
    const calls = [];
    const fetch = vi.fn(async (url, init) => {
      calls.push({ url: String(url), init });
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    });
    return { client: createLichessClient({ fetch }), calls };
  }

  it('posts an unlimited game from the position with the token and returns the game id', async () => {
    const { client, calls } = challengeClient(201, { id: 'AbCd1234' });
    const id = await client.createAiChallenge({ token: 'tok', level: 3, color: 'black', fen: FEN });
    expect(id).toBe('AbCd1234');
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://lichess.org/api/challenge/ai');
    expect(calls[0].init.method).toBe('POST');
    expect(calls[0].init.headers.Authorization).toBe('Bearer tok');
    expect(calls[0].init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
    const body = new URLSearchParams(calls[0].init.body);
    expect(Object.fromEntries(body)).toEqual({ level: '3', color: 'black', fen: FEN });
    expect(body.has('clock.limit')).toBe(false);
    expect(body.has('clock.increment')).toBe(false);
  });

  it('needs a token before sending anything', async () => {
    const { client, calls } = challengeClient(201, { id: 'AbCd1234' });
    await expect(client.createAiChallenge({ token: '', level: 1, color: 'white', fen: FEN })).rejects.toThrow(LichessError);
    expect(calls).toHaveLength(0);
  });

  it('reports a rejected token, a missing permission and a refused position as LichessError', async () => {
    await expect(challengeClient(401).client.createAiChallenge({ token: 't', level: 1, color: 'white', fen: FEN })).rejects.toThrow('rejected the API token');
    await expect(challengeClient(403).client.createAiChallenge({ token: 't', level: 1, color: 'white', fen: FEN })).rejects.toThrow('did not allow');
    await expect(challengeClient(400).client.createAiChallenge({ token: 't', level: 1, color: 'white', fen: FEN })).rejects.toThrow('did not accept this position');
  });

  it('rejects a response without a valid game id', async () => {
    const { client } = challengeClient(201, { id: '../x' });
    await expect(client.createAiChallenge({ token: 't', level: 1, color: 'white', fen: FEN })).rejects.toThrow('invalid response');
  });
});
