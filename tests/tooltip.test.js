// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { attachTip, estimatedLabel } from '../src/eval/tooltip.js';

describe('estimatedLabel', () => {
  it('renders the text with a hidden E badge', () => {
    const label = estimatedLabel('Peer chances', ['Estimated']);
    expect(label.className).toBe('eval-col-label eval-col-label-estimated');
    expect(label.firstChild.nodeValue).toBe('Peer chances');
    const badge = label.querySelector('.eval-estimate-badge');
    expect(badge.textContent).toBe('E');
    expect(badge.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('attachTip', () => {
  it('shows the tip on mouseenter and hides it on mouseleave', () => {
    const node = document.createElement('span');
    document.body.append(node);
    attachTip(node, ['first line', 'second line']);

    node.dispatchEvent(new Event('mouseenter'));
    const tip = document.querySelector('.eval-tip');
    expect(tip).not.toBeNull();
    expect(tip.hidden).toBe(false);
    expect(tip.getAttribute('role')).toBe('tooltip');
    expect([...tip.querySelectorAll('.eval-tip-line')].map((line) => line.textContent))
      .toEqual(['first line', 'second line']);

    node.dispatchEvent(new Event('mouseleave'));
    expect(tip.hidden).toBe(true);
  });
});
