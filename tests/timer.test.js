import { describe, expect, it } from 'vitest';
import { createTimer, formatTime } from '../src/timer.js';

// Manual interval clock: callbacks run only when advance() is called.
function fakeIntervals() {
  const timers = new Map();
  let nextId = 1;
  return {
    setInterval: (fn) => {
      const id = nextId;
      nextId += 1;
      timers.set(id, fn);
      return id;
    },
    clearInterval: (id) => timers.delete(id),
    advance(ticks) {
      for (let i = 0; i < ticks; i += 1) {
        for (const fn of [...timers.values()]) fn();
      }
    },
    active: () => timers.size,
  };
}

function setup() {
  const clock = fakeIntervals();
  const ticks = [];
  const timer = createTimer({
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
    onTick: (seconds) => ticks.push(seconds),
  });
  return { clock, ticks, timer };
}

describe('formatTime', () => {
  it('formats zero, seconds, minutes and hours as MM:SS', () => {
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(59)).toBe('00:59');
    expect(formatTime(61)).toBe('01:01');
    expect(formatTime(3600)).toBe('60:00');
  });
});

describe('createTimer', () => {
  it('counts one tick per second while running and stops on pause', () => {
    const { clock, ticks, timer } = setup();
    timer.start();
    expect(timer.isRunning()).toBe(true);
    clock.advance(3);
    expect(ticks).toEqual([1, 2, 3]);
    timer.pause();
    expect(timer.isRunning()).toBe(false);
    expect(clock.active()).toBe(0);
    clock.advance(5);
    expect(ticks).toEqual([1, 2, 3]);
  });

  it('keeps a single interval when started repeatedly', () => {
    const { clock, ticks, timer } = setup();
    timer.start();
    timer.start();
    timer.toggle();
    timer.toggle();
    expect(clock.active()).toBe(1);
    clock.advance(1);
    expect(ticks).toEqual([1]);
  });

  it('reset stops the timer and sets the count back to zero', () => {
    const { clock, ticks, timer } = setup();
    timer.start();
    clock.advance(4);
    timer.reset();
    expect(timer.isRunning()).toBe(false);
    expect(clock.active()).toBe(0);
    timer.start();
    clock.advance(1);
    expect(ticks).toEqual([1, 2, 3, 4, 1]);
  });

  it('restart zeroes the count and keeps running on one interval', () => {
    const { clock, ticks, timer } = setup();
    timer.start();
    clock.advance(2);
    timer.restart();
    expect(timer.isRunning()).toBe(true);
    expect(clock.active()).toBe(1);
    clock.advance(2);
    expect(ticks).toEqual([1, 2, 1, 2]);
  });

  it('restart does nothing while paused', () => {
    const { clock, ticks, timer } = setup();
    timer.restart();
    expect(clock.active()).toBe(0);
    expect(ticks).toEqual([]);
  });

  it('toggle alternates between running and paused', () => {
    const { timer } = setup();
    timer.toggle();
    expect(timer.isRunning()).toBe(true);
    timer.toggle();
    expect(timer.isRunning()).toBe(false);
  });

  it('destroy stops the interval', () => {
    const { clock, timer } = setup();
    timer.start();
    timer.destroy();
    expect(timer.isRunning()).toBe(false);
    expect(clock.active()).toBe(0);
  });
});
