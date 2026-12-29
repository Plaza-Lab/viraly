/**
 * Meta ads — the app's own ads, from Meta's Ad Library API (`graph.facebook.com/…/ads_archive`).
 *
 * Free, official, and the only public record of who paid Meta to show what. Three limits shape it:
 *
 * 1. **Only ads that reached the EU.** For anything but political ads, the API returns an ad only if
 *    it was delivered somewhere in the EU (DSA transparency). An app that advertised only in the US
 *    looks the same as one that never advertised, so an empty result is `empty` with that caveat in
 *    the note — never "they ran no ads".
 * 2. **A name search is not an identity.** "Status" matches every plumber called Status. An ad counts
 *    only when its Page is the product (page name = brand, app name or developer) or its creative
 *    links to the product's own domain or store listing.
 * 3. **Creator "paid partnership" posts are not in this API.** It sees ads, not branded content —
 *    UGC that ran as an ad from the brand's Page is visible, a creator's own sponsored post is not.
 *
 * The access token travels in a header, never the URL: URLs are cache keys in Postgres and fixture
 * keys on disk, and a token in either would be a leaked credential. `paging.next` echoes the token
 * back, so it is stripped before the next page is fetched.
 */

import type { AppIdentity, Event, Metric } from "../schema.ts";
import type { Ctx } from "../fetcher.ts";
import type { Source, SourceResult } from "./registry.ts";
import { clip } from "../text.ts";

export const GRAPH_VERSION = "v27.0";
export const META_TOKEN_ENV = "META_ACCESS_TOKEN";

/** Pages of 100 per crawl. An app with more than 300 matching ads is a heavy advertiser either way. */
const MAX_PAGES = 3;
/** Distinct hooks worth a row on the timeline. The rest are counted in the metrics. */
const TOP_HOOKS = 12;
const HOOK_MAX = 110;

const FIELDS = [
  "id", "page_id", "page_name", "ad_creation_time", "ad_delivery_start_time", "ad_delivery_stop_time",
  "ad_creative_bodies", "ad_creative_link_titles", "ad_creative_link_captions",
  "ad_creative_link_descriptions", "publisher_platforms", "languages", "eu_total_reach",
].join(",");

export interface ArchivedAd {
  id: string;
  page_id?: string;
  page_name?: string;
  ad_creation_time?: string;
  ad_delivery_start_time?: string;
  ad_delivery_stop_time?: string;
  ad_creative_bodies?: string[];
  ad_creative_link_titles?: string[];
  ad_creative_link_captions?: string[];
  ad_creative_link_descriptions?: string[];
  publisher_platforms?: string[];
  languages?: string[];
  eu_total_reach?: number;
}

/** The searchable part of an App Store name: "Status - Sims but Social Media" → "Status". */
export function brandName(app: Pick<AppIdentity, "name">): string {
  return app.name.split(/\s[-–—:|]\s|:\s/)[0].trim();
}

export const adsArchiveUrl = (terms: string) =>
  `https://graph.facebook.com/${GRAPH_VERSION}/ads_archive?` +
  new URLSearchParams({
    search_terms: terms.slice(0, 100),
    ad_reached_countries: JSON.stringify(["ALL"]),
    ad_active_status: "ALL",
    ad_type: "ALL",
    fields: FIELDS,
    limit: "100",
  }).toString();

/** The public Ad Library page for one ad — no token, renders for anyone. */
export const adLibraryUrl = (id: string) => `https://www.facebook.com/ads/library/?id=${encodeURIComponent(id)}`;

/** Remove any credential Meta echoed into a paging URL, so it never reaches a cache key or a log. */
export function stripToken(url: string): string {
  const u = new URL(url);
  u.searchParams.delete("access_token");
  u.searchParams.delete("appsecret_proof");
  return u.toString();
}

const slug = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");
/** Corporate suffixes a developer name carries that a Page name usually drops. */
const CORP = /\b(inc|llc|ltd|gmbh|corp|corporation|co|limited|sas|bv|ab|oy|pty|srl|ug)\b\.?/gi;
/** Words a brand's Page adds to its name without becoming a different brand. */
const PAGE_SUFFIX = new Set(["app", "ai", "official", "hq", "game", "games"]);

/**
 * Is this ad the product's own? Its Page must be the brand, or its creative must point at the
 * product's domain or store listing. A shared word is never enough.
 */
export function isOwnAd(ad: ArchivedAd, app: Pick<AppIdentity, "name" | "domain" | "developer" | "ios_id" | "play_id">): boolean {
  const page = slug(ad.page_name ?? "");
  const brand = slug(brandName(app));
  const label = app.domain ? slug(app.domain.replace(/^www\./, "").split(".")[0]) : "";
  const dev = app.developer ? slug(app.developer.replace(CORP, "")) : "";

  if (page) {
    if ([brand, label, dev].some((n) => n.length >= 3 && n === page)) return true;
    for (const base of [brand, label]) {
      if (base.length >= 3 && page.startsWith(base) && PAGE_SUFFIX.has(page.slice(base.length))) return true;
    }
  }

  const links = [...(ad.ad_creative_link_captions ?? []), ...(ad.ad_creative_link_titles ?? [])].join(" ").toLowerCase();
  if (app.domain) {
    const d = app.domain.toLowerCase().replace(/^www\./, "");
    if (new RegExp(`(^|[^a-z0-9.-])(www\\.)?${d.replace(/\./g, "\\.")}($|[^a-z0-9-])`).test(links)) return true;
  }
  if (app.ios_id && links.includes(`id${app.ios_id}`)) return true;
  if (app.play_id && links.includes(app.play_id.toLowerCase())) return true;
  return false;
}

/**
 * The hook: the opening line of the ad's text, which is what a viewer reads before deciding to stop.
 * Dynamic-creative templates (`{{product.name}}`) are not copy anyone wrote, so they yield null.
 */
export function hookOf(ad: ArchivedAd): string | null {
  const body = (ad.ad_creative_bodies ?? []).find((b) => b && b.trim() && !b.includes("{{"));
  if (!body) return null;
  const first = body.trim().split(/\n+|(?<=[.!?])\s+/)[0].trim();
  return first ? clip(first, HOOK_MAX) : null;
}

const day = (iso: string | undefined) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

const PLATFORM_NAMES: Record<string, string> = {
  FACEBOOK: "Facebook", INSTAGRAM: "Instagram", AUDIENCE_NETWORK: "Audience Network",
  MESSENGER: "Messenger", THREADS: "Threads", WHATSAPP: "WhatsApp",
};

interface HookGroup {
  hook: string;
  ads: ArchivedAd[];
  start: string;
  stop: string | null; // null = still running
  reach: number | null;
  platforms: Set<string>;
}

/**
 * One timeline row per distinct hook, not per ad: an advertiser runs the same line as dozens of ads
 * (sizes, placements, A/B copies), and a row each would bury every other channel.
 *
 * Ranked by how long the hook ran. A hook that keeps running is one the advertiser kept paying for —
 * the closest public signal to "this worked". Reach, where the EU reports it, breaks ties.
 */
export function groupByHook(ads: ArchivedAd[], today: string): HookGroup[] {
  const groups = new Map<string, HookGroup>();
  for (const ad of ads) {
    const hook = hookOf(ad);
    const start = day(ad.ad_delivery_start_time) ?? day(ad.ad_creation_time);
    if (!hook || !start) continue;
    const key = slug(hook);
    const stop = day(ad.ad_delivery_stop_time);
    const g = groups.get(key) ?? { hook, ads: [], start, stop, reach: null, platforms: new Set<string>() };
    g.ads.push(ad);
    if (start < g.start) g.start = start;
    // Any copy still running keeps the hook running.
    if (g.ads.length === 1) g.stop = stop;
    else if (g.stop !== null) g.stop = stop === null ? null : stop > g.stop ? stop : g.stop;
    if (typeof ad.eu_total_reach === "number") g.reach = (g.reach ?? 0) + ad.eu_total_reach;
    for (const p of ad.publisher_platforms ?? []) g.platforms.add(PLATFORM_NAMES[p] ?? p);
    groups.set(key, g);
  }
  const ran = (g: HookGroup) => daysBetween(g.start, g.stop ?? today);
  return [...groups.values()].sort((a, b) => ran(b) - ran(a) || (b.reach ?? 0) - (a.reach ?? 0));
}

function eventOf(g: HookGroup, pageName: string | null, today: string): Event {
  const days = Math.max(1, daysBetween(g.start, g.stop ?? today));
  const span = g.stop === null ? `still running after ${days} days` : `ran ${days} day${days === 1 ? "" : "s"}`;
  const copies = g.ads.length > 1 ? `, ${g.ads.length} versions` : "";
  const where = g.platforms.size ? ` on ${[...g.platforms].join(" + ")}` : "";
  // The title must name Meta: channelOf files paid_ads by the platform named in the title.
  return {
    date: g.start,
    kind: "paid_ads",
    title: `Meta ad${where}, ${span}${copies}: “${g.hook}”`,
    source: "metaads",
    by: pageName,
    by_founder: true,
    url: adLibraryUrl(g.ads[0].id),
    number: g.reach,
    date_exact: true,
  };
}

/** How many of the product's ads started each month — the shape of their ad spend over time. */
function monthlyStarts(ads: ArchivedAd[]): Metric[] {
  const byMonth = new Map<string, { n: number; id: string }>();
  for (const ad of ads) {
    const start = day(ad.ad_delivery_start_time) ?? day(ad.ad_creation_time);
    if (!start) continue;
    const m = `${start.slice(0, 7)}-01`;
    const cur = byMonth.get(m);
    byMonth.set(m, { n: (cur?.n ?? 0) + 1, id: cur?.id ?? ad.id });
  }
  return [...byMonth]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, { n, id }]) => ({ date, metric: "meta_ads_started", value: n, url: adLibraryUrl(id) }));
}

interface GraphPage {
  data?: ArchivedAd[];
  paging?: { next?: string };
  error?: { message?: string; code?: number };
}

export const metaads: Source = {
  id: "metaads",
  tier: 1,
  hosts: ["graph.facebook.com"],
  needs: ["name"],
  needsEnv: [META_TOKEN_ENV],

  async collect(app, ctx: Ctx): Promise<SourceResult> {
    const token = process.env[META_TOKEN_ENV];
    if (!token) {
      // missingNeeds blocks this before it is queued; reaching here means the worker lacks the env.
      return { events: [], metrics: [], coverage: { status: "failed", note: `${META_TOKEN_ENV} not set for the worker` } };
    }
    const headers = { authorization: `Bearer ${token}` };
    const terms = brandName(app);

    try {
      const all: ArchivedAd[] = [];
      let url: string | undefined = adsArchiveUrl(terms);
      let pages = 0;
      while (url && pages < MAX_PAGES) {
        const page = JSON.parse(await ctx.fetchText(url, { headers })) as GraphPage;
        if (page.error) throw new Error(`Meta API error ${page.error.code ?? ""}: ${page.error.message ?? "unknown"}`);
        all.push(...(page.data ?? []));
        pages++;
        url = page.data?.length && page.paging?.next ? stripToken(page.paging.next) : undefined;
      }
      const truncated = Boolean(url);

      const own = all.filter((ad) => isOwnAd(ad, app));
      const today = ctx.now().toISOString().slice(0, 10);
      const pageNames = [...new Set(own.map((a) => a.page_name).filter(Boolean))] as string[];
      const groups = groupByHook(own, today);
      const events = groups.slice(0, TOP_HOOKS).map((g) => eventOf(g, pageNames[0] ?? null, today));
      const metrics = monthlyStarts(own);

      const unrelated = all.length - own.length;
      const scope = `ads that reached the EU, searched "${terms}"`;
      if (!own.length) {
        return {
          events: [],
          metrics: [],
          coverage: {
            status: "empty",
            note: `no ads from their own Page among ${all.length} hits (${scope}; ads shown only outside the EU are invisible)`,
          },
        };
      }
      return {
        events,
        metrics,
        coverage: {
          status: truncated ? "partial" : "ok",
          note:
            `${own.length} ads from ${pageNames.join(", ") || "their Page"}, ${groups.length} distinct hooks` +
            (unrelated ? `, ${unrelated} unrelated dropped` : "") +
            (truncated ? `, stopped after ${MAX_PAGES * 100}` : "") +
            ` (${scope})`,
        },
      };
    } catch (err) {
      return {
        events: [],
        metrics: [],
        coverage: { status: "failed", note: (err instanceof Error ? err.message : String(err)).replaceAll(token, "[token]") },
      };
    }
  },
};
