/**
 * Queue a crawl for each App Store id: `npm run batch -- 6480417616 1497465230 …`
 *
 * Ids, never names: two unrelated apps are called HabitKit (CLAUDE.md). Resolve the id first, check
 * the developer, then queue it here. The worker does the rest — run `npm run worker` alongside and
 * `npm run queue -- --watch` to follow it.
 */

import { db } from "../lib/db/index.ts";
import { createCrawl } from "../lib/crawl.ts";

const ids = process.argv.slice(2).filter((a) => /^\d{6,}$/.test(a));
if (ids.length === 0) {
  console.error("usage: npm run batch -- <ios_id> [<ios_id> …]");
  process.exit(1);
}

for (const id of ids) {
  try {
    const crawl = await createCrawl(id);
    console.log(`queued ${id} → crawl ${crawl}`);
  } catch (err) {
    // One bad id must not stop the batch; say which and why.
    console.error(`failed ${id}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
await db().end();
