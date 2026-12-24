// @vitest-environment jsdom
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import { createDialog, createDropdown } from '../src/ui.js';

function keydown(target, key, init = {}) {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
}

describe('createDialog', () => {
  let trigger;
  let root;

  beforeEach(() => {
    document.body.innerHTML = `
      <button id="trigger" type="button">Open</button>
      <div id="dialog" role="dialog" aria-modal="true" hidden>
        <button id="first" type="button">First</button>
        <button id="second" type="button">Second</button>
      </div>`;
    trigger = document.getElementById('trigger');
    root = document.getElementById('dialog');
    trigger.focus();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('toggles the hidden attribute on open and close', () => {
    const dialog = createDialog({ root });
    expect(dialog.isOpen()).toBe(false);
    dialog.open();
    expect(root.hidden).toBe(false);
    expect(dialog.isOpen()).toBe(true);
    dialog.close();
    expect(root.hidden).toBe(true);
    expect(dialog.isOpen()).toBe(false);
  });

  it('moves focus into the dialog on open, using initialFocus when given', () => {
    createDialog({ root }).open();
    expect(document.activeElement.id).toBe('first');

    const second = document.getElementById('second');
    const dialog = createDialog({ root, initialFocus: () => second });
    dialog.close();
    dialog.open();
    expect(document.activeElement).toBe(second);
  });

  it('closes on Escape', () => {
    const dialog = createDialog({ root });
    dialog.open();
    keydown(document.getElementById('first'), 'Escape');
    expect(dialog.isOpen()).toBe(false);
    expect(root.hidden).toBe(true);
  });

  it('restores focus to the previously focused element on close', () => {
    const dialog = createDialog({ root });
    dialog.open();
    dialog.close();
    expect(document.activeElement).toBe(trigger);
  });

  it('calls onOpen and onClose once per transition', () => {
    const calls = [];
    const dialog = createDialog({
      root,
      onOpen: () => calls.push('open'),
      onClose: () => calls.push('close'),
    });
    dialog.open();
    dialog.open();
    dialog.close();
    dialog.close();
    expect(calls).toEqual(['open', 'close']);
  });

  it('cycles Tab within the dialog', () => {
    const dialog = createDialog({ root });
    dialog.open();
    const first = document.getElementById('first');
    const second = document.getElementById('second');
    second.focus();
    keydown(second, 'Tab');
    expect(document.activeElement).toBe(first);
    keydown(first, 'Tab', { shiftKey: true });
    expect(document.activeElement).toBe(second);
    dialog.close();
  });
});

describe('createDropdown', () => {
  let button;
  let menu;

  beforeEach(() => {
    document.body.innerHTML = `
      <div id="wrap">
        <button id="dd" type="button">Pick</button>
        <ul id="menu" role="listbox" hidden><li id="item">One</li></ul>
      </div>
      <button id="outside" type="button">Elsewhere</button>`;
    button = document.getElementById('dd');
    menu = document.getElementById('menu');
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('keeps aria-expanded and aria-haspopup in sync with the menu', () => {
    const dropdown = createDropdown({ button, menu });
    expect(button.getAttribute('aria-haspopup')).toBe('listbox');
    expect(button.getAttribute('aria-expanded')).toBe('false');

    button.click();
    expect(menu.hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');

    button.click();
    expect(menu.hidden).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    dropdown.destroy();
  });

  it('closes on Escape and on outside clicks', () => {
    const dropdown = createDropdown({ button, menu });
    dropdown.open();
    keydown(button, 'Escape');
    expect(dropdown.isOpen()).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');

    dropdown.open();
    document.getElementById('item').click();
    expect(dropdown.isOpen()).toBe(true);

    document.getElementById('outside').click();
    expect(dropdown.isOpen()).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    dropdown.destroy();
  });

  it('stops listening to outside clicks after destroy()', () => {
    const dropdown = createDropdown({ button, menu });
    dropdown.destroy();
    dropdown.open();
    document.getElementById('outside').click();
    expect(dropdown.isOpen()).toBe(true);
  });
});
