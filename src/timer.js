// Stopwatch panel: start, pause, restart and reset, plus show/hide of the timer panel.
// It keeps only its own seconds counter. It never reads or writes the game tree or PGN clocks.
// Timers and buttons are passed in, so the logic can run with a fake interval clock.

const TICK_MS = 1000;
const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" fill="currentColor"/><rect x="14" y="5" width="4" height="14" fill="currentColor"/></svg>';
const ICON_START =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><polygon fill="currentColor" points="5 3 19 12 5 21 5 3" /></svg>';

// Total seconds as MM:SS. Minutes are not capped, so 3600 is "60:00".
export function formatTime(total) {
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

// elements: { display, toggle, panel, startPause, reset, restart }. Missing elements are skipped.
// onTick(seconds) is called after each tick. setInterval and clearInterval default to the globals.
export function createTimer({
  elements = {},
  onTick,
  setInterval: setIntervalFn = globalThis.setInterval,
  clearInterval: clearIntervalFn = globalThis.clearInterval,
} = {}) {
  const { display, toggle: toggleButton, panel, startPause, reset: resetButton, restart: restartButton } = elements;
  let seconds = 0;
  let running = false;
  let intervalId = null;
  const listeners = [];

  function tick() {
    seconds += 1;
    render();
    onTick?.(seconds);
  }

  // Replaces any existing interval, so there is always at most one.
  function scheduleTicks() {
    if (intervalId !== null) clearIntervalFn(intervalId);
    intervalId = setIntervalFn(tick, TICK_MS);
  }

  function render() {
    if (display) display.textContent = formatTime(seconds);
    if (toggleButton) toggleButton.classList.toggle('running', running);
    if (startPause) {
      startPause.innerHTML = running ? ICON_PAUSE : ICON_START;
      startPause.setAttribute('aria-label', running ? 'Pause' : 'Start');
      startPause.title = running ? 'Pause (Alt+T, P)' : 'Start (Alt+T, S)';
    }
    if (restartButton) restartButton.disabled = !running;
  }

  function stop() {
    if (intervalId !== null) clearIntervalFn(intervalId);
    intervalId = null;
    running = false;
  }

  function start() {
    if (running) return;
    running = true;
    scheduleTicks();
    render();
  }

  function pause() {
    if (!running) return;
    stop();
    render();
  }

  function toggle() {
    if (running) pause();
    else start();
  }

  function reset() {
    stop();
    seconds = 0;
    render();
  }

  // Sets the counter back to zero and keeps running. Does nothing when paused.
  function restart() {
    if (!running) return;
    seconds = 0;
    scheduleTicks();
    render();
  }

  // Shows or hides the panel. Hiding a paused timer resets it.
  function togglePanel() {
    if (!panel || !toggleButton) return;
    const willShow = panel.hidden;
    panel.hidden = !willShow;
    toggleButton.setAttribute('aria-pressed', String(willShow));
    toggleButton.title = willShow ? 'Hide timer' : 'Show timer';
    if (!willShow && !running) reset();
  }

  function listen(target, type, handler) {
    if (!target) return;
    target.addEventListener(type, handler);
    listeners.push([target, type, handler]);
  }

  listen(startPause, 'click', toggle);
  listen(resetButton, 'click', reset);
  listen(restartButton, 'click', restart);
  listen(toggleButton, 'click', togglePanel);

  function destroy() {
    stop();
    for (const [target, type, handler] of listeners) {
      target.removeEventListener(type, handler);
    }
    listeners.length = 0;
  }

  return {
    start,
    pause,
    toggle,
    reset,
    restart,
    stop,
    render,
    destroy,
    togglePanel,
    isRunning: () => running,
  };
}
