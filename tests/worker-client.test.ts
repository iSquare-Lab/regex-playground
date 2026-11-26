import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runMatch, type MatchError, type MatchResult } from '../src/matcher';
import { MatchClient, type MatchRequest, type WorkerLike, type WorkerReply, type WorkerRequest } from '../src/worker-client';

/** A worker that runs nothing by itself: tests answer, fail or hang it by hand. */
class FakeWorker implements WorkerLike {
  sent: WorkerRequest[] = [];
  terminated = false;
  #listeners: Record<string, ((event: never) => void)[]> = {};

  postMessage(message: WorkerRequest): void {
    this.sent.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: string, listener: (event: never) => void): void {
    (this.#listeners[type] ??= []).push(listener);
  }
  /** Answers the last request the way the real worker does. */
  answer(request = this.sent.at(-1) as WorkerRequest): void {
    const reply: WorkerReply = { id: request.id, result: runMatch(request.pattern, request.flags, request.text, request.replacement) };
    for (const l of this.#listeners.message ?? []) l({ data: reply } as never);
  }
  fail(message: string): void {
    for (const l of this.#listeners.error ?? []) l({ message, preventDefault: () => {} } as never);
  }
}

const request = (pattern: string, text = 'aaa'): MatchRequest => ({ pattern, flags: 'g', text, replacement: null });

function setup(options: { createWorker?: () => WorkerLike } = {}) {
  const workers: FakeWorker[] = [];
  const events: string[] = [];
  const results: (MatchResult | MatchError)[] = [];
  const answered: string[] = [];
  const crashes: string[] = [];
  const runLocally = vi.fn((r: MatchRequest) => runMatch(r.pattern, r.flags, r.text, r.replacement));
  const client = new MatchClient({
    createWorker:
      options.createWorker ??
      (() => {
        const w = new FakeWorker();
        workers.push(w);
        return w;
      }),
    runLocally,
    timeoutMs: 1500,
    onStart: () => events.push('start'),
    onResult: (r, req) => {
      events.push('result');
      results.push(r);
      answered.push(req.pattern);
    },
    onTimeout: () => events.push('timeout'),
    onCrash: (m) => {
      events.push('crash');
      crashes.push(m);
    },
  });
  return { client, workers, events, results, answered, crashes, runLocally };
}

const totals = (results: (MatchResult | MatchError)[]) => results.map((r) => (r.ok ? r.total : r.error));

describe('MatchClient', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a request to the worker and shows its answer', () => {
    const t = setup();
    t.client.run(request('a'));
    expect(t.events).toEqual(['start']);
    t.workers[0].answer();
    expect(t.events).toEqual(['start', 'result']);
    expect(totals(t.results)).toEqual([3]);
    vi.advanceTimersByTime(5000);
    expect(t.events).not.toContain('timeout');
  });

  it('reuses one worker while it keeps answering', () => {
    const t = setup();
    t.client.run(request('a'));
    t.workers[0].answer();
    t.client.run(request('aa'));
    t.workers[0].answer();
    expect(t.workers).toHaveLength(1);
    expect(totals(t.results)).toEqual([3, 1]);
  });

  it('stops a worker that runs past the timeout and starts a fresh one for the next request', () => {
    const t = setup();
    // The fake worker never answers on its own, which stands in for catastrophic backtracking.
    t.client.run(request('a'));
    vi.advanceTimersByTime(1499);
    expect(t.events).toEqual(['start']);
    vi.advanceTimersByTime(1);
    expect(t.events).toEqual(['start', 'timeout']);
    expect(t.workers[0].terminated).toBe(true);
    // A late answer from the stopped worker is ignored.
    t.workers[0].answer();
    expect(t.results).toEqual([]);
    t.client.run(request('a'));
    expect(t.workers).toHaveLength(2);
    t.workers[1].answer();
    expect(totals(t.results)).toEqual([3]);
  });

  it('stops the running request when a new one comes, so only the newest answer is shown', () => {
    const t = setup();
    t.client.run(request('slow'));
    t.client.run(request('a'));
    expect(t.workers[0].terminated).toBe(true);
    t.workers[1].answer();
    expect(totals(t.results)).toEqual([3]);
    // The first request's timer was cleared with it.
    vi.advanceTimersByTime(5000);
    expect(t.events).toEqual(['start', 'start', 'result']);
  });

  it('ignores an answer to a request that was replaced while the worker was idle', () => {
    const t = setup();
    t.client.run(request('a'));
    const first = t.workers[0].sent[0];
    t.workers[0].answer();
    t.client.run(request('aa'));
    t.workers[0].answer(first);
    expect(totals(t.results)).toEqual([3]);
  });

  it('drops the answer after cancel and stops a busy worker', () => {
    const t = setup();
    t.client.run(request('a'));
    t.client.cancel();
    expect(t.workers[0].terminated).toBe(true);
    t.workers[0].answer();
    vi.advanceTimersByTime(5000);
    expect(t.events).toEqual(['start']);
  });

  it('reports a worker that fails after it has answered, then starts a fresh one', () => {
    const t = setup();
    t.client.run(request('a'));
    t.workers[0].answer();
    t.client.run(request('b'));
    t.workers[0].fail('out of memory');
    expect(t.events).toEqual(['start', 'result', 'start', 'crash']);
    expect(t.crashes).toEqual(['out of memory']);
    expect(t.workers[0].terminated).toBe(true);
    // The timer of the failed request does not fire a timeout on top of the failure.
    vi.advanceTimersByTime(5000);
    expect(t.events).not.toContain('timeout');
    t.client.run(request('a'));
    expect(t.workers).toHaveLength(2);
    t.workers[1].answer();
    expect(totals(t.results)).toEqual([3, 3]);
  });

  it('tells which request each answer belongs to', () => {
    const t = setup();
    t.client.run(request('a'));
    t.workers[0].answer();
    t.client.runNow(request('aa'));
    expect(t.answered).toEqual(['a', 'aa']);
  });

  it('runNow stops the request in flight, so its timeout cannot overwrite the result', () => {
    // Picking a fast example while the backtracking demo still runs used to show "Stopped: too slow" 1.5 s later.
    const t = setup();
    t.client.run(request('slow'));
    vi.advanceTimersByTime(500);
    t.client.runNow(request('a'));
    expect(t.workers[0].terminated).toBe(true);
    expect(totals(t.results)).toEqual([3]);
    vi.advanceTimersByTime(5000);
    t.workers[0].answer(t.workers[0].sent[0]);
    expect(t.events).toEqual(['start', 'result']);
  });

  it('reports a fresh worker that fails before its first answer once any worker has answered', () => {
    const t = setup();
    t.client.run(request('a'));
    t.workers[0].answer();
    t.client.run(request('slow'));
    vi.advanceTimersByTime(1500);
    t.client.run(request('b'));
    t.workers[1].fail('out of memory');
    expect(t.client.local).toBe(false);
    expect(t.crashes).toEqual(['out of memory']);
    expect(t.runLocally).not.toHaveBeenCalled();
  });

  it('reports a later worker that fails before answering even when the first was stopped before answering', () => {
    // Only the very first worker can prove that the script does not load; a runaway pattern must never move to the page.
    const t = setup();
    t.client.run(request('slow'));
    vi.advanceTimersByTime(1500);
    t.client.run(request('b'));
    t.workers[1].fail('');
    expect(t.client.local).toBe(false);
    expect(t.events).toEqual(['start', 'timeout', 'start', 'crash']);
    expect(t.runLocally).not.toHaveBeenCalled();
  });

  it('matches on the page when the worker script cannot load', () => {
    const t = setup();
    t.client.run(request('a'));
    t.workers[0].fail('');
    expect(t.client.local).toBe(true);
    expect(t.crashes).toEqual([]);
    expect(totals(t.results)).toEqual([3]);
    t.client.run(request('aa'));
    expect(t.workers).toHaveLength(1);
    expect(t.runLocally).toHaveBeenCalledTimes(2);
    expect(totals(t.results)).toEqual([3, 1]);
  });

  it('matches on the page when workers are not available at all', () => {
    const t = setup({
      createWorker: () => {
        throw new Error('Workers are disabled');
      },
    });
    t.client.run(request('a'));
    expect(t.events).toEqual(['result']);
    expect(totals(t.results)).toEqual([3]);
  });
});
