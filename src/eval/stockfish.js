import { parseInfoLine } from './format.js';

export const ENGINE_URL = `${import.meta.env.BASE_URL}engine/stockfish-18-lite-single.js`;

// Wraps a Stockfish Web Worker. Only one search runs at a time: Stockfish
// misbehaves if `go` arrives before the previous `bestmove`, so a new request
// stops the running search and waits for its bestmove. Only the newest pending
// request is kept; older ones resolve with `cancelled: true`.
// Failures resolve the request with `error` set (see fail()). A running search
// that exceeds `timeoutMs` is stopped and resolves with a timeout error.
// Options (all optional, mainly for tests):
//   createWorker: (url) => Worker
//   timeoutMs:    search time limit in milliseconds
//   setTimeout / clearTimeout: timer functions
export class StockfishEngine {
  constructor(
    url = ENGINE_URL,
    {
      createWorker = (workerUrl) => new Worker(workerUrl),
      timeoutMs = DEFAULT_TIMEOUT_MS,
      setTimeout: setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: clearTimer = (id) => globalThis.clearTimeout(id),
    } = {},
  ) {
    this.worker = createWorker(url);
    this.timeoutMs = timeoutMs;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.current = null;
    this.pending = null;
    this.isReady = false;
    this.terminated = false;
    this.readyResolve = null;
    this.readyReject = null;
    this.ready = new Promise((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
    });
    // Callers await `ready` when they need it; this keeps an unawaited rejection quiet.
    this.ready.catch((error) => console.warn('Stockfish engine failed to start', error));
    this.worker.onmessage = (event) => this.handleLine(String(event.data));
    this.worker.onerror = (event) => {
      console.warn('Stockfish worker error', event);
      this.fail(event?.message || 'Engine failed');
    };
    this.worker.postMessage('uci');
  }

  handleLine(line) {
    if (line === 'uciok') {
      this.worker.postMessage('setoption name UCI_ShowWDL value true');
      this.worker.postMessage('isready');
      return;
    }
    if (line === 'readyok') {
      this.isReady = true;
      this.readyResolve();
      this.startNext();
      return;
    }
    if (!this.current) return;

    if (line.startsWith('info ')) {
      const info = parseInfoLine(line);
      if (!info) return;
      const search = this.current;
      const existing = search.lines.get(info.multipv);
      if (existing && existing.depth > info.depth) return;
      search.lines.set(info.multipv, info);
      if (!search.cancelled) {
        if (info.nodes !== null) search.onProgress?.(Math.min(1, info.nodes / search.nodes));
        search.onUpdate?.(sortedLines(search.lines));
      }
      return;
    }

    if (line.startsWith('bestmove')) {
      const search = this.current;
      this.clearSearchTimer(search);
      this.current = null;
      search.resolve({
        cancelled: search.cancelled,
        lines: sortedLines(search.lines),
      });
      this.startNext();
    }
  }

  // Starts the newest pending search, or stops the running one so the pending
  // search can start after its bestmove.
  // onProgress(fraction) receives 0..1, the share of the node budget searched so far.
  // searchMoves (optional UCI moves) limits the search to those root moves.
  analyze({ fen, multiPV, nodes, searchMoves, onUpdate, onProgress }) {
    return new Promise((resolve) => {
      if (this.terminated) {
        resolve({ cancelled: true, lines: [] });
        return;
      }
      const request = {
        fen,
        multiPV,
        nodes,
        searchMoves,
        onUpdate,
        onProgress,
        resolve,
        lines: new Map(),
        cancelled: false,
      };
      if (this.pending) this.pending.resolve({ cancelled: true, lines: [] });
      this.pending = request;
      if (this.current) {
        this.current.cancelled = true;
        this.worker.postMessage('stop');
      } else {
        this.startNext();
      }
    });
  }

  // Stops the running search and drops any pending one.
  cancel() {
    if (this.pending) {
      this.pending.resolve({ cancelled: true, lines: [] });
      this.pending = null;
    }
    if (this.current) {
      this.current.cancelled = true;
      this.worker.postMessage('stop');
    }
  }

  // Shuts the worker down. Pending and running requests resolve as cancelled.
  // Idempotent. The engine cannot be used afterwards; callers create a new one.
  terminate() {
    if (this.terminated) return;
    this.terminated = true;
    if (this.pending) {
      this.pending.resolve({ cancelled: true, lines: [] });
      this.pending = null;
    }
    if (this.current) {
      const search = this.current;
      this.clearSearchTimer(search);
      this.current = null;
      search.cancelled = true;
      search.resolve({ cancelled: true, lines: sortedLines(search.lines) });
    }
    this.worker.onmessage = null;
    this.worker.onerror = null;
    this.worker.terminate();
  }

  startNext() {
    if (!this.isReady || this.current || !this.pending) return;
    const search = this.pending;
    this.pending = null;
    this.current = search;
    // Clears the transposition table, so a result depends only on the position and
    // settings, not on the searches run before it.
    this.worker.postMessage('ucinewgame');
    this.worker.postMessage(`setoption name MultiPV value ${search.multiPV}`);
    this.worker.postMessage(`position fen ${search.fen}`);
    const restrict = search.searchMoves?.length ? ` searchmoves ${search.searchMoves.join(' ')}` : '';
    this.worker.postMessage(`go nodes ${search.nodes}${restrict}`);
    this.armSearchTimer(search);
  }

  armSearchTimer(search) {
    if (!Number.isFinite(this.timeoutMs)) return;
    search.timer = this.setTimer(() => this.timeOut(search), this.timeoutMs);
  }

  clearSearchTimer(search) {
    if (search.timer == null) return;
    this.clearTimer(search.timer);
    search.timer = null;
  }

  // A search that runs too long is stopped and its request resolves with an error.
  // It stays `current` until Stockfish sends its bestmove, so a late bestmove
  // cannot end the next search.
  timeOut(search) {
    search.timer = null;
    if (this.current !== search || search.cancelled) return;
    search.cancelled = true;
    this.worker.postMessage('stop');
    search.resolve({
      cancelled: true,
      lines: sortedLines(search.lines),
      error: new Error('Engine search timed out'),
    });
  }

  fail(message) {
    const error = new Error(message);
    if (!this.isReady) this.readyReject?.(error);
    if (this.current) {
      const search = this.current;
      this.clearSearchTimer(search);
      this.current = null;
      search.resolve({ cancelled: true, lines: [], error });
    }
    if (this.pending) {
      this.pending.resolve({ cancelled: true, lines: [], error });
      this.pending = null;
    }
  }
}

const DEFAULT_TIMEOUT_MS = 30000;

function sortedLines(map) {
  return [...map.values()].sort((a, b) => a.multipv - b.multipv);
}
