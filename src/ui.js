// Small DOM helpers shared by the right side panel sections.

// Places a floating popover just below its anchor button, right-aligned to it.
export function positionPopover(menu, anchor) {
  const rect = anchor.getBoundingClientRect();
  menu.style.top = `${rect.bottom + 6}px`;
  menu.style.right = `${Math.max(0, window.innerWidth - rect.right)}px`;
}

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Segmented toggle: one button per option, the active one is pressed.
// Options may carry an optional tooltip (`title`).
export function segmentedGroup(container, options, onSelect) {
  const buttons = options.map(({ value, label, title }) => {
    const button = el('button', 'eval-seg-btn', label);
    button.type = 'button';
    button.dataset.value = String(value);
    if (title) button.title = title;
    button.addEventListener('click', () => onSelect(value));
    container.append(button);
    return button;
  });
  return {
    setValue(value) {
      buttons.forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.value === String(value)));
      });
    },
    setDisabled(disabled) {
      container.classList.toggle('is-disabled', disabled);
      buttons.forEach((button) => {
        button.disabled = disabled;
      });
    },
  };
}

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

// Focusable descendants of root, in DOM order, skipping hidden subtrees.
function focusableWithin(root) {
  return [...root.querySelectorAll(FOCUSABLE_SELECTOR)].filter((node) => !node.closest('[hidden]'));
}

// Modal dialog controller for an element shown and hidden with the `hidden` attribute.
// open() shows the root, moves focus into it and traps Tab inside; close() hides it
// and returns focus to the element that had it. Escape closes while open.
// Backdrop clicks are left to the caller, since dialogs differ on them.
// initialFocus: element, or function returning one; defaults to the first focusable.
export function createDialog({ root, onOpen, onClose, initialFocus } = {}) {
  let returnFocus = null;

  const isOpen = () => !root.hidden;

  function onKeydown(event) {
    if (event.key === 'Escape') {
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = focusableWithin(root);
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    const outside = !root.contains(active);
    if (event.shiftKey && (outside || active === first)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (outside || active === last)) {
      event.preventDefault();
      first.focus();
    }
  }

  function open() {
    if (isOpen()) return;
    returnFocus = document.activeElement;
    root.hidden = false;
    document.addEventListener('keydown', onKeydown);
    onOpen?.();
    const target = typeof initialFocus === 'function' ? initialFocus() : initialFocus;
    (target ?? focusableWithin(root)[0])?.focus();
  }

  function close() {
    if (!isOpen()) return;
    root.hidden = true;
    document.removeEventListener('keydown', onKeydown);
    const previous = returnFocus;
    returnFocus = null;
    onClose?.();
    if (previous?.isConnected) previous.focus();
  }

  return { open, close, isOpen };
}

// Popover menu opened by a button (aria-expanded kept in sync). Closes on Escape and
// on clicks outside `container` (default: the button) and the menu. onOutsideClick runs
// on every outside click, even while closed, for popovers nested in the menu's wrapper.
// Returns { open, close, toggle, isOpen, destroy }; destroy() removes the document listener.
export function createDropdown({ button, menu, container = button, onOpen, onClose, onOutsideClick, onButtonClick } = {}) {
  if (!button.hasAttribute('aria-haspopup')) {
    button.setAttribute('aria-haspopup', menu.getAttribute('role') || 'true');
  }

  const isOpen = () => !menu.hidden;

  function onDocumentKeydown(event) {
    if (event.key === 'Escape') close();
  }

  function onDocumentClick(event) {
    // A target removed by a re-render (list item pick) is not an outside click.
    if (!event.target.isConnected) return;
    if (container.contains(event.target) || menu.contains(event.target)) return;
    close();
    onOutsideClick?.();
  }

  function open() {
    if (isOpen()) return;
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    document.addEventListener('keydown', onDocumentKeydown);
    onOpen?.();
  }

  function close() {
    if (!isOpen()) return;
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('keydown', onDocumentKeydown);
    onClose?.();
  }

  function toggle() {
    if (isOpen()) close();
    else open();
  }

  // onButtonClick returns true to handle the click itself (the menu is closed, not toggled).
  button.addEventListener('click', () => {
    if (button.disabled) return;
    if (onButtonClick?.()) {
      close();
      return;
    }
    toggle();
  });
  document.addEventListener('click', onDocumentClick);

  button.setAttribute('aria-expanded', String(isOpen()));

  return {
    open,
    close,
    toggle,
    isOpen,
    destroy() {
      document.removeEventListener('click', onDocumentClick);
      document.removeEventListener('keydown', onDocumentKeydown);
    },
  };
}
