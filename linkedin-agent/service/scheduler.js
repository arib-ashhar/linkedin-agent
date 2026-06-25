// Cron jobs: send the digest on the configured interval, and purge old posts daily.
import cron from 'node-cron';
import { config } from './config.js';
import { sendDigest } from './digest.js';
import { purgeOlderThan } from './store.js';

export function startScheduler() {
  if (!cron.validate(config.digestIntervalCron)) {
    console.error(`[scheduler] invalid digestIntervalCron: "${config.digestIntervalCron}" — digests disabled`);
  } else {
    cron.schedule(config.digestIntervalCron, async () => {
      try {
        await sendDigest();
      } catch (err) {
        console.error('[scheduler] digest failed:', err.message);
      }
    });
    console.log(`[scheduler] digest schedule: ${config.digestIntervalCron}`);
  }

  // Daily retention cleanup at 03:30 local time.
  cron.schedule('30 3 * * *', () => {
    const removed = purgeOlderThan(config.retentionDays);
    if (removed) console.log(`[scheduler] purged ${removed} post(s) older than ${config.retentionDays}d`);
  });
}
