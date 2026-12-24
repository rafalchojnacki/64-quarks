// Global keyboard shortcuts: one document keydown listener. It reads and changes app state only
// through the `actions` callbacks passed to createShortcuts, so it never touches main.js globals.
// Two-key chords (Alt+G then I for import, Alt+T then R/C/S/P/T for the timer) wait 800 ms for the second key.

const CHORD_TIMEOUT_MS = 800;
const DIGIT_CODE = /^(?:Digit|Numpad)([1-8])$/;
const TIMER_CHORD_ACTIONS = new Map([
  ['r', 'timerRestart'],
  ['c', 'timerReset'],
  ['s', 'timerStart'],
  ['p', 'timerPause'],
  ['t', 'timerTogglePanel'],
]);

// True when keys should go to the target instead of the shortcuts: text fields and contenteditable.
// Duck-typed (no instanceof HTMLElement) so it can be tested with plain objects.
export function isEditableTarget(target) {
  if (!target) return false;
  return Boolean(target.isContentEditable) || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName ?? '');
}

// Digit or numpad key 1-8 by physical key code (so it works with any keyboard layout). Returns 0-7, or null.
export function digitIndexFromEvent(event) {
  const match = DIGIT_CODE.exec(event.code || '');
  return match ? Number(match[1]) - 1 : null;
}

// A pending chord: arm() waits for the second key, clear() cancels it.
function createChord(setTimeoutFn, clearTimeoutFn) {
  let pending = false;
  let timeoutId = null;

  function clear() {
    pending = false;
    if (timeoutId !== null) {
      clearTimeoutFn(timeoutId);
      timeoutId = null;
    }
  }

  function arm() {
    if (timeoutId !== null) clearTimeoutFn(timeoutId);
    pending = true;
    timeoutId = setTimeoutFn(() => {
      pending = false;
      timeoutId = null;
    }, CHORD_TIMEOUT_MS);
  }

  return { isPending: () => pending, arm, clear };
}

// actions: {
//   isMoveMenuOpen(), closeMoveMenu(),
//   isPromotionPending(), cancelPromotion(),
//   openImport(), toggleEval(), flipBoard(),
//   applyMoveGlyph(index), applyPositionGlyph(index),        index 0-7
//   timerStart(), timerPause(), timerRestart(), timerReset(), timerTogglePanel(),
//   goParent(), goChild(), cycleMove(delta)                  delta -1 or 1
// }
// doc, setTimeout and clearTimeout default to the globals.
export function createShortcuts({
  actions,
  doc = globalThis.document,
  setTimeout: setTimeoutFn = globalThis.setTimeout,
  clearTimeout: clearTimeoutFn = globalThis.clearTimeout,
}) {
  const timerChord = createChord(setTimeoutFn, clearTimeoutFn);
  const importChord = createChord(setTimeoutFn, clearTimeoutFn);

  function onKeydown(event) {
    if (event.key === 'Escape' && actions.isMoveMenuOpen()) {
      actions.closeMoveMenu();
      return;
    }
    if (event.key === 'Escape' && actions.isPromotionPending()) {
      actions.cancelPromotion();
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (actions.isPromotionPending()) return;

    if (event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && event.key.toLowerCase() === 'g') {
      event.preventDefault();
      timerChord.clear();
      importChord.arm();
      return;
    }

    if (event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && event.key.toLowerCase() === 't') {
      event.preventDefault();
      importChord.clear();
      timerChord.arm();
      return;
    }

    if (timerChord.isPending() && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const action = TIMER_CHORD_ACTIONS.get(event.key.toLowerCase());
      timerChord.clear();
      if (action) {
        event.preventDefault();
        actions[action]();
        return;
      }
    }

    if (importChord.isPending() && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const isI = event.key.toLowerCase() === 'i';
      importChord.clear();
      if (isI) {
        event.preventDefault();
        actions.openImport();
        return;
      }
    }

    if (event.key.toLowerCase() === 'e' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
      if (isEditableTarget(event.target)) return;
      event.preventDefault();
      if (!event.repeat) actions.toggleEval();
      return;
    }
    if (event.key.toLowerCase() === 'f') {
      actions.flipBoard();
      return;
    }
    const digitIndex = digitIndexFromEvent(event);
    if (digitIndex !== null && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) {
        if (event.shiftKey) actions.applyPositionGlyph(digitIndex);
        else actions.applyMoveGlyph(digitIndex);
      }
      return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        actions.goParent();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        actions.goChild();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        actions.cycleMove(-1);
      } else if (event.key === 'ArrowDown') {
        event.preventDefault();
        actions.cycleMove(1);
      }
    }
  }

  doc.addEventListener('keydown', onKeydown);

  return {
    handleKeydown: onKeydown,
    destroy() {
      doc.removeEventListener('keydown', onKeydown);
      timerChord.clear();
      importChord.clear();
    },
  };
}
