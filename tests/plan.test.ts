import { describe, expect, it } from 'vitest';
import { planMatch, sameRequest, SLOW_PRESET } from '../src/plan';

const request = (pattern: string) => ({ pattern, flags: 'g', text: 'abc', replacement: '' });

describe('planMatch', () => {
  it('waits for a pattern before matching', () => {
    expect(planMatch(request(''), true, true, 'iso-date')).toBe('empty');
  });

  it('reports a pattern that does not compile', () => {
    expect(planMatch(request('('), false, false, null)).toBe('invalid');
  });

  it('matches a fast built-in example at once, but only right after loading it', () => {
    expect(planMatch(request('a'), true, true, 'iso-date')).toBe('now');
    expect(planMatch(request('a'), true, false, 'iso-date')).toBe('worker');
  });

  it('sends the slow example and anything typed to the worker', () => {
    expect(planMatch(request('^(a+)+$'), true, true, SLOW_PRESET)).toBe('worker');
    expect(planMatch(request('a'), true, true, null)).toBe('worker');
  });
});

describe('sameRequest', () => {
  it('compares every field', () => {
    expect(sameRequest(request('a'), request('a'))).toBe(true);
    expect(sameRequest(request('a'), request('b'))).toBe(false);
    expect(sameRequest(request('a'), { ...request('a'), text: 'abcd' })).toBe(false);
    expect(sameRequest(request('a'), { ...request('a'), replacement: null })).toBe(false);
  });
});
