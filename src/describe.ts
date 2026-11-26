/**
 * The plain-English wording of the explainer. `tokenize.ts` finds the tokens; every sentence it shows comes from here.
 * Phrases are lower case so they can sit inside a sentence or a set list; descriptions are full sentences.
 */

export const CLASS_ESCAPES: Record<string, string> = {
  d: 'a digit (0–9)',
  D: 'any character that is not a digit',
  w: 'a word character (letter, digit or underscore)',
  W: 'any character that is not a word character',
  s: 'a whitespace character (space, tab, line break…)',
  S: 'any character that is not whitespace',
};

export const CONTROL_ESCAPES: Record<string, string> = {
  n: 'a line feed (new line)',
  r: 'a carriage return',
  t: 'a tab',
  f: 'a form feed',
  v: 'a vertical tab',
};

const FLAG_NAMES: Record<string, string> = {
  i: 'ignore case',
  m: 'multiline',
  s: 'dot matches line breaks',
};

const flagNames = (flags: string): string => [...flags].map((f) => FLAG_NAMES[f] ?? f).join(', ');

/** How many items of a long set are listed before "and N more". */
const SET_ITEMS_LISTED = 8;

export const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export function describeChar(ch: string): string {
  if (ch === ' ') return 'a space';
  const code = ch.codePointAt(0) ?? 0;
  if (code < 32 || code === 127) return `the control character U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  return `“${ch}”`;
}

function times(n: number): string {
  return n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`;
}

const INTERSECTION = 'intersected with';
const SUBTRACTION = 'minus';
const OPERATORS = new Set([INTERSECTION, SUBTRACTION]);

/**
 * Lists set items. Items combined with -- or && (v flag) are kept in order with the operator between them; plain
 * lists drop repeats and are shortened when long.
 */
function setList(items: readonly string[]): { list: string; count: number } {
  if (items.some((item) => OPERATORS.has(item))) {
    let list = '';
    items.forEach((item, k) => {
      const joiner = k === 0 ? '' : OPERATORS.has(item) || OPERATORS.has(items[k - 1]) ? ' ' : ', ';
      list += joiner + item;
    });
    return { list, count: items.length };
  }
  const unique = [...new Set(items)];
  const list =
    unique.length > SET_ITEMS_LISTED
      ? `${unique.slice(0, SET_ITEMS_LISTED).join(', ')} and ${unique.length - SET_ITEMS_LISTED} more`
      : unique.join(', ');
  return { list, count: unique.length };
}

/** Phrases for escapes and set items. */
export const phrase = {
  trailingBackslash: 'a trailing backslash (incomplete escape)',
  backspace: 'a backspace character',
  wordBoundary: 'a word boundary',
  notWordBoundary: 'a position that is not a word boundary',
  nul: 'the NUL character',
  intersection: INTERSECTION,
  subtraction: SUBTRACTION,
  hex: (ch: string, hex: string): string => `${describeChar(ch)} (hex ${hex.toUpperCase()})`,
  codePoint: (ch: string, hex: string): string => `${describeChar(ch)} (code point U+${hex.toUpperCase()})`,
  codeUnit: (ch: string, hex: string): string => `${describeChar(ch)} (U+${hex.toUpperCase()})`,
  control: (letter: string): string => `the control character Ctrl+${letter.toUpperCase()}`,
  controlCode: (code: number): string => describeChar(String.fromCharCode(code)),
  lonelyBackslash: 'a backslash (\\c without a letter stands for a plain backslash)',
  strings: (list: readonly string[]): string =>
    list.length === 1 ? `the string “${list[0]}”` : `one of the strings ${list.map((t) => `“${t}”`).join(', ')}`,
  /** A set nested in another (v flag). */
  set(items: readonly string[], negated: boolean): string {
    if (items.length === 0) return negated ? '(any character)' : '(nothing)';
    return `(${negated ? 'anything except' : 'one of'} ${setList(items).list})`;
  },
  property(negated: boolean, body: string): string {
    const [name, value] = body.split('=');
    const what = value ? `${name.replace(/_/g, ' ')} “${value.replace(/_/g, ' ')}”` : `“${body.replace(/_/g, ' ')}”`;
    return `a character ${negated ? 'without' : 'with'} the Unicode property ${what}`;
  },
  namedBackreference: (name: string): string => `the same text that the group “${name}” matched`,
  backreference: (digits: string): string => `the same text that group ${digits} matched`,
  escapedChar: (ch: string): string => `the character ${describeChar(ch)} (escaped)`,
  range: (from: string, to: string): string => `${from} to ${to}`,
};

/** Full-sentence descriptions of tokens. */
export const describe = {
  escape: (text: string): string => `Match ${text}`,
  boundary: (text: string): string => capitalize(text),
  nonCapturingGroup: 'Start a non-capturing group (groups items without saving the match)',
  lookahead: 'Start a lookahead: what follows must come next, without consuming it',
  negativeLookahead: 'Start a negative lookahead: what follows must not come next',
  lookbehind: 'Start a lookbehind: what follows must come just before this position',
  negativeLookbehind: 'Start a negative lookbehind: what follows must not come just before this position',
  namedGroup: (n: number, name: string): string => `Start capturing group #${n}, named “${name}”`,
  group: (n: number): string => `Start capturing group #${n}`,
  groupEnd: (label: string): string => `End of ${label}`,
  modifierGroup(on: string, off: string): string {
    const parts = [on && `turns on ${flagNames(on)}`, off && `turns off ${flagNames(off)}`].filter(Boolean).join(' and ');
    return `Start a group that ${parts || 'changes no flags'} inside it`;
  },
  alternation: 'Or: alternatively, match what follows instead',
  start: (multiline: boolean): string => (multiline ? 'Start of a line' : 'Start of the text'),
  end: (multiline: boolean): string => (multiline ? 'End of a line' : 'End of the text'),
  dot: (dotAll: boolean): string => (dotAll ? 'Any character, including line breaks' : 'Any character except a line break'),
  literal: (text: string): string =>
    [...text].length === 1 ? `Match the character ${describeChar(text)}` : `Match the text “${text}”`,
  quantifier(min: number, max: number, lazy: boolean): string {
    let range: string;
    if (min === 0 && max === Infinity) range = 'zero or more times';
    else if (min === 1 && max === Infinity) range = 'one or more times';
    else if (min === 0 && max === 1) range = 'optionally (zero or one time)';
    else if (max === Infinity) range = `at least ${times(min)}`;
    else if (min === max) range = `exactly ${times(min)}`;
    else range = `between ${min} and ${max} times`;
    const greed = min === max ? '' : lazy ? ', as few as possible (lazy)' : ', as many as possible';
    return `Repeat the previous item ${range}${greed}`;
  },
  set(items: readonly string[], negated: boolean): string {
    if (items.length === 0) return negated ? 'Any single character (an empty negated set)' : 'Nothing (an empty set never matches)';
    const { list, count } = setList(items);
    if (negated) return `Any one character except ${list}`;
    return count === 1 ? `One character: ${list}` : `One character from: ${list}`;
  },
};

/** Descriptions of the parts the explainer cannot read; the engine reports the actual error. */
export const problem = {
  trailingBackslash: 'A backslash at the end with nothing to escape',
  unclosedSet: 'An unclosed character set: add ] to close it',
  unfinishedGroupName: 'An unfinished group name: finish the name, then close it with >',
  unknownGroup: 'Unrecognised group syntax after (?',
  unmatchedClose: 'A closing parenthesis without a matching opening one',
  nothingToRepeat: 'Nothing to repeat: a quantifier must follow a character, set or group',
};

/** Labels for "End of …" when a group closes. */
export const groupLabel = {
  nonCapturing: 'non-capturing group',
  lookahead: 'lookahead',
  negativeLookahead: 'negative lookahead',
  lookbehind: 'lookbehind',
  negativeLookbehind: 'negative lookbehind',
  named: (name: string, n: number): string => `group “${name}” (#${n})`,
  numbered: (n: number): string => `group #${n}`,
  modifier: 'modifier group',
  unfinished: 'the unfinished group',
  unknown: 'group',
};
