/**
 * Publish finished crawls as static reports: `npm run publish` (all targets) or
 * `npm run publish -- 6480417616 …` (some).
 *
 * Writes the crawl's raw rows — identity, events, metrics, coverage — to `published/<slug>.json`.
 * Rows, not the built report: the site rebuilds each report from them at build time, so a change to
 * the reading logic reaches every published report without recrawling anything (`lib/report.ts`).
 *
 * Refuses, and says why, when a crawl is still running or its report failed its own checks. A
 * withheld report on a public page would be the one place we publish a conclusion we already know
 * is wrong.
 */

import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { db } from "../lib/db/index.ts";
import { readCrawl } from "../lib/crawl.ts";
import { PUBLISHED_DIR, slugFor } from "../lib/library.ts";

const only = new Set(process.argv.slice(2).filter((a) => /^\d{6,}$/.test(a)));

const latest = await db()<{ ios_id: string; crawl_id: string }[]>`
  SELECT DISTINCT ON (c.ios_id) c.ios_id, c.id AS crawl_id
    FROM crawls c ORDER BY c.ios_id, c.created_at DESC`;

await mkdir(PUBLISHED_DIR, { recursive: true });

// Slugs already taken by a *different* app keep theirs; an app keeps its slug across republishes.
const taken = new Map<string, string>();
for (const f of await readdir(PUBLISHED_DIR)) {
  if (!f.endsWith(".json")) continue;
  const row = JSON.parse(await readFile(path.join(PUBLISHED_DIR, f), "utf8"));
  taken.set(f.replace(/\.json$/, ""), row.app.ios_id);
}

let published = 0;
for (const { ios_id, crawl_id } of latest) {
  if (only.size && !only.has(ios_id)) continue;
  const r = await readCrawl(crawl_id);
  if (!r) continue;
  const name = r.app.name;
  if (r.pending > 0) {
    console.log(`skip  ${name}: ${r.pending} sources still running`);
    continue;
  }
  if (r.withheld.length) {
    console.log(`skip  ${name}: report withheld (${r.withheld.join(", ")})`);
    continue;
  }

  let slug = [...taken].find(([, id]) => id === ios_id)?.[0] ?? slugFor(name, r.app.domain);
  if (taken.has(slug) && taken.get(slug) !== ios_id) slug = `${slug}-${ios_id}`;
  taken.set(slug, ios_id);

  const row = {
    recorded_at: r.as_of,
    app: r.app,
    events: r.events,
    metrics: r.metrics,
    // The live-progress fields mean nothing in a finished, published report.
    coverage: r.coverage.map(({ source, status, note }) => ({ source, status, note })),
  };
  await writeFile(path.join(PUBLISHED_DIR, `${slug}.json`), `${JSON.stringify(row, null, 1)}\n`);
  console.log(`ok    ${name} → /r/${slug}  (${r.events.length} events, ${r.metrics.length} metrics)`);
  published++;
}

console.log(`\n${published} published to ${path.relative(process.cwd(), PUBLISHED_DIR)}/`);
await db().end();
