import { afterEach, describe, expect, it, vi } from 'vitest';
import { StockfishEngine } from '../src/eval/stockfish.js';

// Stands in for a Web Worker. Tests push engine output through emit().
function fakeWorker() {
  const worker = {
    sent: [],
    onmessage: null,
    onerror: null,
    postMessage: vi.fn((message) => worker.sent.push(message)),
    terminate: vi.fn(),
    emit(data) {
      worker.onmessage?.({ data });
    },
  };
  return worker;
}

// Timers that only fire when the test calls fire().
function fakeTimers() {
  let nextId = 1;
  const timers = new Map();
  return {
    setTimeout: vi.fn((fn) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    }),
    clearTimeout: vi.fn((id) => timers.delete(id)),
    fire() {
      for (const [id, fn] of [...timers]) {
        timers.delete(id);
        fn();
      }
    },
    get count() {
      return timers.size;
    },
  };
}

function startEngine({ timeoutMs = 1000 } = {}) {
  const worker = fakeWorker();
  const timers = fakeTimers();
  const engine = new StockfishEngine('engine.js', {
    createWorker: () => worker,
    timeoutMs,
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
  });
  worker.emit('uciok');
  worker.emit('readyok');
  return { engine, worker, timers };
}

function request(engine) {
  return engine.analyze({ fen: 'start', multiPV: 1, nodes: 100 });
}

describe('StockfishEngine', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not construct a worker until a StockfishEngine is created', () => {
    const createWorker = vi.fn(() => fakeWorker());
    expect(createWorker).not.toHaveBeenCalled();
    new StockfishEngine('engine.js', { createWorker, ...fakeTimers() });
    expect(createWorker).toHaveBeenCalledWith('engine.js');
  });

  it('clears the search timer when the search finishes', async () => {
    const { engine, worker, timers } = startEngine();
    const result = request(engine);
    expect(timers.count).toBe(1);

    worker.emit('bestmove e2e4');
    await expect(result).resolves.toEqual({ cancelled: false, lines: [] });
    expect(timers.count).toBe(0);
  });

  it('(a) resolves a timed-out search as cancelled with an error and stops it', async () => {
    const { engine, worker, timers } = startEngine({ timeoutMs: 5000 });
    const result = request(engine);

    timers.fire();

    const outcome = await result;
    expect(outcome.cancelled).toBe(true);
    expect(outcome.error).toBeInstanceOf(Error);
    expect(outcome.error.message).toBe('Engine search timed out');
    expect(worker.sent).toContain('stop');
    expect(timers.setTimeout.mock.calls[0][1]).toBe(5000);
  });

  it('(a) a late bestmove after a timeout does not resolve the next search early', async () => {
    const { engine, worker, timers } = startEngine();
    const first = request(engine);
    timers.fire();
    await first;

    // The stopped search is still running until Stockfish reports its bestmove,
    // so a new request must wait for it.
    const second = request(engine);
    expect(worker.sent.filter((m) => m.startsWith('go ')).length).toBe(1);
    worker.emit('bestmove e2e4');
    expect(worker.sent.filter((m) => m.startsWith('go ')).length).toBe(2);
    worker.emit('bestmove d2d4');
    await expect(second).resolves.toEqual({ cancelled: false, lines: [] });
  });

  it('(b) onerror logs and rejects the pending request with an error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { engine, worker } = startEngine();
    const result = request(engine);

    worker.onerror({ message: 'worker crashed' });

    const outcome = await result;
    expect(outcome.cancelled).toBe(true);
    expect(outcome.error.message).toBe('worker crashed');
    expect(warn).toHaveBeenCalled();
  });

  it('(b) onerror before readiness rejects ready', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const worker = fakeWorker();
    const engine = new StockfishEngine('engine.js', {
      createWorker: () => worker,
      ...fakeTimers(),
    });
    worker.onerror({ message: 'no wasm' });
    await expect(engine.ready).rejects.toThrow('no wasm');
  });

  it('(c) terminate cancels the pending and running requests and terminates the worker', async () => {
    const { engine, worker } = startEngine();
    const running = request(engine);
    const queued = request(engine);

    engine.terminate();

    await expect(running).resolves.toMatchObject({ cancelled: true });
    await expect(queued).resolves.toEqual({ cancelled: true, lines: [] });
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(worker.onmessage).toBeNull();
  });

  it('(c) a request made after terminate resolves as cancelled without touching the worker', async () => {
    const { engine, worker } = startEngine();
    engine.terminate();
    const sentBefore = worker.sent.length;

    await expect(request(engine)).resolves.toEqual({ cancelled: true, lines: [] });
    expect(worker.sent.length).toBe(sentBefore);
  });

  it('(d) terminate is idempotent', () => {
    const { engine, worker, timers } = startEngine();
    request(engine);

    engine.terminate();
    engine.terminate();

    expect(worker.terminate).toHaveBeenCalledTimes(1);
    expect(timers.count).toBe(0);
  });

  it('clears the hash before each search, so results do not depend on earlier searches', () => {
    const { engine, worker } = startEngine();
    request(engine);
    worker.emit('bestmove e2e4');
    engine.analyze({ fen: 'other', multiPV: 1, nodes: 100 });
    worker.emit('bestmove e2e4');
    const commands = worker.sent.filter((m) => m === 'ucinewgame' || m.startsWith('position fen') || m.startsWith('go '));
    expect(commands).toEqual([
      'ucinewgame',
      'position fen start',
      'go nodes 100',
      'ucinewgame',
      'position fen other',
      'go nodes 100',
    ]);
  });
});
