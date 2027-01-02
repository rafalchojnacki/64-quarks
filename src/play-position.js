// Play-against-computer options: the platforms, the difficulty lists, the stored choice,
// and the Maia link for a position. Pure: no DOM, no network.
// The Lichess game itself is created by eval/lichess.js (createAiChallenge).

// The platform cards, in display order. Descriptions name the service each one plays on.
export const PLAY_PLATFORMS = [
  {
    value: 'maia',
    title: 'Human-like bot',
    description: 'Maia3 on maiachess.com. Plays like a human at the rating you choose.',
  },
  {
    value: 'lichess',
    title: 'Chess Engine',
    description: 'Stockfish on lichess.org. Needs your Lichess token.',
  },
];

export const PLAY_SIDES = [
  { value: 'white', label: 'White' },
  { value: 'black', label: 'Black' },
];

// Lichess AI strength used for every game: the strongest level (1 to 8 is the range the
// challenge API takes). There is no choice on Lichess.
export const LICHESS_PLAY_LEVEL = 8;

// Maia3 ratings the maiachess.com play page offers, in its order.
export const MAIA_PLAY_RATINGS = [600, 800, 1000, 1100, 1200, 1300, 1400, 1500, 1600, 1700, 1800, 1900, 2000, 2200, 2400, 2600];

export const MAIA_PLAY_URL = 'https://www.maiachess.com/play/maia';

export const DEFAULT_PLAY_PREFS = {
  platform: 'lichess',
  maiaRating: MAIA_PLAY_RATINGS[3],
};

// The stored choice, with anything unknown or malformed replaced by its default.
export function normalizePlayPrefs(value) {
  const source = value && typeof value === 'object' ? value : {};
  const platform = PLAY_PLATFORMS.some((option) => option.value === source.platform)
    ? source.platform
    : DEFAULT_PLAY_PREFS.platform;
  const maiaRating = MAIA_PLAY_RATINGS.includes(source.maiaRating)
    ? source.maiaRating
    : DEFAULT_PLAY_PREFS.maiaRating;
  return { platform, maiaRating };
}

// Address of the Maia play page for a game from `fen`. The parameters follow the
// page's own links: an unlimited game with no hand-and-brain mode, practice on.
// Throws on a side or rating the page does not offer.
export function maiaPlayUrl({ fen, side, rating, simulateMaiaTime }) {
  if (!PLAY_SIDES.some((option) => option.value === side)) throw new Error(`unknown side ${side}`);
  if (!MAIA_PLAY_RATINGS.includes(rating)) throw new Error(`unknown Maia rating ${rating}`);
  const params = new URLSearchParams({
    playType: 'againstMaia',
    player: side,
    maiaVersion: `maia_kdd_${rating}`,
    timeControl: 'unlimited',
    isBrain: 'false',
    sampleMoves: 'true',
    simulateMaiaTime: String(Boolean(simulateMaiaTime)),
    startFen: fen,
    practice: 'true',
  });
  return `${MAIA_PLAY_URL}?${params}`;
}

// Page of a game on Lichess, given the 8-character id the challenge API returns.
export function lichessGameUrl(id) {
  if (!/^[A-Za-z0-9]{8}$/.test(id)) throw new Error('invalid Lichess game id');
  return `https://lichess.org/${id}`;
}
