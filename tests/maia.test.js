import { describe, expect, it, vi } from 'vitest';
import { createStatusHub } from '../src/eval/maia.js';

describe('createStatusHub', () => {
  it('delivers each emitted status to every subscriber', () => {
    const hub = createStatusHub();
    const first = vi.fn();
    const second = vi.fn();
    hub.add(first);
    hub.add(second);

    hub.emit({ phase: 'download', loaded: 1, total: 2 });
    hub.emit({ phase: 'prepare' });

    expect(first.mock.calls).toEqual([[{ phase: 'download', loaded: 1, total: 2 }], [{ phase: 'prepare' }]]);
    expect(second.mock.calls).toEqual(first.mock.calls);
  });

  it('stops delivering to a listener after it is removed', () => {
    const hub = createStatusHub();
    const kept = vi.fn();
    const dropped = vi.fn();
    const unsubscribe = hub.add(dropped);
    hub.add(kept);

    unsubscribe();
    hub.emit({ phase: 'prepare' });

    expect(dropped).not.toHaveBeenCalled();
    expect(kept).toHaveBeenCalledTimes(1);
  });

  it('ignores a repeated add of the same listener', () => {
    const hub = createStatusHub();
    const listener = vi.fn();
    hub.add(listener);
    hub.add(listener);
    hub.emit({ phase: 'prepare' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(hub.size).toBe(1);
  });
});
