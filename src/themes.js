// Appearance: the colour theme (walnut, navy, ...) and the piece set. Both are applied to the
// document root and saved through storage.js. The inline script in index.html applies the saved
// theme before modules load and repeats THEMES and LEGACY_THEME_NAMES, so keep them in sync.
import { KEY_PREFIX, getString, setString } from './storage.js';

export const THEMES = ['walnut', 'navy', 'graphite', 'birch', 'paper'];
export const DEFAULT_THEME = 'walnut';
// Names saved by older versions, mapped to the theme that replaced them.
export const LEGACY_THEME_NAMES = {
  blue: 'navy',
  modern: 'navy',
  classic: 'walnut',
  brown: 'walnut',
  wood: 'walnut',
  gray: 'graphite',
  mono: 'graphite',
  light: 'birch',
};

export const PIECE_SETS = ['staunty', 'maestro', 'cburnett'];
export const DEFAULT_PIECE_SET = 'staunty';
export const PIECE_ABBREVS = ['wP', 'wN', 'wB', 'wR', 'wQ', 'wK', 'bP', 'bN', 'bB', 'bR', 'bQ', 'bK'];

// Any stored value becomes a known theme: legacy names are mapped, anything else falls back to the default.
export function normalizeTheme(name) {
  const mapped = Object.hasOwn(LEGACY_THEME_NAMES, name) ? LEGACY_THEME_NAMES[name] : name;
  return THEMES.includes(mapped) ? mapped : DEFAULT_THEME;
}

export function normalizePieceSet(set) {
  return PIECE_SETS.includes(set) ? set : DEFAULT_PIECE_SET;
}

// elements: { themeButtons, pieceButtons } (NodeLists or arrays; missing ones are skipped).
// root: the element that receives data-theme / data-pieces and the --piece-* custom properties.
// baseUrl: the Vite base URL, used for the piece SVG paths.
// Saved values are read and applied when the factory runs.
export function createThemes({
  root = globalThis.document?.documentElement,
  elements = {},
  baseUrl = '/',
} = {}) {
  const themeButtons = elements.themeButtons ?? [];
  const pieceButtons = elements.pieceButtons ?? [];
  let pieceSet = DEFAULT_PIECE_SET;

  function applyTheme(theme) {
    root.dataset.theme = theme;
    setString(`${KEY_PREFIX}theme`, theme);
    themeButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.themeValue === theme));
    });
  }

  function applyPieces(set) {
    const normalized = normalizePieceSet(set);
    pieceSet = normalized;
    root.dataset.pieces = normalized;
    for (const abbrev of PIECE_ABBREVS) {
      root.style.setProperty(`--piece-${abbrev}`, `url('${baseUrl}piece/${normalized}/${abbrev}.svg')`);
    }
    setString(`${KEY_PREFIX}pieces`, normalized);
    pieceButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.pieceValue === normalized));
    });
  }

  applyTheme(normalizeTheme(getString(`${KEY_PREFIX}theme`, null)));
  themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.themeValue));
  });

  applyPieces(getString(`${KEY_PREFIX}pieces`, null) || DEFAULT_PIECE_SET);
  pieceButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyPieces(btn.dataset.pieceValue));
  });

  return {
    applyTheme,
    applyPieces,
    // The piece set currently applied, used for piece images in the promotion menu and board editor.
    getPieceSet: () => pieceSet,
  };
}
