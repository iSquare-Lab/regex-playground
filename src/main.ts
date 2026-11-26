import './style.css';
import { FLAGS } from './cheatsheet';
import { HASH_DELAY_MS, LONG_LINK, TIMEOUT_MS, UPDATE_DELAY_MS } from './config';
import { icons } from './icons';
import { compile, runMatch, type MatchError, type MatchResult } from './matcher';
import { planMatch, sameRequest } from './plan';
import { DEFAULT_PRESET, PRESETS } from './presets';
import {
  TEXT,
  cheatSheetHtml,
  crashHtml,
  errorHtml,
  explainHtml,
  flagsHtml,
  highlightsHtml,
  legendHtml,
  matchCount,
  matchesEmptyHtml,
  matchesFailedHtml,
  matchesHtml,
  matchesStoppedHtml,
  patternHtml,
  presetOptionsHtml,
  replaceHtml,
  resultStatus,
  timeoutHtml,
  type Status,
} from './render';
import { decodeShare, encodeShare } from './share';
import { initTabs } from './tabs';
import { initTheme, type Theme } from './theme';
import { copyText, toast } from './toast';
import { tokenize, type GroupDef, type Tokenized } from './tokenize';
import { MatchClient, type MatchRequest } from './worker-client';

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
};

const els = {
  preset: $<HTMLSelectElement>('preset'),
  share: $<HTMLButtonElement>('share'),
  theme: $<HTMLButtonElement>('theme'),
  pattern: $<HTMLTextAreaElement>('pattern'),
  patternBackdrop: $<HTMLDivElement>('pattern-backdrop'),
  flagsText: $<HTMLSpanElement>('flags-text'),
  flags: $<HTMLDivElement>('flags'),
  error: $<HTMLParagraphElement>('pattern-error'),
  text: $<HTMLTextAreaElement>('text'),
  highlights: $<HTMLDivElement>('highlights'),
  legend: $<HTMLDivElement>('legend'),
  status: $<HTMLSpanElement>('status'),
  replacement: $<HTMLInputElement>('replacement'),
  output: $<HTMLPreElement>('output'),
  copyOutput: $<HTMLButtonElement>('copy-output'),
  matchCount: $<HTMLSpanElement>('match-count'),
  matchList: $<HTMLOListElement>('match-list'),
  explainList: $<HTMLOListElement>('explain-list'),
  cheat: $<HTMLDivElement>('cheat'),
};

/* ---------- static parts ---------- */

for (const slot of document.querySelectorAll<HTMLElement>('[data-icon]')) {
  slot.outerHTML = icons[slot.dataset.icon as keyof typeof icons] ?? '';
}
$('timeout-seconds').textContent = String(TIMEOUT_MS / 1000);
els.preset.innerHTML = presetOptionsHtml(PRESETS);
els.flags.innerHTML = flagsHtml();
els.cheat.innerHTML = cheatSheetHtml();
initTabs($('tablist'));

/* ---------- state ---------- */

const state = {
  pattern: DEFAULT_PRESET.pattern,
  flags: DEFAULT_PRESET.flags,
  text: DEFAULT_PRESET.text,
  replacement: DEFAULT_PRESET.replacement,
};

const currentRequest = (): MatchRequest => ({ pattern: state.pattern, flags: state.flags, text: state.text, replacement: state.replacement });

let tokenized: Tokenized = { tokens: [], groups: [] };
/** The groups of the pattern whose result is on its way, so names always fit the result shown. */
let requestGroups: readonly GroupDef[] = [];

function syncPresetSelect(): void {
  const preset = PRESETS.find(
    (p) => p.pattern === state.pattern && p.flags === state.flags && p.text === state.text && p.replacement === state.replacement,
  );
  els.preset.value = preset ? preset.id : 'custom';
}

function renderFlags(): void {
  for (const b of els.flags.querySelectorAll<HTMLButtonElement>('[data-flag]')) {
    b.setAttribute('aria-pressed', String(state.flags.includes(b.dataset.flag ?? '')));
  }
  els.flagsText.textContent = state.flags;
}

/* ---------- showing results ---------- */

function setStatus({ kind, text }: Status): void {
  els.status.className = `status status-${kind}`;
  els.status.textContent = text;
}

function syncTextScroll(): void {
  els.highlights.scrollTop = els.text.scrollTop;
  els.highlights.scrollLeft = els.text.scrollLeft;
}

function showMessage(html: string | null, invalidPattern = false): void {
  els.error.hidden = html === null;
  els.error.innerHTML = html ?? '';
  if (invalidPattern) els.pattern.setAttribute('aria-invalid', 'true');
  else els.pattern.removeAttribute('aria-invalid');
}

/** Shows the text without results; `listHtml` explains the empty Matches tab. */
function clearResults(listHtml: string): void {
  els.highlights.innerHTML = highlightsHtml(state.text, []);
  els.legend.innerHTML = '';
  els.matchCount.textContent = matchCount(null);
  els.matchList.innerHTML = listHtml;
  els.output.textContent = state.text;
}

function showResult(result: MatchResult | MatchError): void {
  if (!result.ok) {
    showMessage(errorHtml(result.error), true);
    setStatus({ kind: 'error', text: 'Pattern error' });
    clearResults('');
    return;
  }
  showMessage(null);
  setStatus(resultStatus(result, requestGroups.length));
  els.highlights.innerHTML = highlightsHtml(state.text, result.matches);
  syncTextScroll();
  els.legend.innerHTML = legendHtml(requestGroups);
  els.matchCount.textContent = matchCount(result);
  els.matchList.innerHTML = matchesHtml(result, requestGroups, state.flags.includes('g'));
  if (result.replaceParts) els.output.innerHTML = replaceHtml(result.replaceParts);
  else els.output.textContent = result.replaced ?? state.text;
}

const client = new MatchClient({
  createWorker: () => new Worker(new URL('./match.worker.ts', import.meta.url), { type: 'module' }),
  runLocally: (r) => runMatch(r.pattern, r.flags, r.text, r.replacement),
  timeoutMs: TIMEOUT_MS,
  onStart: () => setStatus({ kind: 'running', text: 'Matching…' }),
  // An answer for an older state is dropped: the state changed since, and its own request follows the typing pause.
  onResult: (result, request) => {
    if (sameRequest(request, currentRequest())) showResult(result);
  },
  onTimeout: () => {
    showMessage(timeoutHtml());
    setStatus({ kind: 'timeout', text: 'Stopped: too slow' });
    clearResults(matchesStoppedHtml());
  },
  onCrash: (message) => {
    showMessage(crashHtml(message));
    setStatus({ kind: 'error', text: 'Matching failed' });
    clearResults(matchesFailedHtml());
  },
});

/* ---------- update loop ---------- */

let updateTimer = 0;

function match(immediate: boolean): void {
  const compiled = compile(state.pattern, state.flags);
  const compiles = compiled instanceof RegExp;
  els.explainList.innerHTML = explainHtml(tokenized.tokens, !compiles);
  requestGroups = tokenized.groups;
  const request = currentRequest();
  const preset = PRESETS.find((p) => p.id === els.preset.value);
  switch (planMatch(request, compiles, immediate, preset?.id ?? null)) {
    case 'empty':
      client.cancel();
      showMessage(null);
      setStatus({ kind: 'none', text: TEXT.typePattern });
      clearResults(matchesEmptyHtml());
      break;
    case 'invalid':
      client.cancel();
      if (!compiles) showResult(compiled);
      break;
    case 'now':
      client.runNow(request);
      break;
    case 'worker':
      client.run(request);
      break;
  }
}

function update(immediate = false): void {
  tokenized = tokenize(state.pattern, state.flags);
  // The coloured pattern must follow every keystroke; matching waits for a pause in typing.
  els.patternBackdrop.innerHTML = patternHtml(tokenized.tokens);
  syncPresetSelect();
  scheduleHash();
  window.clearTimeout(updateTimer);
  if (immediate) match(true);
  else updateTimer = window.setTimeout(() => match(false), UPDATE_DELAY_MS);
}

/**
 * Textareas grow with their content, so they never scroll apart from the layer behind them. The test text has a
 * fractional line height, so it gets 2 px to spare against rounding; the pattern's line height is whole pixels.
 */
function autosize(el: HTMLTextAreaElement, spare = 0): void {
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + spare}px`;
}

function autosizeAll(): void {
  autosize(els.pattern);
  autosize(els.text, 2);
}

function loadInputs(): void {
  els.pattern.value = state.pattern;
  els.text.value = state.text;
  els.replacement.value = state.replacement;
  autosizeAll();
  renderFlags();
}

/* ---------- inputs ---------- */

els.preset.addEventListener('change', () => {
  const preset = PRESETS.find((p) => p.id === els.preset.value);
  if (!preset) return;
  Object.assign(state, { pattern: preset.pattern, flags: preset.flags, text: preset.text, replacement: preset.replacement });
  loadInputs();
  update(true);
});

els.flags.addEventListener('click', (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-flag]');
  if (!button) return;
  const flag = button.dataset.flag ?? '';
  const set = new Set(state.flags);
  if (set.has(flag)) set.delete(flag);
  else {
    set.add(flag);
    if (flag === 'u') set.delete('v');
    if (flag === 'v') set.delete('u');
  }
  // Keep the canonical order the engine reports.
  state.flags = FLAGS.map((f) => f.flag)
    .filter((f) => set.has(f))
    .join('');
  renderFlags();
  update();
});

// The pattern is one line that wraps on screen: Enter does nothing and pasted line breaks are dropped.
els.pattern.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) event.preventDefault();
});
els.pattern.addEventListener('input', () => {
  const el = els.pattern;
  if (/[\r\n]/.test(el.value)) {
    const caret = el.value.slice(0, el.selectionStart).replace(/[\r\n]/g, '').length;
    el.value = el.value.replace(/[\r\n]/g, '');
    el.setSelectionRange(caret, caret);
  }
  state.pattern = el.value;
  autosize(el);
  update();
});
// The field grows with the pattern, so it only scrolls in odd cases (such as zooming); keep the colours in step.
els.pattern.addEventListener('scroll', () => {
  els.patternBackdrop.scrollTop = els.pattern.scrollTop;
});

els.text.addEventListener('input', () => {
  state.text = els.text.value;
  // Keep the backdrop text in step while matching waits.
  els.highlights.textContent = `${state.text} `;
  autosize(els.text, 2);
  update();
});
els.text.addEventListener('scroll', syncTextScroll);

els.replacement.addEventListener('input', () => {
  state.replacement = els.replacement.value;
  update();
});

let lastWidth = 0;
new ResizeObserver(() => {
  const width = els.text.clientWidth;
  if (width !== lastWidth) {
    lastWidth = width;
    autosizeAll();
  }
  syncTextScroll();
}).observe(els.text);
// The web fonts change where lines wrap once they arrive.
void document.fonts?.ready.then(autosizeAll);

els.matchList.addEventListener('click', (event) => {
  const head = (event.target as HTMLElement).closest<HTMLButtonElement>('.match-head');
  if (!head) return;
  els.text.focus();
  els.text.setSelectionRange(Number(head.dataset.start), Number(head.dataset.end));
});

function highlightToken(index: number | null): void {
  for (const el of els.patternBackdrop.querySelectorAll('.tok.is-active')) el.classList.remove('is-active');
  if (index !== null) els.patternBackdrop.querySelector(`[data-token="${index}"]`)?.classList.add('is-active');
}
els.explainList.addEventListener('mouseover', (event) => {
  const item = (event.target as HTMLElement).closest<HTMLElement>('[data-token]');
  highlightToken(item ? Number(item.dataset.token) : null);
});
els.explainList.addEventListener('mouseleave', () => highlightToken(null));

els.cheat.addEventListener('click', (event) => {
  const item = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-insert]');
  if (!item) return;
  const input = item.dataset.target === 'replacement' ? els.replacement : els.pattern;
  // Multi-token rows ("\D \W \S") insert their first token.
  const token = (item.dataset.insert ?? '').split(' ')[0];
  input.setRangeText(token, input.selectionStart ?? input.value.length, input.selectionEnd ?? input.value.length, 'end');
  input.focus();
  input.dispatchEvent(new Event('input'));
});

els.copyOutput.addEventListener('click', () => void copyText(els.output.textContent ?? '', 'Result'));

/* ---------- share via URL hash ---------- */

let hashTimer = 0;
let lastHash = '';

function writeHash(): void {
  const hash = encodeShare(state);
  if (hash === lastHash) return;
  lastHash = hash;
  try {
    window.history.replaceState(null, '', `#${hash}`);
  } catch {
    // History may be unavailable in some embedded views; the Share button still copies a link.
  }
}

function scheduleHash(): void {
  window.clearTimeout(hashTimer);
  hashTimer = window.setTimeout(writeHash, HASH_DELAY_MS);
}

function loadFromHash(): boolean {
  const shared = decodeShare(window.location.hash);
  if (!shared) return false;
  Object.assign(state, shared);
  lastHash = window.location.hash.replace(/^#/, '');
  return true;
}

window.addEventListener('hashchange', () => {
  if (window.location.hash.replace(/^#/, '') === lastHash) return;
  if (loadFromHash()) {
    loadInputs();
    update(true);
  }
});

els.share.addEventListener('click', () => {
  writeHash();
  const url = `${window.location.origin}${window.location.pathname}#${encodeShare(state)}`;
  void copyText(url, url.length > LONG_LINK ? 'Long link' : 'Share link');
});

/* ---------- theme, shortcuts, start ---------- */

const toggleTheme = initTheme((theme: Theme) => {
  els.theme.innerHTML = theme === 'dark' ? icons.sun : icons.moon;
  els.theme.setAttribute('aria-label', theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme');
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = theme === 'dark' ? '#0e1117' : '#f5f6f8';
  }
});
els.theme.addEventListener('click', toggleTheme);

document.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement;
  const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
  if (event.key === '/' && !typing && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    els.pattern.focus();
    els.pattern.select();
  }
});

if (!loadFromHash() && window.location.hash.startsWith('#s=')) toast('This link could not be read, so the first example is shown');
loadInputs();
update(true);
