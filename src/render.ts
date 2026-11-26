/**
 * Builds the HTML for every part of the page that changes with the pattern or the text. Pure functions of their
 * arguments (no DOM access), so they can be tested; main.ts puts the strings in place.
 */
import { CHEAT_SHEET, FLAGS } from './cheatsheet';
import { GROUP_COLOURS, MAX_LEGEND, MAX_LISTED, TIMEOUT_MS } from './config';
import { segmentText } from './highlight';
import { escapeHtml, visible } from './html';
import { icons } from './icons';
import type { MatchInfo, MatchResult, ReplacePart } from './matcher';
import type { Preset } from './presets';
import type { GroupDef, Token } from './tokenize';

export const TEXT = {
  typePattern: 'Type a pattern',
  explainEmpty: 'Type a pattern to see what each part means.',
  explainBroken: 'This pattern does not compile, so the reading below may be off from the marked part on. The message under the pattern has the details.',
  matchesEmpty: 'Type a pattern to see its matches.',
  noMatch: 'No match in the test text.',
  onlyFirstMatch: 'Without the g flag only the first match is found.',
  stopped: 'Matching was stopped before it finished, so there are no results.',
  failed: 'Matching failed, so there are no results.',
  notTakingPart: 'did not take part',
  emptyMatch: 'empty match',
  empty: 'empty',
  examples: 'Examples',
  yourPattern: 'Your pattern',
};

export type StatusKind = 'ok' | 'none' | 'error' | 'timeout' | 'running';

export interface Status {
  kind: StatusKind;
  text: string;
}

const plural = (n: number, word: string, many = `${word}s`): string => `${n} ${n === 1 ? word : many}`;

/** CSS class of a group's colour (g1 … g6, cycling). */
export const groupClass = (number: number): string => `g${((number - 1) % GROUP_COLOURS) + 1}`;

export function resultStatus(result: MatchResult, groupCount: number): Status {
  const groups = groupCount ? ` · ${plural(groupCount, 'group')}` : '';
  const time = result.elapsedMs < 1 ? '<1 ms' : `${Math.round(result.elapsedMs)} ms`;
  if (result.total === 0) return { kind: 'none', text: `No match${groups} · ${time}` };
  const count = `${result.total}${result.truncated ? '+' : ''} ${result.total === 1 ? 'match' : 'matches'}`;
  return { kind: 'ok', text: `${count}${groups} · ${time}` };
}

export const matchCount = (result: MatchResult | null): string => (result ? `${result.total}${result.truncated ? '+' : ''}` : '0');

export function presetOptionsHtml(presets: readonly Preset[]): string {
  return [
    `<option value="" disabled>${TEXT.examples}</option>`,
    ...presets.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`),
    `<option value="custom" hidden>${TEXT.yourPattern}</option>`,
  ].join('');
}

export function flagsHtml(): string {
  return FLAGS.map(
    (f) =>
      `<button type="button" class="flag" data-flag="${f.flag}" aria-pressed="false" title="${escapeHtml(f.description)}"><span class="flag-letter mono">${f.flag}</span><span class="flag-name">${escapeHtml(f.name)}</span></button>`,
  ).join('');
}

export function cheatSheetHtml(): string {
  return CHEAT_SHEET.map((section) => {
    const target = section.target ?? 'pattern';
    const items = section.items
      .map(
        ([token, meaning]) =>
          `<li><button type="button" class="cheat-item" data-insert="${escapeHtml(token)}" data-target="${target}"><code class="mono">${escapeHtml(token)}</code><span>${escapeHtml(meaning)}</span></button></li>`,
      )
      .join('');
    return `<section class="cheat-section"><h3 class="cheat-title">${escapeHtml(section.title)}</h3><ul class="cheat-list">${items}</ul></section>`;
  }).join('');
}

/** The syntax-coloured pattern behind the transparent pattern field. The trailing space keeps the last line's height. */
export function patternHtml(tokens: readonly Token[]): string {
  return `${tokens.map((t, i) => `<span class="tok k-${t.kind}" data-token="${i}">${escapeHtml(t.text)}</span>`).join('')} `;
}

/**
 * The Explain list. When the pattern does not compile, a note says so and every token from the first one the
 * tokenizer could not read is marked as unreliable.
 */
export function explainHtml(tokens: readonly Token[], broken: boolean): string {
  if (tokens.length === 0) return `<li class="empty-note">${TEXT.explainEmpty}</li>`;
  const firstInvalid = tokens.findIndex((t) => t.kind === 'invalid');
  const items = tokens.map((t, i) => {
    const doubtful = broken && firstInvalid >= 0 && i > firstInvalid ? ' is-doubtful' : '';
    return `<li class="explain-item${doubtful}" data-token="${i}" style="--depth:${t.depth}"><code class="tok-chip k-${t.kind} mono">${escapeHtml(t.text)}</code><span class="explain-text">${escapeHtml(t.description)}</span></li>`;
  });
  const note = broken ? `<li class="explain-note">${icons.alert}<span>${TEXT.explainBroken}</span></li>` : '';
  return note + items.join('');
}

/** The highlight layer behind the test text. The trailing space keeps a final empty line's height. */
export function highlightsHtml(text: string, matches: readonly MatchInfo[]): string {
  if (matches.length === 0) return `${escapeHtml(text)} `;
  const html = segmentText(text, matches)
    .map((s) => {
      if (s.empty) return `<mark class="hl hl-empty m${s.match % 2}"></mark>`;
      if (s.match < 0) return escapeHtml(s.text);
      const group = s.group > 0 ? ` g ${groupClass(s.group)}` : '';
      return `<mark class="hl m${s.match % 2}${group}">${escapeHtml(s.text)}</mark>`;
    })
    .join('');
  return `${html} `;
}

const groupLabel = (group: GroupDef): string => (group.name ? escapeHtml(group.name) : `group ${group.number}`);

export function legendHtml(groups: readonly GroupDef[]): string {
  return groups
    .slice(0, MAX_LEGEND)
    .map((g) => `<span class="legend-item"><span class="gdot ${groupClass(g.number)}"></span>${groupLabel(g)}</span>`)
    .join('');
}

const emptyNote = (text: string): string => `<li class="empty-note">${text}</li>`;

/** The Matches list; group names come from the tokenizer, which numbers groups as the engine does. */
export function matchesHtml(result: MatchResult, groups: readonly GroupDef[], global: boolean): string {
  if (result.matches.length === 0) return emptyNote(global ? TEXT.noMatch : `${TEXT.noMatch} ${TEXT.onlyFirstMatch}`);
  const items = result.matches.slice(0, MAX_LISTED).map((m, i) => {
    const rows = m.groups
      .map((g) => {
        const name = groups[g.number - 1]?.name;
        const value =
          g.value === undefined
            ? `<span class="undef">${TEXT.notTakingPart}</span>`
            : `<code class="mono">${visible(g.value) || `<span class="ws">${TEXT.empty}</span>`}</code>`;
        return `<tr><th scope="row"><span class="gdot ${groupClass(g.number)}"></span>${g.number}</th><td class="gname">${name ? escapeHtml(name) : ''}</td><td>${value}</td></tr>`;
      })
      .join('');
    const table = rows ? `<table class="groups"><tbody>${rows}</tbody></table>` : '';
    const text = visible(m.text) || `<span class="ws">${TEXT.emptyMatch}</span>`;
    return `<li class="match"><button type="button" class="match-head" data-start="${m.index}" data-end="${m.end}" aria-label="Match ${i + 1} at ${m.index} to ${m.end}, select it in the text"><span class="match-num m${i % 2}">${i + 1}</span><code class="match-text mono">${text}</code><span class="match-pos mono">${m.index}–${m.end}</span></button>${table}</li>`;
  });
  const more = result.total > MAX_LISTED ? emptyNote(`Showing the first ${MAX_LISTED} of ${matchCount(result)} matches.`) : '';
  return items.join('') + more;
}

export const matchesEmptyHtml = (): string => emptyNote(TEXT.matchesEmpty);
export const matchesStoppedHtml = (): string => emptyNote(TEXT.stopped);
export const matchesFailedHtml = (): string => emptyNote(TEXT.failed);

/** The replace result with the replaced parts marked. */
export function replaceHtml(parts: readonly ReplacePart[]): string {
  return parts.map((p) => (p.replaced ? `<mark class="rep">${escapeHtml(p.text)}</mark>` : escapeHtml(p.text))).join('');
}

export const errorHtml = (message: string): string => `${icons.alert}<span>${escapeHtml(message)}</span>`;

export const timeoutHtml = (): string =>
  `${icons.clock}<span>Stopped after ${TIMEOUT_MS / 1000} s: this pattern backtracks too much on this text (catastrophic backtracking). Nested repetition like <code>(a+)+</code> tries exponentially many ways to match; make the repetition unambiguous, for example <code>a+</code>.</span>`;

export const crashHtml = (message: string): string =>
  `${icons.alert}<span>Matching failed in the background worker (${escapeHtml(message)}). Change the pattern or the text to try again.</span>`;
