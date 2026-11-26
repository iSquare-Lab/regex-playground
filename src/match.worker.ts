import { runMatch } from './matcher';
import type { WorkerReply, WorkerRequest } from './worker-client';

// Runs user patterns off the main thread, so a catastrophic pattern can be stopped by terminating the worker.
self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const { id, pattern, flags, text, replacement } = event.data;
  const reply: WorkerReply = { id, result: runMatch(pattern, flags, text, replacement) };
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker's postMessage has no target origin
  self.postMessage(reply);
});
