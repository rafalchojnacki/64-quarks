// Play-against-computer dialog: pick a platform, the side and (for Maia) the rating, then play
// the current position on that platform in a new tab. Lichess games are created through
// the API with the saved token; Maia games are opened from a link. The last platform and
// difficulty are stored, so the dialog reopens with them (also in other tabs).

import { getJSON, KEY_PREFIX, setJSON } from './storage.js';
import { createDropdown, segmentedGroup } from './ui.js';
import { userFacingError } from './eval/shared.js';
import { DEFAULT_PIECE_SET } from './themes.js';
import {
  LICHESS_PLAY_LEVEL,
  lichessGameUrl,
  MAIA_PLAY_RATINGS,
  maiaPlayUrl,
  normalizePlayPrefs,
  PLAY_PLATFORMS,
  PLAY_SIDES,
} from './play-position.js';

export const PLAY_PREFS_KEY = `${KEY_PREFIX}playPosition`;

export const MSG_PLAY_TOKEN_MISSING = 'Playing on Lichess needs a Lichess token. Connect one in Settings, then try again.';
export const MSG_PLAY_LICHESS_FAILED = 'Starting a Lichess game failed. Check your connection and that the Lichess token has the challenge, bot and board permissions.';
export const MSG_PLAY_BLOCKED = 'The browser blocked the new tab. Allow pop-ups for this site and try again.';

// Icons for the platform cards. Static markup, drawn with currentColor.
const PLATFORM_ICONS = {
  maia: '<svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="2" /><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>',
  lichess: '<svg viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2" /><rect x="9.5" y="9.5" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg>',
};

// Opens `url` in a new tab without giving it access to this page. Returns null when the
// browser blocks the tab.
function defaultOpenWindow(url) {
  const win = window.open(url, '_blank');
  if (win) win.opener = null;
  return win;
}

// elements: dialog, close, button (the side-panel button), platform and side (segmented
//           containers), lichessNote (explanation shown for Lichess), maiaWrap,
//           maiaButton, maiaLabel and maiaList (Maia dropdown), error, start
// createDialog: the modal helper from ui.js
// getFen: current position; getToken: saved Lichess token ('' when none)
// createAiChallenge: eval/lichess.js, starts a Lichess game and resolves with its id
// getPieceSet: the piece set chosen in settings; baseUrl: the app's base URL (for the piece files)
export function createPlayDialog({
  elements,
  createDialog,
  getFen,
  getToken,
  createAiChallenge,
  getPieceSet = () => DEFAULT_PIECE_SET,
  baseUrl = '/',
  openWindow = defaultOpenWindow,
}) {
  const {
    button, dialog, close, platform, side, lichessNote, maiaWrap, maiaButton, maiaLabel, maiaList,
    error, start,
  } = elements;
  let prefs = normalizePlayPrefs(null);
  let chosenSide = 'white';
  let busy = false;

  function savePrefs() {
    setJSON(PLAY_PREFS_KEY, prefs);
  }

  function showError(message = '') {
    error.textContent = message;
    error.hidden = !message;
  }

  // Platform cards: an icon, the title and a description for each platform.
  const platformCards = PLAY_PLATFORMS.map(({ value, title, description }) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'play-card';
    card.dataset.value = value;
    card.setAttribute('aria-pressed', 'false');
    const icon = document.createElement('span');
    icon.className = 'play-card-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.innerHTML = PLATFORM_ICONS[value];
    const text = document.createElement('span');
    text.className = 'play-card-text';
    const titleEl = document.createElement('span');
    titleEl.className = 'play-card-title';
    titleEl.textContent = title;
    const descEl = document.createElement('span');
    descEl.className = 'play-card-desc';
    descEl.textContent = description;
    text.append(titleEl, descEl);
    card.append(icon, text);
    card.addEventListener('click', () => {
      prefs = { ...prefs, platform: value };
      savePrefs();
      render();
    });
    return card;
  });
  platform.replaceChildren(...platformCards);

  const sideGroup = segmentedGroup(side, PLAY_SIDES, (value) => {
    chosenSide = value;
    sideGroup.setValue(value);
  });
  // The side toggles show the king of the piece set chosen in settings, with the side's
  // name kept as the accessible label. Rebuilt on each open, so a new set shows at once.
  function renderSideIcons() {
    const set = getPieceSet();
    for (const option of side.querySelectorAll('button')) {
      const { value, label } = PLAY_SIDES.find((entry) => entry.value === option.dataset.value);
      const img = document.createElement('img');
      img.className = 'play-king';
      img.alt = '';
      img.src = `${baseUrl}piece/${set}/${value === 'white' ? 'w' : 'b'}K.svg`;
      option.replaceChildren(img);
      option.setAttribute('aria-label', label);
      option.title = label;
    }
  }

  // Maia difficulty: a dropdown in the same style as the evaluation panel's pickers.
  const maiaItems = MAIA_PLAY_RATINGS.map((value) => {
    const item = document.createElement('li');
    item.className = 'eval-dd-item';
    item.setAttribute('role', 'option');
    item.dataset.value = String(value);
    item.textContent = String(value);
    item.addEventListener('click', (event) => {
      event.stopPropagation();
      maiaDropdown.close();
      prefs = { ...prefs, maiaRating: value };
      savePrefs();
      renderMaia();
    });
    return item;
  });
  maiaList.replaceChildren(...maiaItems);
  const maiaDropdown = createDropdown({ button: maiaButton, menu: maiaList, container: maiaWrap });

  function renderMaia() {
    maiaLabel.textContent = String(prefs.maiaRating);
    maiaItems.forEach((item) => {
      const selected = Number(item.dataset.value) === prefs.maiaRating;
      item.classList.toggle('selected', selected);
      item.setAttribute('aria-selected', String(selected));
    });
  }

  // Shows the stored platform. The difficulty area holds the Maia dropdown, or for Lichess
  // the explanation. Both sit in one grid cell, so the dialog's height does not change.
  function render() {
    for (const card of platformCards) {
      card.setAttribute('aria-pressed', String(card.dataset.value === prefs.platform));
    }
    const isMaia = prefs.platform === 'maia';
    lichessNote.classList.toggle('is-inactive', isMaia);
    maiaWrap.classList.toggle('is-inactive', !isMaia);
    if (isMaia) renderMaia();
  }

  const modal = createDialog({
    root: dialog,
    initialFocus: () => platform.querySelector('button'),
    onOpen: () => button.setAttribute('aria-expanded', 'true'),
    onClose: () => {
      maiaDropdown.close();
      button.setAttribute('aria-expanded', 'false');
    },
  });

  // Reads the stored choice on every open, so a change made in another tab shows here.
  function openDialog() {
    prefs = normalizePlayPrefs(getJSON(PLAY_PREFS_KEY, null));
    chosenSide = 'white';
    sideGroup.setValue(chosenSide);
    renderSideIcons();
    showError();
    render();
    modal.open();
  }

  async function startGame() {
    if (busy) return;
    const fen = getFen();

    if (prefs.platform === 'maia') {
      const url = maiaPlayUrl({
        fen,
        side: chosenSide,
        rating: prefs.maiaRating,
        simulateMaiaTime: true,
      });
      if (!openWindow(url)) {
        showError(MSG_PLAY_BLOCKED);
        return;
      }
      modal.close();
      return;
    }

    const token = getToken();
    if (!token) {
      showError(MSG_PLAY_TOKEN_MISSING);
      return;
    }
    // The tab is opened before the request, while the click still allows it.
    const win = openWindow('about:blank');
    if (!win) {
      showError(MSG_PLAY_BLOCKED);
      return;
    }
    busy = true;
    start.disabled = true;
    showError();
    try {
      const id = await createAiChallenge({ token, level: LICHESS_PLAY_LEVEL, color: chosenSide, fen });
      win.location.href = lichessGameUrl(id);
      modal.close();
    } catch (err) {
      win.close();
      showError(userFacingError(MSG_PLAY_LICHESS_FAILED, err));
    } finally {
      busy = false;
      start.disabled = false;
    }
  }

  button.addEventListener('click', openDialog);
  close.addEventListener('click', () => modal.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) modal.close();
  });
  start.addEventListener('click', startGame);

  return { open: openDialog, close: () => modal.close() };
}
