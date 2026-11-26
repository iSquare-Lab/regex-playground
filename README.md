# Regex Playground

![Regex Playground in the dark theme: an ISO date pattern with every match and named group highlighted in the text, and the list of matches with their groups](docs/screenshot-dark.png)

Regex Playground is a fast, friendly place to write and test JavaScript regular expressions.

Screenshots: [dark](docs/screenshot-dark.png) and [light, with the Explain tab](docs/screenshot-light.png).

- **Live highlighting**: every match in the test text is highlighted as you type, and each capturing group is
  underlined in its own colour (innermost group wins when groups nest). Zero-length matches show as a thin marker.
- **Match list** with positions and every group, numbered and named; groups that did not take part are marked.
  Click a match to select it in the text.
- **Flags** as named toggles: `g`, `i`, `m`, `s`, `u`, `v` (`u` and `v` exclude each other) and `y`.
- **Replace preview** with `$1`, `$<name>`, `$&`, `` $` ``, `$'` and `$$`, following the ECMAScript rules exactly;
  replaced parts are highlighted in the result.
- **Explain**: a plain-English description of every token, indented by group depth; the pattern itself is
  syntax-coloured, and hovering an explanation highlights its token. When the pattern does not compile, the parts the
  explainer cannot read (an unfinished group name, an unclosed set, a quantifier with nothing to repeat…) are marked,
  and what follows them is dimmed.
- **Cheat sheet**: characters, anchors, quantifiers, groups, lookaround and replacement tokens; click one to insert it.
- **Examples**: ISO date (the start page), e-mail address, URL, hex colour, 24-hour time, IPv4, repeated words, Markdown
  links, trailing whitespace and a catastrophic backtracking demo.
- **Errors** from the engine are shown in plain view under the pattern.
- **Safe matching**: patterns run in a Web Worker. If a match takes longer than 1.5 seconds (catastrophic backtracking,
  such as `^(a+)+$` on a long run of `a` followed by `!`), the worker is terminated and the page explains why. If the
  worker fails, the page says so and the next change starts a fresh one; if it cannot start at all, matching runs on
  the page.
- **Share**: the URL hash always holds the pattern, flags, test text and replacement; the Share button copies the link.
- Light and dark themes (follows the system until you pick one), keyboard friendly (`/` focuses the pattern), works
  from 320 px wide. The pattern field wraps long patterns instead of scrolling sideways, but stays one line: Enter does
  nothing and pasted line breaks are dropped.

Matching uses the browser's own `RegExp` engine, so the results are exactly what your JavaScript code will get.
Nothing is sent anywhere; only the theme choice is stored (localStorage key `regex-playground:theme`).

## Run it

Node 22 or newer.

```sh
npm ci
npm run dev        # local development server
npm test           # unit tests (Vitest)
npm run lint       # oxlint
npm run typecheck  # tsc --noEmit
npm run build      # type-check and build to dist/
npm run preview    # serve dist/
```

## Code map

- `src/main.ts`: page state, the update loop and event wiring.
- `src/tokenize.ts`: splits a pattern into tokens and capturing groups (numbered as the engine numbers them); marks the
  parts it cannot read as `invalid`.
- `src/describe.ts`: every sentence of the explainer.
- `src/matcher.ts`: matching with JavaScript semantics (all matches with `g`, the first one without) using one `RegExp`
  with the `d` flag for group positions, and the replacement expansion (`GetSubstitution` from the ECMAScript
  specification). It never throws: errors come back as values.
- `src/worker-client.ts`: runs matches in the worker, one at a time, with the timeout and the recovery from a failed
  worker. `src/match.worker.ts` is the worker itself.
- `src/plan.ts`: decides how the current state is answered (nothing typed, invalid, a fast example matched at once, or
  the worker), and drops answers that belong to an older state.
- `src/render.ts`: builds the HTML for the highlights, match list, explanation, status and messages (pure functions).
- `src/highlight.ts`: splits the text into match and group segments for the highlight layer.
- `src/share.ts`: URL hash format (base64url JSON).
- `src/config.ts`: limits and timings (timeout, match limit, list sizes, delays).
- `src/tabs.ts`, `src/toast.ts`, `src/theme.ts`: the results tabs, the copy toast and the theme toggle.
- `tests/`: the tokenizer and explanations, matching and the match limit, replacement (checked against
  `String.prototype.replace`), highlighting, sharing, the worker client (timeout, a failed worker, no worker, a fast
  example replacing a slow one), the match plan and the rendered HTML.

`icon.svg` is the one icon file: the listing icon, the favicon and the logo in the top bar all come from it.
`docs/icon.png` is a 512 px rendering of it; `docs/` also holds the screenshots.

## Sources and licences

- Replacement rules: ECMAScript 2025 Language Specification, GetSubstitution.
- Fonts: Geist and Geist Mono, bundled through `@fontsource-variable` packages, SIL Open Font License 1.1.
- Icons: redrawn from Lucide (ISC licence).
- Example texts were written for this app and use reserved example domains and private or documentation IP addresses.

The licence texts for the fonts and icons are in [`public/THIRD_PARTY_NOTICES.txt`](public/THIRD_PARTY_NOTICES.txt).
The build copies it to the site root, and the page footer links to it.

## Licence

MIT, see [LICENSE](LICENSE). Copyright (c) 2026 iSquare Lab.
