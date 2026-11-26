import { describe, expect, it } from 'vitest';
import { SCAN_LIMIT_FACTOR } from '../src/config';
import { compile, expandReplacement, runMatch } from '../src/matcher';
import { DEFAULT_PRESET, PRESETS } from '../src/presets';

function ok(result: ReturnType<typeof runMatch>) {
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('runMatch', () => {
  it('finds every ISO date with its groups and their positions', () => {
    const r = ok(runMatch(DEFAULT_PRESET.pattern, 'g', DEFAULT_PRESET.text, null));
    expect(r.matches.map((m) => m.text)).toEqual(['2026-03-14', '2026-04-02', '2026-03-29', '2026-06-30', '2026-07-01']);
    const first = r.matches[0];
    expect(first.groups.map((g) => [g.number, g.value])).toEqual([
      [1, '2026'],
      [2, '03'],
      [3, '14'],
    ]);
    expect(DEFAULT_PRESET.text.slice(first.groups[2].start, first.groups[2].end)).toBe('14');
  });

  it('returns only the first match without the g flag', () => {
    const r = ok(runMatch('\\d+', '', 'a1 b22 c333', null));
    expect(r.matches.map((m) => m.text)).toEqual(['1']);
    expect(r.total).toBe(1);
  });

  it('handles zero-length matches without looping forever, including surrogate pairs with u and v', () => {
    expect(ok(runMatch('', 'g', 'abc', null)).matches.map((m) => m.index)).toEqual([0, 1, 2, 3]);
    expect(ok(runMatch('', 'gu', '😀a', null)).matches.map((m) => m.index)).toEqual([0, 2, 3]);
    expect(ok(runMatch('', 'gv', '😀a', null)).matches.map((m) => m.index)).toEqual([0, 2, 3]);
    expect(ok(runMatch('\\b', 'g', 'hi there', null)).total).toBe(4);
  });

  it('reports groups that did not take part as undefined, without positions', () => {
    const r = ok(runMatch('(a)|(b)', 'g', 'ab', null));
    expect(r.matches[0].groups.map((g) => g.value)).toEqual(['a', undefined]);
    expect(r.matches[1].groups.map((g) => g.value)).toEqual([undefined, 'b']);
    expect(r.matches[1].groups[0]).toEqual({ number: 1, value: undefined, start: undefined, end: undefined });
  });

  it('returns the engine error for invalid patterns and flags, worded for the flags the user chose', () => {
    const bad = runMatch('(', 'g', 'x', null);
    // The matcher adds the d flag for group positions; the message must show the user's flags only.
    expect(bad).toEqual({ ok: false, error: 'Invalid regular expression: /(/g: Unterminated group' });
    expect(runMatch('a', 'gg', 'x', null).ok).toBe(false);
    expect(runMatch('a', 'uv', 'x', null).ok).toBe(false);
    expect(compile('a+', 'gi')).toBeInstanceOf(RegExp);
  });

  it('respects the sticky flag', () => {
    expect(ok(runMatch('a', 'gy', 'aab a', null)).matches.map((m) => m.index)).toEqual([0, 1]);
    expect(ok(runMatch('b', 'y', 'ab', null)).total).toBe(0);
  });

  it('accepts a d flag passed in, without doubling it', () => {
    expect(ok(runMatch('(b)', 'dg', 'abab', null)).matches.map((m) => m.groups[0].start)).toEqual([1, 3]);
  });
});

describe('runMatch: the match limit', () => {
  const limit = 10;

  it('keeps the first `limit` matches, flags the rest and stops counting at limit × SCAN_LIMIT_FACTOR', () => {
    const r = ok(runMatch('x', 'g', 'x'.repeat(100), null, limit));
    expect(r.matches).toHaveLength(limit);
    expect(r.matches.at(-1)?.index).toBe(limit - 1);
    expect(r.truncated).toBe(true);
    expect(r.total).toBe(limit * SCAN_LIMIT_FACTOR);
  });

  it('counts every match when there are more than `limit` but fewer than the scan limit', () => {
    const r = ok(runMatch('x', 'g', 'x'.repeat(15), null, limit));
    expect(r.matches).toHaveLength(limit);
    expect(r.total).toBe(15);
    expect(r.truncated).toBe(true);
  });

  it('is not truncated at exactly `limit` matches', () => {
    const r = ok(runMatch('x', 'g', 'x'.repeat(limit), 'y', limit));
    expect(r.truncated).toBe(false);
    expect(r.replaceParts).toHaveLength(limit);
  });

  it('still replaces every match when the list is capped, without marking parts', () => {
    const text = 'ab'.repeat(100);
    const r = ok(runMatch('(a)(b)', 'g', text, '[$2$1]', limit));
    expect(r.truncated).toBe(true);
    expect(r.replaceParts).toBeNull();
    expect(r.replaced).toBe(text.replace(/(a)(b)/g, '[$2$1]'));
    expect(r.replaced).toBe('[ba]'.repeat(100));
  });

  it('replaces every match when capped, also with named groups and zero-length matches', () => {
    const named = ok(runMatch('(?<c>.)', 'g', 'abcdefghijklmnop', '<$<c>>', 4));
    expect(named.replaced).toBe('abcdefghijklmnop'.replace(/(?<c>.)/g, '<$<c>>'));
    const empty = ok(runMatch('', 'g', 'abcdefghijkl', '-', 4));
    expect(empty.truncated).toBe(true);
    expect(empty.replaced).toBe('abcdefghijkl'.replace(/(?:)/g, '-'));
  });
});

describe('replacement', () => {
  const cases: [string, string, string, string][] = [
    ['(\\w+) (\\w+)', 'g', 'hello world', '$2 $1'],
    ['(?<first>\\w+) (?<second>\\w+)', '', 'hello world', '$<second>, $<first>!'],
    ['o', 'g', 'foo', '[$&|$`|$\']'],
    ['(a)', 'g', 'banana', '$$1 costs $1'],
    ['(a)', 'g', 'aa', '$0 $00 $01 $2 $10 $'],
    ['(a)(b)?', 'g', 'ab a', '<$2>'],
    ['(a)', 'g', 'a', '$<name>'],
    ['(?<n>a)', 'g', 'a', '$<missing>|$<n'],
    ['(.)(.)(.)(.)(.)(.)(.)(.)(.)(.)(.)', '', 'abcdefghijk', '$11-$10-$1-$12'],
    ['x', 'g', 'axbxc', ''],
    ['', 'g', 'abc', '-'],
  ];

  it.each(cases)('matches String.prototype.replace for /%s/%s', (pattern, flags, text, template) => {
    const r = ok(runMatch(pattern, flags, text, template));
    expect(r.replaced).toBe(text.replace(new RegExp(pattern, flags), template));
  });

  it('matches native replace for every preset', () => {
    for (const p of PRESETS.filter((x) => x.id !== 'backtracking')) {
      const r = ok(runMatch(p.pattern, p.flags, p.text, p.replacement));
      expect(r.replaced).toBe(p.text.replace(new RegExp(p.pattern, p.flags), p.replacement));
    }
  });

  it('marks which parts came from the template', () => {
    const r = ok(runMatch(DEFAULT_PRESET.pattern, 'g', 'On 2026-03-14.', DEFAULT_PRESET.replacement));
    expect(r.replaceParts).toEqual([
      { text: 'On ', replaced: false },
      { text: '14/03/2026', replaced: true },
      { text: '.', replaced: false },
    ]);
  });

  it('expands templates directly', () => {
    expect(expandReplacement('$1-$<y>', 'x', 0, 'x', ['A'], { y: 'B' })).toBe('A-B');
    expect(expandReplacement('$<y>', 'x', 0, 'x', ['A'], undefined)).toBe('$<y>');
  });
});
