import { describe, expect, it } from 'vitest';
import { decodeShare, encodeShare } from '../src/share';

describe('share hash', () => {
  it('round-trips any text, including Unicode and symbols', () => {
    const state = { pattern: '(?<w>\\p{L}+)#&=?', flags: 'gu', text: 'Grüße, 東京 😀 & a=b#c', replacement: '$<w>' };
    const hash = encodeShare(state);
    expect(hash).toMatch(/^s=[A-Za-z0-9_-]+$/);
    expect(decodeShare(`#${hash}`)).toEqual(state);
  });

  it('round-trips empty fields', () => {
    const state = { pattern: '', flags: '', text: '', replacement: '' };
    expect(decodeShare(encodeShare(state))).toEqual(state);
  });

  it('rejects broken hashes', () => {
    expect(decodeShare('#s=!!!')).toBeNull();
    expect(decodeShare('#other=1')).toBeNull();
    expect(decodeShare('')).toBeNull();
    expect(decodeShare(`#s=${btoa('{"a":1}')}`)).toBeNull();
    expect(decodeShare(`#${encodeShare({ pattern: 'a', flags: 'zz', text: '', replacement: '' })}`)).toBeNull();
  });

  it('accepts only the flags the page has toggles for (no d)', () => {
    for (const flags of ['g', 'gimsuy', 'gv']) {
      expect(decodeShare(encodeShare({ pattern: 'a', flags, text: '', replacement: '' }))?.flags).toBe(flags);
    }
    expect(decodeShare(encodeShare({ pattern: 'a', flags: 'dg', text: '', replacement: '' }))).toBeNull();
  });
});
