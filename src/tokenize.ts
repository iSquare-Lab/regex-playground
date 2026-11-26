/**
 * Splits a JavaScript regular expression into tokens, each with a plain-English description (worded in describe.ts).
 * It is lenient: it never throws, and parts it cannot read become `invalid` tokens. The exact syntax error always
 * comes from the RegExp constructor; the tokenizer only marks where the explanation stops making sense.
 */
import { CLASS_ESCAPES, CONTROL_ESCAPES, describe, describeChar, groupLabel, phrase, problem } from './describe';

export type TokenKind =
  | 'literal'
  | 'escape'
  | 'class'
  | 'set'
  | 'anchor'
  | 'boundary'
  | 'group-open'
  | 'group-close'
  | 'lookaround'
  | 'quantifier'
  | 'alternation'
  | 'backreference'
  | 'dot'
  | 'property'
  | 'invalid';

export interface Token {
  start: number;
  end: number;
  text: string;
  kind: TokenKind;
  description: string;
  /** Nesting depth (0 = top level). */
  depth: number;
}

export interface GroupDef {
  number: number;
  name?: string;
}

export interface Tokenized {
  tokens: Token[];
  /** Capturing groups in order, numbered as the engine numbers them. */
  groups: GroupDef[];
}

/** Tokens a quantifier cannot follow: the engine reports "Nothing to repeat". */
const NOT_REPEATABLE = new Set<TokenKind>(['group-open', 'lookaround', 'alternation', 'quantifier', 'anchor', 'boundary', 'invalid']);

/** Counts capturing groups, so backreferences like \12 can be told apart from octal escapes. */
function countCaptures(pattern: string): number {
  let count = 0;
  let inSet = false;
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '\\') {
      i += 1;
    } else if (inSet) {
      if (ch === ']') inSet = false;
    } else if (ch === '[') {
      inSet = true;
    } else if (ch === '(') {
      if (pattern[i + 1] !== '?') count += 1;
      else if (pattern[i + 2] === '<' && pattern[i + 3] !== '=' && pattern[i + 3] !== '!') count += 1;
    }
  }
  return count;
}

interface EscapeResult {
  length: number;
  kind: TokenKind;
  /** Lower-case phrase, used inside sets and in a sentence. */
  phrase: string;
}

/** Reads an escape sequence starting at `i` (which points at the backslash). */
function readEscape(pattern: string, i: number, unicode: boolean, inSet: boolean, captureCount: number): EscapeResult {
  const next = pattern[i + 1];
  if (next === undefined) return { length: 1, kind: 'invalid', phrase: phrase.trailingBackslash };
  if (CLASS_ESCAPES[next]) return { length: 2, kind: 'class', phrase: CLASS_ESCAPES[next] };
  if (CONTROL_ESCAPES[next]) return { length: 2, kind: 'escape', phrase: CONTROL_ESCAPES[next] };
  if (next === 'b') {
    return inSet ? { length: 2, kind: 'escape', phrase: phrase.backspace } : { length: 2, kind: 'boundary', phrase: phrase.wordBoundary };
  }
  if (next === 'B' && !inSet) return { length: 2, kind: 'boundary', phrase: phrase.notWordBoundary };
  if (next === '0' && !/[0-9]/.test(pattern[i + 2] ?? '')) return { length: 2, kind: 'escape', phrase: phrase.nul };
  if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(pattern.slice(i + 2, i + 4))) {
    const hex = pattern.slice(i + 2, i + 4);
    return { length: 4, kind: 'escape', phrase: phrase.hex(String.fromCharCode(Number.parseInt(hex, 16)), hex) };
  }
  if (next === 'u') {
    if (pattern[i + 2] === '{' && unicode) {
      const close = pattern.indexOf('}', i + 3);
      const hex = close > 0 ? pattern.slice(i + 3, close) : '';
      if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
        const cp = Number.parseInt(hex, 16);
        const ch = cp <= 0x10ffff ? String.fromCodePoint(cp) : '?';
        return { length: close - i + 1, kind: 'escape', phrase: phrase.codePoint(ch, hex) };
      }
    }
    const hex = pattern.slice(i + 2, i + 6);
    if (/^[0-9a-fA-F]{4}$/.test(hex)) {
      return { length: 6, kind: 'escape', phrase: phrase.codeUnit(String.fromCharCode(Number.parseInt(hex, 16)), hex) };
    }
  }
  if (next === 'c' && /[a-zA-Z]/.test(pattern[i + 2] ?? '')) {
    return { length: 3, kind: 'escape', phrase: phrase.control(pattern[i + 2]) };
  }
  if ((next === 'p' || next === 'P') && unicode && pattern[i + 2] === '{') {
    const close = pattern.indexOf('}', i + 3);
    if (close > 0) {
      return { length: close - i + 1, kind: 'property', phrase: phrase.property(next === 'P', pattern.slice(i + 3, close)) };
    }
  }
  if (!inSet && next === 'k' && pattern[i + 2] === '<') {
    const close = pattern.indexOf('>', i + 3);
    if (close > 0) {
      return { length: close - i + 1, kind: 'backreference', phrase: phrase.namedBackreference(pattern.slice(i + 3, close)) };
    }
  }
  if (!inSet && /[1-9]/.test(next)) {
    let digits = '';
    let j = i + 1;
    while (j < pattern.length && /[0-9]/.test(pattern[j])) digits += pattern[j++];
    // Use the longest prefix that names an existing group, as the engine does.
    while (digits.length > 1 && Number(digits) > captureCount) digits = digits.slice(0, -1);
    if (Number(digits) <= captureCount || unicode) {
      return { length: digits.length + 1, kind: 'backreference', phrase: phrase.backreference(digits) };
    }
  }
  return { length: 2, kind: 'escape', phrase: phrase.escapedChar(next) };
}

/** Reads a character set starting at `i` ("[") and returns its end and description. */
function readSet(
  pattern: string,
  i: number,
  unicode: boolean,
  vMode: boolean,
  captureCount: number,
): { end: number; closed: boolean; description: string } {
  let j = i + 1;
  const negated = pattern[j] === '^';
  if (negated) j += 1;
  const items: string[] = [];
  let nested = 0;
  const single = (): { text: string; length: number } | null => {
    if (j >= pattern.length) return null;
    if (pattern[j] === '\\') {
      const esc = readEscape(pattern, j, unicode, true, captureCount);
      return { text: esc.phrase, length: esc.length };
    }
    const ch = String.fromCodePoint(pattern.codePointAt(j) ?? 0);
    return { text: describeChar(ch), length: ch.length };
  };
  while (j < pattern.length) {
    const ch = pattern[j];
    if (ch === ']') {
      if (nested === 0) break;
      nested -= 1;
      j += 1;
      continue;
    }
    if (vMode && ch === '[') {
      nested += 1;
      items.push(phrase.nestedSet);
      j += 1;
      continue;
    }
    if (vMode && (pattern.startsWith('&&', j) || pattern.startsWith('--', j))) {
      items.push(pattern.startsWith('&&', j) ? phrase.intersection : phrase.subtraction);
      j += 2;
      continue;
    }
    const a = single();
    if (!a) break;
    j += a.length;
    if (pattern[j] === '-' && pattern[j + 1] !== undefined && pattern[j + 1] !== ']') {
      const save = j;
      j += 1;
      const b = single();
      if (b) {
        j += b.length;
        items.push(phrase.range(a.text, b.text));
        continue;
      }
      j = save;
    }
    items.push(a.text);
  }
  const closed = pattern[j] === ']';
  return { end: Math.min(j + 1, pattern.length), closed, description: closed ? describe.set(items, negated) : problem.unclosedSet };
}

function readQuantifier(pattern: string, i: number): { length: number; min: number; max: number } | null {
  const ch = pattern[i];
  if (ch === '*') return { length: 1, min: 0, max: Infinity };
  if (ch === '+') return { length: 1, min: 1, max: Infinity };
  if (ch === '?') return { length: 1, min: 0, max: 1 };
  if (ch === '{') {
    const m = /^\{(\d+)(,(\d*))?\}/.exec(pattern.slice(i));
    if (!m) return null;
    const min = Number(m[1]);
    const max = m[2] === undefined ? min : m[3] === '' ? Infinity : Number(m[3]);
    return { length: m[0].length, min, max };
  }
  return null;
}

interface GroupOpen {
  length: number;
  kind: TokenKind;
  description: string;
  label: string;
  /** Set for capturing groups. */
  name?: string;
  capturing?: boolean;
}

/** Reads the opening of a group at `i` ("("). `next` is the number the group gets if it captures. */
function readGroupOpen(pattern: string, i: number, next: number): GroupOpen {
  const fixed: [string, TokenKind, string, string][] = [
    ['(?:', 'group-open', describe.nonCapturingGroup, groupLabel.nonCapturing],
    ['(?=', 'lookaround', describe.lookahead, groupLabel.lookahead],
    ['(?!', 'lookaround', describe.negativeLookahead, groupLabel.negativeLookahead],
    ['(?<=', 'lookaround', describe.lookbehind, groupLabel.lookbehind],
    ['(?<!', 'lookaround', describe.negativeLookbehind, groupLabel.negativeLookbehind],
  ];
  for (const [opener, kind, description, label] of fixed) {
    if (pattern.startsWith(opener, i)) return { length: opener.length, kind, description, label };
  }
  if (pattern.startsWith('(?<', i)) {
    // A name runs up to ">"; stopping at a parenthesis keeps "(?<x)" from swallowing the rest of the pattern.
    const m = /^\(\?<([^<>()]*)(>?)/.exec(pattern.slice(i)) as RegExpExecArray;
    const name = m[1];
    if (m[2] === '>' && name !== '') {
      return { length: m[0].length, kind: 'group-open', description: describe.namedGroup(next, name), label: groupLabel.named(name, next), name, capturing: true };
    }
    return { length: m[0].length, kind: 'invalid', description: problem.unfinishedGroupName, label: groupLabel.unfinished };
  }
  if (pattern[i + 1] === '?') {
    const m = /^\(\?([a-z]*)(?:-([a-z]*))?:/.exec(pattern.slice(i));
    if (m) return { length: m[0].length, kind: 'group-open', description: describe.modifierGroup(m[1] ?? '', m[2] ?? ''), label: groupLabel.modifier };
    return { length: 2, kind: 'invalid', description: problem.unknownGroup, label: groupLabel.unknown };
  }
  return { length: 1, kind: 'group-open', description: describe.group(next), label: groupLabel.numbered(next), capturing: true };
}

export function tokenize(pattern: string, flags = ''): Tokenized {
  const unicode = flags.includes('u') || flags.includes('v');
  const vMode = flags.includes('v');
  const multiline = flags.includes('m');
  const dotAll = flags.includes('s');
  const captureCount = countCaptures(pattern);
  const tokens: Token[] = [];
  const groups: GroupDef[] = [];
  const stack: string[] = [];
  let i = 0;

  const push = (start: number, end: number, kind: TokenKind, description: string, depth = stack.length): void => {
    tokens.push({ start, end, text: pattern.slice(start, end), kind, description, depth });
  };

  while (i < pattern.length) {
    const ch = pattern[i];
    const start = i;

    if (ch === '\\') {
      const esc = readEscape(pattern, i, unicode, false, captureCount);
      const description =
        esc.kind === 'invalid' ? problem.trailingBackslash : esc.kind === 'boundary' ? describe.boundary(esc.phrase) : describe.escape(esc.phrase);
      push(start, i + esc.length, esc.kind, description);
      i += esc.length;
      continue;
    }

    if (ch === '[') {
      const set = readSet(pattern, i, unicode, vMode, captureCount);
      push(start, set.end, set.closed ? 'set' : 'invalid', set.description);
      i = set.end;
      continue;
    }

    if (ch === '(') {
      const open = readGroupOpen(pattern, i, groups.length + 1);
      if (open.capturing) groups.push(open.name === undefined ? { number: groups.length + 1 } : { number: groups.length + 1, name: open.name });
      push(start, i + open.length, open.kind, open.description);
      stack.push(open.label);
      i += open.length;
      continue;
    }

    if (ch === ')') {
      const label = stack.pop();
      if (label === undefined) push(start, i + 1, 'invalid', problem.unmatchedClose);
      else push(start, i + 1, 'group-close', describe.groupEnd(label), stack.length);
      i += 1;
      continue;
    }

    if (ch === '|') {
      push(start, i + 1, 'alternation', describe.alternation);
      i += 1;
      continue;
    }

    if (ch === '^' || ch === '$') {
      push(start, i + 1, 'anchor', ch === '^' ? describe.start(multiline) : describe.end(multiline));
      i += 1;
      continue;
    }

    if (ch === '.') {
      push(start, i + 1, 'dot', describe.dot(dotAll));
      i += 1;
      continue;
    }

    const quant = readQuantifier(pattern, i);
    if (quant) {
      const lazy = pattern[i + quant.length] === '?';
      const length = quant.length + (lazy ? 1 : 0);
      const prev = tokens.at(-1);
      if (!prev || NOT_REPEATABLE.has(prev.kind)) {
        push(start, i + length, 'invalid', problem.nothingToRepeat);
        i += length;
        continue;
      }
      // A quantifier applies to one character only: split it off a longer literal.
      if (prev.kind === 'literal' && prev.text.length > 1 && prev.end === i) {
        const chars = [...prev.text];
        const last = chars.pop() as string;
        prev.text = chars.join('');
        prev.end -= last.length;
        prev.description = describe.literal(prev.text);
        tokens.push({ start: prev.end, end: i, text: last, kind: 'literal', description: describe.literal(last), depth: prev.depth });
      }
      push(start, i + length, 'quantifier', describe.quantifier(quant.min, quant.max, lazy));
      i += length;
      continue;
    }

    // Plain characters: merge runs into one literal token.
    const char = String.fromCodePoint(pattern.codePointAt(i) ?? 0);
    const prev = tokens.at(-1);
    if (prev && prev.kind === 'literal' && prev.end === i && prev.depth === stack.length) {
      prev.text += char;
      prev.end += char.length;
      prev.description = describe.literal(prev.text);
    } else {
      push(start, i + char.length, 'literal', describe.literal(char));
    }
    i += char.length;
  }

  return { tokens, groups };
}
