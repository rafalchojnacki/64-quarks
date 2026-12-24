// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  accountErrorMessage,
  createSettingsMenu,
  lichessAccountLabel,
  linkButtonText,
  ratingChoices,
  ratingLabel,
  tokenButtonsState,
} from '../src/eval/settings-menu.js';
import { LichessError } from '../src/eval/lichess.js';

describe('ratingChoices', () => {
  it('starts with Auto and lists the fixed ratings as strings', () => {
    const choices = ratingChoices();
    expect(choices[0]).toEqual({ rating: 'auto', value: 'auto', label: 'Auto' });
    expect(choices[1]).toMatchObject({ rating: 600, value: '600', label: '600' });
    expect(choices.length).toBe(22);
  });
});

describe('ratingLabel', () => {
  it('shows Auto for the automatic choice and the number otherwise', () => {
    expect(ratingLabel('auto')).toBe('Auto');
    expect(ratingLabel(1500)).toBe('1500');
  });
});

describe('tokenButtonsState', () => {
  it('enables Check only when the typed token differs from the stored one', () => {
    expect(tokenButtonsState('abc', 'abc').checkDisabled).toBe(true);
    expect(tokenButtonsState('  abc  ', 'abc').checkDisabled).toBe(true);
    expect(tokenButtonsState('abd', 'abc').checkDisabled).toBe(false);
  });

  it('enables Clear only when a token is stored', () => {
    expect(tokenButtonsState('', '').clearDisabled).toBe(true);
    expect(tokenButtonsState('', 'abc').clearDisabled).toBe(false);
  });
});

describe('lichessAccountLabel', () => {
  it('prefers the username, then a generic connected or not connected label', () => {
    expect(lichessAccountLabel({ token: 'x', lichessUsername: 'magnus' })).toBe('magnus');
    expect(lichessAccountLabel({ token: 'x', lichessUsername: '' })).toBe('connected');
    expect(lichessAccountLabel({ token: '', lichessUsername: '' })).toBe('not connected');
  });
});

describe('linkButtonText', () => {
  it('shows [hide] while the form is open and the action otherwise', () => {
    expect(linkButtonText('magnus', true)).toBe('[hide]');
    expect(linkButtonText('magnus', false)).toBe('[disconnect]');
    expect(linkButtonText('', false)).toBe('[connect]');
  });
});

describe('accountErrorMessage', () => {
  it('returns the message of a Lichess error and null for other errors', () => {
    expect(accountErrorMessage(new LichessError('Token rejected'))).toBe('Token rejected');
    expect(accountErrorMessage(new TypeError('boom'))).toBeNull();
  });
});

describe('createSettingsMenu', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <button id="eval-settings-btn" type="button">Settings</button>
      <div id="eval-settings" hidden></div>
      <div id="eval-lines"></div>
      <div id="eval-quality"></div>
      <div id="eval-prob-view"></div>
      <div id="eval-chances-view"></div>
      <button id="eval-rating-btn" type="button"><span id="eval-rating-label"></span></button>
      <ul id="eval-rating-list" role="listbox" hidden></ul>
      <input id="eval-preview" type="checkbox" />
      <input id="eval-token" type="text" />
      <button id="eval-token-check" type="button"></button>
      <button id="eval-token-clear" type="button"></button>
      <p id="eval-token-status"></p>`;
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('lists the rating choices and reports a picked rating through updateSettings', () => {
    const settings = { lines: 3, quality: 'standard', rating: 'auto', playRateView: 'both', chancesView: 'peers', preview: false, token: '', lichessUsername: '' };
    const updateSettings = vi.fn();
    const menu = createSettingsMenu({ elements: { doc: document }, getSettings: () => settings, updateSettings });
    const items = document.querySelectorAll('#eval-rating-list li');
    expect(items.length).toBe(22);
    expect(document.getElementById('eval-rating-label').textContent).toBe('Auto');
    items[1].click();
    expect(updateSettings).toHaveBeenCalledWith({ rating: 600 });
    expect(typeof menu.init).toBe('function');
    expect(menu.isOpen()).toBe(false);
  });
});
