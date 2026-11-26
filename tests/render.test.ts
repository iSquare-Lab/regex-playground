import { describe, expect, it } from 'vitest';
import { MAX_LISTED } from '../src/config';
import { runMatch, type MatchResult } from '../src/matcher';
import { TEXT, explainHtml, highlightsHtml, matchCount, matchesHtml, replaceHtml, resultStatus } from '../src/render';
import { tokenize } from '../src/tokenize';

function ok(result: ReturnType<typeof runMatch>): MatchResult {
  if (!result.ok) throw new Error(result.error);
  return result;
}

describe('resultStatus and matchCount', () => {
  it('counts matches and groups', () => {
    const r = ok(runMatch('(a)(b)?', 'g', 'a a', null));
    expect(resultStatus({ ...r, elapsedMs: 0.2 }, 2)).toEqual({ kind: 'ok', text: '2 matches · 2 groups · <1 ms' });
    expect(resultStatus({ ...ok(runMatch('a', '', 'a', null)), elapsedMs: 3.4 }, 0)).toEqual({ kind: 'ok', text: '1 match · 3 ms' });
    expect(resultStatus({ ...ok(runMatch('(z)', 'g', 'a', null)), elapsedMs: 0 }, 1)).toEqual({ kind: 'none', text: 'No match · 1 group · <1 ms' });
  });

  it('adds + when the match list was capped', () => {
    const r = ok(runMatch('x', 'g', 'x'.repeat(100), null, 10));
    expect(resultStatus({ ...r, elapsedMs: 0 }, 0).text).toBe('40+ matches · <1 ms');
    expect(matchCount(r)).toBe('40+');
    expect(matchCount(null)).toBe('0');
  });
});

describe('matchesHtml', () => {
  it('escapes match text and group values, names groups from the tokenizer and marks groups that did not take part', () => {
    const pattern = '(?<tag><\\w+>)|(&)';
    const r = ok(runMatch(pattern, 'g', '<b>&', null));
    const html = matchesHtml(r, tokenize(pattern, 'g').groups, true);
    expect(html).toContain('&lt;b&gt;');
    expect(html).not.toContain('<b>');
    expect(html).toContain('<td class="gname">tag</td>');
    expect(html).toContain(TEXT.notTakingPart);
  });

  it('shows empty matches and line breaks visibly', () => {
    expect(matchesHtml(ok(runMatch('x*', '', 'a', null)), [], false)).toContain(TEXT.emptyMatch);
    expect(matchesHtml(ok(runMatch('a\\n', '', 'a\n', null)), [], false)).toContain('<span class="ws">↵</span>');
  });

  it('explains an empty list, with a hint about the g flag when it is off', () => {
    const none = ok(runMatch('z', '', 'a', null));
    expect(matchesHtml(none, [], true)).toBe(`<li class="empty-note">${TEXT.noMatch}</li>`);
    expect(matchesHtml(none, [], false)).toContain(TEXT.onlyFirstMatch);
  });

  it(`lists at most ${MAX_LISTED} matches and says how many there are`, () => {
    const r = ok(runMatch('x', 'g', 'x'.repeat(MAX_LISTED + 5), null));
    const html = matchesHtml(r, [], true);
    expect(html.match(/<li class="match">/g)).toHaveLength(MAX_LISTED);
    expect(html).toContain(`Showing the first ${MAX_LISTED} of ${MAX_LISTED + 5} matches.`);
    const capped = ok(runMatch('x', 'g', 'x'.repeat(MAX_LISTED * 5), null, MAX_LISTED));
    expect(matchesHtml(capped, [], true)).toContain(`of ${MAX_LISTED * 4}+ matches.`);
  });
});

describe('explainHtml', () => {
  it('asks for a pattern when there is none', () => {
    expect(explainHtml([], false)).toContain(TEXT.explainEmpty);
  });

  it('has no note for a pattern that compiles', () => {
    expect(explainHtml(tokenize('a+').tokens, false)).not.toContain('explain-note');
  });

  it('notes a pattern that does not compile and marks what follows the first unreadable part as doubtful', () => {
    const html = explainHtml(tokenize('a(?<x)b').tokens, true);
    expect(html).toContain('explain-note');
    expect(html).toContain('k-invalid');
    // Tokens: a, (?<x (invalid), ), b: the two after the invalid token are doubtful.
    expect(html.match(/is-doubtful/g)).toHaveLength(2);
    expect(html).toMatch(/data-token="0"(?![^>]*doubtful)/);
  });

  it('still notes an error the tokenizer cannot see, such as an unclosed group', () => {
    const html = explainHtml(tokenize('(ab').tokens, true);
    expect(html).toContain('explain-note');
    expect(html).not.toContain('is-doubtful');
  });
});

describe('highlightsHtml and replaceHtml', () => {
  it('escapes the text and marks matches and groups', () => {
    const text = '<a> 12';
    const html = highlightsHtml(text, ok(runMatch('(\\d)\\d', 'g', text, null)).matches);
    expect(html).toBe('&lt;a&gt; <mark class="hl m0 g g1">1</mark><mark class="hl m0">2</mark> ');
    expect(highlightsHtml('a<b', [])).toBe('a&lt;b ');
  });

  it('marks replaced parts and escapes them', () => {
    expect(
      replaceHtml([
        { text: '<', replaced: false },
        { text: '&', replaced: true },
      ]),
    ).toBe('&lt;<mark class="rep">&amp;</mark>');
  });
});
