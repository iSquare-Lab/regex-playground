import { describe, expect, it } from 'vitest';
import { segmentText } from '../src/highlight';
import { runMatch } from '../src/matcher';
import { DEFAULT_PRESET, PRESETS } from '../src/presets';

function matches(pattern: string, flags: string, text: string) {
  const result = runMatch(pattern, flags, text, null);
  if (!result.ok) throw new Error(result.error);
  return result.matches;
}

describe('segmentText', () => {
  it('splits a match into its innermost groups', () => {
    const text = 'Due 2026-03-14!';
    expect(segmentText(text, matches(DEFAULT_PRESET.pattern, 'g', text))).toEqual([
      { text: 'Due ', match: -1, group: 0 },
      { text: '2026', match: 0, group: 1 },
      { text: '-', match: 0, group: 0 },
      { text: '03', match: 0, group: 2 },
      { text: '-', match: 0, group: 0 },
      { text: '14', match: 0, group: 3 },
      { text: '!', match: -1, group: 0 },
    ]);
  });

  it('picks the innermost of nested groups', () => {
    expect(segmentText('xab', matches('(a(b))', 'g', 'xab'))).toEqual([
      { text: 'x', match: -1, group: 0 },
      { text: 'a', match: 0, group: 1 },
      { text: 'b', match: 0, group: 2 },
    ]);
  });

  it('keeps zero-length matches as empty markers', () => {
    expect(segmentText('a\nb', matches('^', 'gm', 'a\nb'))).toEqual([
      { text: '', match: 0, group: 0, empty: true },
      { text: 'a\n', match: -1, group: 0 },
      { text: '', match: 1, group: 0, empty: true },
      { text: 'b', match: -1, group: 0 },
    ]);
  });

  it('ignores groups outside the match (lookbehind) and empty groups', () => {
    const text = 'ab';
    expect(segmentText(text, matches('(?<=(a))b()', 'g', text))).toEqual([
      { text: 'a', match: -1, group: 0 },
      { text: 'b', match: 0, group: 0 },
    ]);
  });

  it('keeps neighbouring matches apart', () => {
    expect(segmentText('aa', matches('a', 'g', 'aa'))).toEqual([
      { text: 'a', match: 0, group: 0 },
      { text: 'a', match: 1, group: 0 },
    ]);
  });

  it('rebuilds the original text exactly for every preset', () => {
    for (const p of PRESETS.filter((x) => x.id !== 'backtracking')) {
      expect(segmentText(p.text, matches(p.pattern, p.flags, p.text)).map((s) => s.text).join('')).toBe(p.text);
    }
  });
});
