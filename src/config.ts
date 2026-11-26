/** Limits and timings in one place. */

/** A match that runs longer than this is stopped by terminating the worker (catastrophic backtracking). */
export const TIMEOUT_MS = 1500;

/** At most this many matches are kept with their groups; more are only counted. */
export const MATCH_LIMIT = 5000;

/** Counting stops at MATCH_LIMIT × this, so a huge text cannot keep the worker busy forever. */
export const SCAN_LIMIT_FACTOR = 4;

/** At most this many matches are listed in the Matches tab. */
export const MAX_LISTED = 300;

/** At most this many groups are named in the legend under the test text. */
export const MAX_LEGEND = 12;

/** Group underline colours cycle through this many CSS classes (g1 … g6). */
export const GROUP_COLOURS = 6;

/** Wait after the last keystroke before matching. */
export const UPDATE_DELAY_MS = 90;

/** Wait after the last change before writing the URL hash. */
export const HASH_DELAY_MS = 400;

export const TOAST_MS = 1800;

/** Above this length a copied share link may be too long for some chat apps; the toast says so. */
export const LONG_LINK = 8000;
