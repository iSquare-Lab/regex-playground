import type { MatchError, MatchResult } from './matcher';

export interface MatchRequest {
  pattern: string;
  flags: string;
  text: string;
  replacement: string | null;
}

export interface WorkerRequest extends MatchRequest {
  id: number;
}

export interface WorkerReply {
  id: number;
  result: MatchResult | MatchError;
}

/** The parts of a Worker the client uses, so tests can pass a fake. */
export interface WorkerLike {
  postMessage(message: WorkerRequest): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<WorkerReply>) => void): void;
  addEventListener(type: 'error', listener: (event: ErrorEvent) => void): void;
}

export interface MatchClientOptions {
  /** Creates a worker; may throw when workers are not available (the client then matches on the page). */
  createWorker: () => WorkerLike;
  /** Matching on the page: for requests known to be fast (runNow) and when no worker can run. */
  runLocally: (request: MatchRequest) => MatchResult | MatchError;
  timeoutMs: number;
  /** A request went to the worker and has not answered yet. */
  onStart: () => void;
  /** The answer to `request`, which is always the latest request made. */
  onResult: (result: MatchResult | MatchError, request: MatchRequest) => void;
  /** The worker took longer than `timeoutMs` and was stopped. */
  onTimeout: () => void;
  /** The worker failed while matching and was stopped; the next request starts a fresh one. */
  onCrash: (message: string) => void;
}

/**
 * Runs matches in a Web Worker, one at a time. A new request stops the one still running instead of queueing behind
 * it, a request that runs past the timeout is stopped by terminating the worker, and a worker that fails is replaced
 * by a fresh one on the next request. If the very first worker fails before it ever answers (its script cannot load),
 * matching moves to the page for good; any later failure is reported instead, so a runaway pattern can never end up
 * running on the page.
 */
export class MatchClient {
  readonly #options: MatchClientOptions;
  #worker: WorkerLike | null = null;
  #available = true;
  /** Some worker has answered once, so the worker script loads. */
  #everLoaded = false;
  #spawned = 0;
  #busy = false;
  #pending: MatchRequest | null = null;
  #id = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(options: MatchClientOptions) {
    this.#options = options;
  }

  /** True while matching runs on the page because no worker could start. */
  get local(): boolean {
    return !this.#available;
  }

  run(request: MatchRequest): void {
    this.#id += 1;
    const id = this.#id;
    // A previous pattern is still running: stop it rather than queue behind it.
    if (this.#busy) this.#stop();
    if (!this.#worker && this.#available) this.#worker = this.#spawn();
    if (!this.#worker) {
      this.#options.onResult(this.#options.runLocally(request), request);
      return;
    }
    this.#busy = true;
    this.#pending = request;
    this.#options.onStart();
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Worker.postMessage has no target origin
    this.#worker.postMessage({ id, ...request });
    this.#timer = setTimeout(() => {
      if (id !== this.#id || !this.#busy) return;
      this.#stop();
      this.#options.onTimeout();
    }, this.#options.timeoutMs);
  }

  /**
   * Matches on the page at once, for requests known to be fast (the built-in examples). The request in flight, if
   * any, is stopped first, so its answer or its timeout cannot overwrite this result.
   */
  runNow(request: MatchRequest): void {
    this.cancel();
    this.#options.onResult(this.#options.runLocally(request), request);
  }

  /** Drops the request in flight, if any; its answer will not be shown. */
  cancel(): void {
    this.#id += 1;
    if (this.#busy) this.#stop();
  }

  #stop(): void {
    this.#worker?.terminate();
    this.#worker = null;
    this.#busy = false;
    this.#pending = null;
    clearTimeout(this.#timer);
  }

  #spawn(): WorkerLike | null {
    let worker: WorkerLike;
    try {
      worker = this.#options.createWorker();
    } catch {
      this.#available = false;
      return null;
    }
    const first = this.#spawned === 0;
    this.#spawned += 1;
    worker.addEventListener('message', (event) => {
      if (worker !== this.#worker) return;
      this.#everLoaded = true;
      const request = this.#pending;
      if (event.data.id !== this.#id || !request) return;
      this.#busy = false;
      this.#pending = null;
      clearTimeout(this.#timer);
      this.#options.onResult(event.data.result, request);
    });
    worker.addEventListener('error', (event) => {
      if (worker !== this.#worker) return;
      event.preventDefault();
      const request = this.#pending;
      this.#stop();
      if (first && !this.#everLoaded) {
        // The worker script never ran (blocked or failed to load): match on the page from now on.
        this.#available = false;
        if (request) this.#options.onResult(this.#options.runLocally(request), request);
        return;
      }
      this.#options.onCrash(event.message || 'unknown error');
    });
    return worker;
  }
}
