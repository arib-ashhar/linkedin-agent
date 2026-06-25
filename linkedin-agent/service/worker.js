// Background worker: drains pending (unclassified) posts through the local LLM
// with bounded concurrency, then saves the results.
import { config } from './config.js';
import { getPending, saveClassification } from './store.js';
import { classifyPost } from './classify.js';

let running = false;

async function processBatch() {
  const pending = getPending(config.classifyConcurrency * 3);
  if (pending.length === 0) return 0;

  let index = 0;
  let processed = 0;
  const workers = Array.from({ length: config.classifyConcurrency }, async () => {
    while (index < pending.length) {
      const post = pending[index++];
      const result = await classifyPost(post);
      saveClassification(post.urn, result, Date.now());
      processed++;
    }
  });
  await Promise.all(workers);
  return processed;
}

// Called on an interval from server.js. Re-entrant-safe via the `running` flag.
export async function tick() {
  if (running) return;
  running = true;
  try {
    let processed;
    do {
      processed = await processBatch();
      if (processed > 0) console.log(`[worker] classified ${processed} post(s)`);
    } while (processed > 0);
  } catch (err) {
    console.error('[worker] error:', err.message);
  } finally {
    running = false;
  }
}

export function startWorker(intervalMs = 5000) {
  setInterval(() => { tick(); }, intervalMs);
  tick();
}
