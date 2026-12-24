import { describe, expect, it } from 'vitest';
import { digitIndexFromEvent, isEditableTarget } from '../src/shortcuts.js';

describe('isEditableTarget', () => {
  it('is true for text fields and contenteditable elements', () => {
    expect(isEditableTarget({ tagName: 'INPUT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'TEXTAREA' })).toBe(true);
    expect(isEditableTarget({ tagName: 'SELECT' })).toBe(true);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: true })).toBe(true);
  });

  it('is false for other elements, missing targets and non-element objects', () => {
    expect(isEditableTarget({ tagName: 'BUTTON' })).toBe(false);
    expect(isEditableTarget({ tagName: 'DIV', isContentEditable: false })).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
    expect(isEditableTarget(undefined)).toBe(false);
    expect(isEditableTarget({})).toBe(false);
  });
});

describe('digitIndexFromEvent', () => {
  it('maps Digit1-Digit8 and Numpad1-Numpad8 to 0-7', () => {
    expect(digitIndexFromEvent({ code: 'Digit1' })).toBe(0);
    expect(digitIndexFromEvent({ code: 'Digit8' })).toBe(7);
    expect(digitIndexFromEvent({ code: 'Numpad3' })).toBe(2);
  });

  it('returns null for digits outside 1-8 and for other keys', () => {
    expect(digitIndexFromEvent({ code: 'Digit9' })).toBeNull();
    expect(digitIndexFromEvent({ code: 'Digit0' })).toBeNull();
    expect(digitIndexFromEvent({ code: 'KeyA' })).toBeNull();
    expect(digitIndexFromEvent({})).toBeNull();
  });
});
