// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { byId } from '../src/dom.js';

describe('byId', () => {
  it('returns the element with the given id', () => {
    const node = document.createElement('div');
    node.id = 'dom-test-present';
    document.body.append(node);
    expect(byId('dom-test-present')).toBe(node);
    node.remove();
  });

  it('looks inside a given root (document fragment)', () => {
    const fragment = document.createDocumentFragment();
    const inner = document.createElement('span');
    inner.id = 'dom-test-inner';
    fragment.append(inner);
    expect(byId('dom-test-inner', fragment)).toBe(inner);
    expect(() => byId('dom-test-inner')).toThrow('Missing element #dom-test-inner');
  });

  it('throws with the id in the message when the element is missing', () => {
    expect(() => byId('dom-test-missing')).toThrow(Error);
    expect(() => byId('dom-test-missing')).toThrow('Missing element #dom-test-missing');
  });
});
