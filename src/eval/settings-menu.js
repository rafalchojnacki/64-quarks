import { createDropdown, el, positionPopover, segmentedGroup } from '../ui.js';
import {
  LichessError,
  validateLichessToken,
  fetchLichessAccount,
  fetchLichessRatings,
} from './lichess.js';
import {
  LINE_COUNTS,
  PLAY_RATE_VIEWS,
  QUALITY_LEVELS,
  CHANCES_VIEWS,
  RATINGS,
} from './settings.js';

// Rating choices of the peer-rating dropdown: Auto first, then the fixed ratings.
export function ratingChoices() {
  return ['auto', ...RATINGS].map((rating) => ({
    rating,
    value: String(rating),
    label: ratingLabel(rating),
  }));
}

// Text of the rating button and list rows.
export function ratingLabel(rating) {
  return rating === 'auto' ? 'Auto' : String(rating);
}

// Apply is enabled only after the input differs from the stored token; Clear is
// enabled only when a token is stored.
export function tokenButtonsState(inputValue, storedToken) {
  return {
    checkDisabled: inputValue.trim() === storedToken,
    clearDisabled: !storedToken,
  };
}

// Name shown for the Lichess account: the username, or a placeholder when only a token is stored.
export function lichessAccountLabel(settings) {
  return settings.lichessUsername || (settings.token ? 'connected' : 'not connected');
}

// Text of the connect/disconnect toggle. formOpen is true while the token form is shown.
export function linkButtonText(username, formOpen) {
  if (formOpen) return '[hide]';
  return username ? '[disconnect]' : '[connect]';
}

// Message to show for an error from a Lichess account request, or null when the
// error is not a Lichess error (those are only logged).
export function accountErrorMessage(error) {
  return error instanceof LichessError ? error.message : null;
}

// Settings menu of the evaluation panel: segmented option groups, the peer-rating
// dropdown, the display checkboxes and the Lichess token/account block. Changes go
// through updateSettings(patch), which the panel owns.
export function createSettingsMenu({ elements: { doc = document } = {}, getSettings, updateSettings }) {
  const settingsBtn = doc.getElementById('eval-settings-btn');
  const settingsMenu = doc.getElementById('eval-settings');
  const ratingBtn = doc.getElementById('eval-rating-btn');
  const ratingLabelEl = doc.getElementById('eval-rating-label');
  const ratingList = doc.getElementById('eval-rating-list');
  const previewInput = doc.getElementById('eval-preview');
  const engineArrowsInput = doc.getElementById('eval-engine-arrows');
  const continuationInput = doc.getElementById('eval-continuation-moves');
  const explorerScoresInput = doc.getElementById('explorer-scores');
  const tokenInput = doc.getElementById('eval-token');
  const tokenCheck = doc.getElementById('eval-token-check');
  const tokenClear = doc.getElementById('eval-token-clear');
  const tokenStatus = doc.getElementById('eval-token-status');
  const lichessName = doc.getElementById('lichess-account-name');
  const lichessIcon = doc.getElementById('lichess-account-icon');
  const lichessConnectedDisplay = doc.getElementById('lichess-connected-display');
  const lichessModalName = doc.getElementById('lichess-modal-name');
  const lichessUnlinkLink = doc.getElementById('lichess-unlink-link');
  const lichessLinkForm = doc.getElementById('lichess-link-form');
  const lichessLinkBtn = doc.getElementById('lichess-link-btn');

  const linesGroup = segmentedGroup(
    doc.getElementById('eval-lines'),
    LINE_COUNTS.map((count) => ({ value: count, label: String(count) })),
    (value) => updateSettings({ lines: value }),
  );
  const qualityGroup = segmentedGroup(
    doc.getElementById('eval-quality'),
    Object.entries(QUALITY_LEVELS).map(([key, level]) => ({ value: key, label: level.label })),
    (value) => updateSettings({ quality: value }),
  );
  const playRateViewGroup = segmentedGroup(
    doc.getElementById('eval-prob-view'),
    PLAY_RATE_VIEWS.map((view) => ({ value: view.value, label: view.label })),
    (value) => updateSettings({ playRateView: value }),
  );
  const chancesViewGroup = segmentedGroup(
    doc.getElementById('eval-chances-view'),
    CHANCES_VIEWS.map((view) => ({ value: view.value, label: view.label })),
    (value) => updateSettings({ chancesView: value }),
  );

  const ratingItems = ratingChoices().map(({ rating, value, label }) => {
    const item = el('li', 'eval-dd-item', label);
    item.setAttribute('role', 'option');
    item.dataset.value = value;
    item.addEventListener('click', () => {
      ratingDropdown.close();
      updateSettings({ rating });
    });
    ratingList.append(item);
    return item;
  });

  function isOpen() {
    return Boolean(settingsMenu) && !settingsMenu.hidden;
  }

  function closeSettingsMenu() {
    if (!settingsMenu) return;
    settingsMenu.hidden = true;
    if (settingsBtn) settingsBtn.setAttribute('aria-expanded', 'false');
  }

  function toggleSettingsMenu() {
    if (!settingsMenu) return;
    if (settingsMenu.hidden) {
      if (settingsBtn) positionPopover(settingsMenu, settingsBtn);
      settingsMenu.hidden = false;
      if (settingsBtn) settingsBtn.setAttribute('aria-expanded', 'true');
    } else {
      closeSettingsMenu();
    }
  }

  // kind: 'pending' | 'ok' | 'error' | null (no message).
  function setTokenStatus(kind, message = '') {
    tokenStatus.textContent = message;
    tokenStatus.dataset.kind = kind ?? '';
  }

  function updateTokenButtons() {
    const { checkDisabled, clearDisabled } = tokenButtonsState(tokenInput.value, getSettings().token);
    tokenCheck.disabled = checkDisabled;
    if (tokenClear) tokenClear.disabled = clearDisabled;
  }

  function toggleLichessForm(force) {
    if (!lichessLinkForm) return;
    const open = force === undefined ? lichessLinkForm.hidden : force;
    lichessLinkForm.hidden = !open;
    if (lichessLinkBtn) {
      lichessLinkBtn.textContent = linkButtonText(getSettings().lichessUsername, open);
    }
  }

  // Shows a Lichess error in the token status. Other errors are logged only.
  function reportAccountError(error) {
    const message = accountErrorMessage(error);
    if (message !== null) {
      setTokenStatus('error', message);
    } else {
      console.warn('Loading the Lichess account failed', error);
    }
  }

  // Validates the typed token with Lichess and applies it only if it is accepted.
  // An empty field removes the token, which needs no check.
  async function checkToken() {
    const token = tokenInput.value.trim();
    if (!token) {
      setTokenStatus(null);
      updateSettings({ token: '', lichessUsername: '', lichessRatings: null });
      return;
    }
    tokenCheck.disabled = true;
    tokenCheck.classList.add('is-loading');
    try {
      await validateLichessToken(token);
    } catch (error) {
      setTokenStatus('error', error.message);
      return;
    } finally {
      tokenCheck.classList.remove('is-loading');
      updateTokenButtons();
    }
    // Fetch the account behind the token so the connected username can be shown.
    let username = '';
    try {
      username = await fetchLichessAccount(token);
    } catch (error) {
      setTokenStatus('error', error.message);
      // Keep the token but without a resolved username.
      updateSettings({ token, lichessUsername: '' });
      sync();
      return;
    }
    let ratings = null;
    try {
      ratings = await fetchLichessRatings(token);
    } catch {
      ratings = null;
    }
    setTokenStatus('ok', `Connected as ${username}`);
    toggleLichessForm(false);
    updateSettings({ token, lichessUsername: username, lichessRatings: ratings });
  }

  // Removes the stored token without validating.
  function clearToken() {
    tokenInput.value = '';
    setTokenStatus(null);
    toggleLichessForm(false);
    updateSettings({ token: '', lichessUsername: '', lichessRatings: null });
  }

  // Re-selects every control to match the stored settings.
  function sync() {
    const settings = getSettings();
    linesGroup.setValue(settings.lines);
    qualityGroup.setValue(settings.quality);
    playRateViewGroup.setValue(settings.playRateView);
    chancesViewGroup.setValue(settings.chancesView);
    previewInput.checked = settings.preview;
    if (continuationInput) {
      continuationInput.checked = settings.showContinuation;
      continuationInput.closest('.settings-item')?.setAttribute('aria-checked', String(settings.showContinuation));
    }
    if (engineArrowsInput) {
      engineArrowsInput.checked = settings.showEngineArrows;
      engineArrowsInput.closest('.settings-item')?.setAttribute('aria-checked', String(settings.showEngineArrows));
    }
    if (explorerScoresInput) explorerScoresInput.checked = settings.explorerScores;
    tokenInput.value = settings.token;
    tokenInput.placeholder = settings.token ? '' : 'Not set';
    updateTokenButtons();
    if (lichessName) {
      lichessName.textContent = lichessAccountLabel(settings);
      lichessName.classList.toggle('is-connected', Boolean(settings.token));
    }
    if (lichessConnectedDisplay) {
      lichessConnectedDisplay.hidden = !settings.lichessUsername;
    }
    if (lichessModalName) {
      lichessModalName.textContent = settings.lichessUsername || '';
    }
    if (lichessLinkForm) {
      lichessLinkForm.hidden = Boolean(settings.lichessUsername);
    }
    if (tokenCheck) tokenCheck.hidden = Boolean(settings.lichessUsername);
    if (tokenClear) tokenClear.hidden = !settings.lichessUsername;
    if (tokenInput) tokenInput.disabled = Boolean(settings.lichessUsername);
    if (lichessIcon) {
      lichessIcon.querySelector('svg')?.classList.toggle('is-dim', !settings.lichessUsername);
    }
    if (lichessName) {
      lichessName.classList.toggle('is-dim', !settings.lichessUsername);
    }
    if (lichessLinkBtn && lichessLinkForm?.hidden) {
      lichessLinkBtn.textContent = linkButtonText(settings.lichessUsername, false);
    }
    ratingLabelEl.textContent = ratingLabel(settings.rating);
    ratingItems.forEach((item) => {
      const selected = item.dataset.value === String(settings.rating);
      item.setAttribute('aria-selected', String(selected));
      item.classList.toggle('selected', selected);
    });
  }

  const ratingDropdown = createDropdown({
    button: ratingBtn,
    menu: ratingList,
    container: ratingBtn.parentElement,
    onOpen: () => {
      ratingItems.find((item) => item.dataset.value === String(getSettings().rating))?.scrollIntoView({ block: 'nearest' });
    },
  });

  function bind() {
    previewInput.addEventListener('change', () => updateSettings({ preview: previewInput.checked }));
    engineArrowsInput?.addEventListener('change', () => updateSettings({ showEngineArrows: engineArrowsInput.checked }));
    continuationInput?.addEventListener('change', () => updateSettings({ showContinuation: continuationInput.checked }));
    explorerScoresInput?.addEventListener('change', () => updateSettings({ explorerScores: explorerScoresInput.checked }));
    // The token is applied only after Check validates it (see checkToken).
    tokenCheck?.addEventListener('click', (event) => { event.preventDefault(); checkToken(); });
    tokenClear?.addEventListener('click', (event) => { event.preventDefault(); clearToken(); });
    tokenInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        checkToken();
      }
    });
    tokenInput.addEventListener('input', () => {
      setTokenStatus(null);
      updateTokenButtons();
    });

    if (lichessUnlinkLink) {
      lichessUnlinkLink.addEventListener('click', (event) => { event.preventDefault(); clearToken(); });
    }

    if (lichessLinkBtn) {
      lichessLinkBtn.addEventListener('click', (event) => {
        event.preventDefault();
        if (lichessLinkForm && !lichessLinkForm.hidden) {
          toggleLichessForm(false);
        } else if (getSettings().lichessUsername) {
          clearToken();
        } else {
          toggleLichessForm(true);
        }
      });
    }
    if (settingsBtn) {
      settingsBtn.addEventListener('click', () => toggleSettingsMenu());
      window.addEventListener('resize', () => {
        if (settingsMenu && !settingsMenu.hidden) positionPopover(settingsMenu, settingsBtn);
      });
    }

    doc.addEventListener('click', (event) => {
      if (
        settingsMenu &&
        !settingsMenu.hidden &&
        !settingsMenu.contains(event.target) &&
        (!settingsBtn || !settingsBtn.contains(event.target))
      ) {
        closeSettingsMenu();
      }
    });
  }

  sync();
  bind();

  return {
    // Starts the network work for the linked Lichess account (username and ratings
    // when missing). Call once after construction.
    init() {
      const settings = getSettings();
      if (settings.token) {
        if (!settings.lichessUsername) {
          fetchLichessAccount(settings.token)
            .then((username) => updateSettings({ lichessUsername: username }))
            .catch((error) => reportAccountError(error));
        }
        if (!settings.lichessRatings) {
          fetchLichessRatings(settings.token)
            .then((ratings) => updateSettings({ lichessRatings: ratings }))
            .catch((error) => reportAccountError(error));
        }
      }
    },
    sync,
    isOpen,
    // Mirrors the open state on the settings button for assistive technology.
    syncButtonState() {
      settingsBtn?.setAttribute('aria-pressed', String(isOpen()));
    },
  };
}
