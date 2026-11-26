import type { MatchRequest } from './worker-client';

/**
 * How the page answers the current state:
 * - `empty`: nothing typed yet (the empty pattern would match everywhere, which is not what an empty field means);
 * - `invalid`: the engine rejects the pattern or flags;
 * - `now`: a built-in example known to be fast, matched on the page at once so the first paint is complete;
 * - `worker`: anything else, matched in the worker under the timeout.
 * Every outcome but `worker` must stop a request still in flight, or its answer or timeout would overwrite this one.
 */
export type MatchPlan = 'empty' | 'invalid' | 'now' | 'worker';

/** The built-in example that is slow on purpose. */
export const SLOW_PRESET = 'backtracking';

export function planMatch(request: MatchRequest, compiles: boolean, immediate: boolean, presetId: string | null): MatchPlan {
  if (request.pattern === '') return 'empty';
  if (!compiles) return 'invalid';
  if (immediate && presetId !== null && presetId !== SLOW_PRESET) return 'now';
  return 'worker';
}

/** True when an answer is for exactly this state; anything older is dropped (a newer request follows). */
export const sameRequest = (a: MatchRequest, b: MatchRequest): boolean =>
  a.pattern === b.pattern && a.flags === b.flags && a.text === b.text && a.replacement === b.replacement;
