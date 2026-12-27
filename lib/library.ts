/**
 * The published reports — the library.
 *
 * Each file in `published/` is one finished crawl's raw rows, written by `npm run publish`. Reports
 * are rebuilt from them here, at build time, so the site needs no database and every published
 * report is always read with the current logic. Server-only: it reads the filesystem.
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { AppIdentity, Coverage, Event, Metric } from "./schema.ts";
import { buildReport, type Report } from "./report.ts";
import { CHANNELS } from "./channels.ts";
import { DEMO } from "./demo.ts";

export const PUBLISHED_DIR = path.join(process.cwd(), "published");

export interface PublishedCrawl {
  recorded_at: string;
  app: AppIdentity;
  events: Event[];
  metrics: Metric[];
  coverage: Coverage[];
}

export interface LibraryEntry {
  slug: string;
  report: Report;
}

const letters = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * A short, stable address from the store name. Store names pad the brand with keywords on either
 * side — "Habit Tracker - HabitKit", "Cal AI - Calorie Tracker" — so the part matching the domain
 * wins; failing that, the first part, cut to two words.
 */
export function slugFor(name: string, domain?: string | null): string {
  const parts = name.split(/\s+[-–—|:]\s+|:\s+/).map((p) => p.trim()).filter(Boolean);
  const label = domain ? letters(domain.split(".")[0]) : "";
  const brand = (label && brandPart(parts, label)) || parts[0].split(/\s+/).slice(0, 2).join(" ");
  return brand
    .normalize("NFKD")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * The part of a store name that is the domain's brand: "Opal" for opalapp.com, and for a part that
 * runs on past the brand ("Bear Markdown Notes & Journal", bear.app) just the words that spell it.
 */
function brandPart(parts: string[], label: string): string | null {
  for (const p of parts) {
    const l = letters(p);
    if (l.length >= 3 && label.includes(l)) return p;
    if (label.length >= 3 && l.startsWith(label)) {
      const words = p.split(/\s+/);
      for (let n = 1; n <= words.length; n++) {
        if (letters(words.slice(0, n).join(" ")) === label) return words.slice(0, n).join(" ");
      }
    }
  }
  return null;
}

let cache: LibraryEntry[] | undefined;

/** Every published report, newest data first. */
export function loadLibrary(): LibraryEntry[] {
  if (cache) return cache;
  let files: string[] = [];
  try {
    files = readdirSync(PUBLISHED_DIR).filter((f) => f.endsWith(".json"));
  } catch {
    // No published directory yet: an empty library, not a broken build.
  }
  cache = files
    .map((f) => {
      const crawl = JSON.parse(readFileSync(path.join(PUBLISHED_DIR, f), "utf8")) as PublishedCrawl;
      return { slug: f.replace(/\.json$/, ""), report: buildReport(crawl, { as_of: crawl.recorded_at }) };
    })
    // A report that fails its own checks after a logic change drops out until it's fixed, rather
    // than publishing a conclusion we already know is wrong.
    .filter((e) => e.report.withheld.length === 0)
    .sort((a, b) => b.report.as_of.localeCompare(a.report.as_of) || a.report.app.name.localeCompare(b.report.app.name));
  // HabitKit's recorded crawl is complete and audited; it stands in until a newer one is published.
  if (!cache.some((e) => e.report.app.ios_id === DEMO.app.ios_id)) cache.push({ slug: "habitkit", report: DEMO });
  return cache;
}

export function findReport(slug: string): Report | undefined {
  return loadLibrary().find((e) => e.slug === slug)?.report;
}

// ── Cards ───────────────────────────────────────────────────────────────────────────────────────

export interface ReportCardData {
  slug: string;
  name: string;
  developer: string | null;
  artwork: string | null;
  /** The answer's headline — "Slow for a year, then 7.7× faster." */
  shape: string;
  /** Ratings snapshots as [time 0–1, value 0–1] pairs, for a sparkline. Empty under three. */
  spark: [number, number][];
  ratings: number | null;
  /** Recent vs early growth rate; null when either window is missing. */
  multiple: number | null;
  /** Channels they worked themselves, strongest evidence first. */
  channels: { channel: string; label: string; family: string }[];
  as_of: string;
}

/** What a library card needs, and nothing else — the client never receives a whole report. */
export function cardOf({ slug, report }: LibraryEntry): ReportCardData {
  const pts = report.metrics
    .filter((m) => m.metric === "ios_rating_count" && typeof m.value === "number")
    .map((m) => ({ t: Date.parse(m.date), v: m.value as number }))
    .sort((a, b) => a.t - b.t);
  const t0 = pts[0]?.t ?? 0;
  const t1 = pts.at(-1)?.t ?? 1;
  const vMax = Math.max(1, ...pts.map((p) => p.v));
  return {
    slug,
    name: report.app.name,
    developer: report.app.developer ?? report.app.founder ?? null,
    artwork: report.app.artwork,
    shape: report.answer.shape,
    spark: pts.length >= 3 ? pts.map((p) => [(p.t - t0) / Math.max(1, t1 - t0), p.v / vMax]) : [],
    ratings: pts.at(-1)?.v ?? null,
    multiple: report.insights.growth_multiple ?? null,
    channels: report.playbook
      .filter((r) => r.theirs > 0 && !["product", "pricing", "positioning"].includes(r.channel))
      .map((r) => ({ channel: r.channel, label: r.label, family: CHANNELS[r.channel].family })),
    as_of: report.as_of,
  };
}
