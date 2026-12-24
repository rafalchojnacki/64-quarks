import { KEY_PREFIX, getJSON, getString, setJSON, setString } from '../storage.js';

export const LINE_COUNTS = [1, 2, 3, 4, 5, 6];

// Keys are stored in saved settings, so they stay the same when labels change.
// nodes is the Stockfish node budget for one search.
export const QUALITY_LEVELS = {
  fast: { label: 'Lower', nodes: 500_000 },
  standard: { label: 'Balanced', nodes: 1_000_000 },
  deep: { label: 'Higher', nodes: 10_000_000 },
};

// Maia3 strength levels: 600 to 2600 in steps of 100.
export const RATINGS = Array.from({ length: 21 }, (_, i) => 600 + i * 100);

// Which play-rate lines are shown in the squashed Peers/Masters column.
// 'off' hides the play-rate column entirely.
export const PLAY_RATE_VIEWS = [
  { value: 'off', label: 'Off' },
  { value: 'masters', label: 'Masters' },
  { value: 'peers', label: 'Peers' },
  { value: 'both', label: 'Both' },
];



// Which WDL is shown in the Chances column.
export const CHANCES_VIEWS = [
  { value: 'off', label: 'Off' },
  { value: 'engine', label: 'Engine' },
  { value: 'peers', label: 'Peer' },
];

// token is an optional Lichess API token. Empty means anonymous access. It is kept
// in memory with the other settings but stored under its own key (TOKEN_KEY), not
// in the preferences blob.

export const DEFAULT_SETTINGS = { lines: 3, quality: 'standard', rating: 'auto', playRateView: 'both', chancesView: 'peers', preview: false, token: '', lichessUsername: '', explorerScores: true, lichessRatings: null, showEngineArrows: false, showContinuation: true };

const STORAGE_KEY = `${KEY_PREFIX}eval`;
const TOKEN_KEY = `${KEY_PREFIX}lichessToken`;

// Reads the preferences blob and the token. Blobs written before the token had its
// own key carry a token field: it is moved to TOKEN_KEY once and dropped from the blob.
export function loadSettings() {
  const stored = getJSON(STORAGE_KEY, null);
  const source = stored && typeof stored === 'object' ? stored : {};
  const legacyToken = typeof source.token === 'string' ? source.token.trim() : '';
  if (legacyToken && !getString(TOKEN_KEY, '').trim()) setString(TOKEN_KEY, legacyToken);
  const settings = normalizeSettings({ ...source, token: getString(TOKEN_KEY, '') });
  if (legacyToken) saveSettings(settings);
  return settings;
}

// Writes the token under TOKEN_KEY and everything else under STORAGE_KEY. The token
// is never part of the preferences blob.
export function saveSettings(settings) {
  const { token, ...preferences } = normalizeSettings(settings);
  setJSON(STORAGE_KEY, preferences);
  setString(TOKEN_KEY, token);
}

// Falls back to defaults for any missing or out-of-range value.
export function normalizeSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  const lines = Number(source.lines);
  const rating = Number(source.rating);
  const playRateView = source.playRateView ?? source.probView;
  const chancesView = source.chancesView ?? source.resultsView;
  const lichessRatings = source.lichessRatings;
  return {
    lines: LINE_COUNTS.includes(lines) ? lines : DEFAULT_SETTINGS.lines,
    quality: Object.hasOwn(QUALITY_LEVELS, source.quality) ? source.quality : DEFAULT_SETTINGS.quality,
    rating: source.rating === 'auto' || RATINGS.includes(rating) ? source.rating : DEFAULT_SETTINGS.rating,
    playRateView: PLAY_RATE_VIEWS.some((view) => view.value === playRateView) ? playRateView : DEFAULT_SETTINGS.playRateView,
    chancesView: CHANCES_VIEWS.some((view) => view.value === chancesView) ? chancesView : DEFAULT_SETTINGS.chancesView,
    preview: source.preview === true,
    token: typeof source.token === 'string' ? source.token.trim() : DEFAULT_SETTINGS.token,
    lichessUsername: typeof source.lichessUsername === 'string' ? source.lichessUsername.trim() : DEFAULT_SETTINGS.lichessUsername,
    explorerScores: typeof source.explorerScores === 'boolean' ? source.explorerScores : DEFAULT_SETTINGS.explorerScores,
    lichessRatings: lichessRatings && typeof lichessRatings === 'object' ? lichessRatings : DEFAULT_SETTINGS.lichessRatings,
    showEngineArrows: source.showEngineArrows === true,
    showContinuation: source.showContinuation !== false,
  };
}
