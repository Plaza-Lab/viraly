import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  adsArchiveUrl, brandName, groupByHook, hookOf, isOwnAd, metaads, META_TOKEN_ENV, stripToken,
  type ArchivedAd,
} from "../lib/sources/metaads.ts";
import { missingNeeds } from "../lib/sources/registry.ts";
import { channelOf } from "../lib/channels.ts";
import type { Ctx, FetchOpts } from "../lib/fetcher.ts";
import type { AppIdentity } from "../lib/schema.ts";

// Synthetic API responses in the shape the ads_archive reference documents (Graph v27.0). No real
// ad data: recording one needs a verified Meta account, and a made-up ad must never pass as real.
const status: AppIdentity = {
  ios_id: "6596771144",
  name: "status - sims but social media",
  domain: "statusai.com",
  developer: "WishRoll Inc.",
  released: "2024-10-21",
  play_id: "link.socialai.app",
  founder: null,
  founder_source: null,
  artwork: null,
  store_url: "https://apps.apple.com/us/app/status-sims-but-social-media/id6596771144",
  handles: {},
} as AppIdentity;

const ad = (o: Partial<ArchivedAd> & { id: string }): ArchivedAd => ({
  page_name: "Status AI",
  ad_delivery_start_time: "2025-03-01",
  ad_creative_bodies: ["POV: your AI followers are fighting in your comments. Try Status free."],
  publisher_platforms: ["INSTAGRAM"],
  ...o,
});

function stubCtx(pages: Record<string, unknown>, seen: { url: string; opts?: FetchOpts }[]): Ctx {
  return {
    async fetchText(url, opts) {
      seen.push({ url, opts });
      const body = pages[url];
      if (body === undefined) throw new Error(`unexpected fetch ${url}`);
      return JSON.stringify(body);
    },
    now: () => new Date("2026-12-28T00:00:00Z"),
  };
}

describe("brandName", () => {
  test("takes the part before the store-name dash or colon", () => {
    assert.equal(brandName({ name: "status - sims but social media" }), "status");
    assert.equal(brandName({ name: "Cal AI - Calorie Tracker" }), "Cal AI");
    assert.equal(brandName({ name: "Astra AI: Study & Exam Prep" }), "Astra AI");
    assert.equal(brandName({ name: "Opal" }), "Opal");
  });
});

describe("isOwnAd", () => {
  test("a Page named for the brand or domain is theirs", () => {
    assert.equal(isOwnAd(ad({ id: "1", page_name: "Status AI" }), status), true); // = domain label
    assert.equal(isOwnAd(ad({ id: "2", page_name: "Status" }), status), true);
    assert.equal(isOwnAd(ad({ id: "3", page_name: "WishRoll" }), status), true); // developer, minus Inc.
    assert.equal(isOwnAd(ad({ id: "4", page_name: "Status App" }), status), true);
  });
  test("a shared word is not an identity", () => {
    assert.equal(isOwnAd(ad({ id: "5", page_name: "Status Pro Plumbing" }), status), false);
    assert.equal(isOwnAd(ad({ id: "6", page_name: "Social Status Boutique" }), status), false);
  });
  test("a creative linking to their domain or store listing is theirs, whatever the Page", () => {
    assert.equal(isOwnAd(ad({ id: "7", page_name: "Some Creator", ad_creative_link_captions: ["statusai.com"] }), status), true);
    assert.equal(isOwnAd(ad({ id: "8", page_name: "X", ad_creative_link_captions: ["apps.apple.com/app/id6596771144"] }), status), true);
    assert.equal(isOwnAd(ad({ id: "9", page_name: "X", ad_creative_link_captions: ["notstatusai.com"] }), status), false);
  });
});

describe("hookOf", () => {
  test("is the first line or sentence of the ad text", () => {
    assert.equal(hookOf(ad({ id: "1" })), "POV: your AI followers are fighting in your comments.");
    assert.equal(hookOf(ad({ id: "2", ad_creative_bodies: ["I quit TikTok for this\nHere's why"] })), "I quit TikTok for this");
  });
  test("dynamic-creative templates are not a hook anyone wrote", () => {
    assert.equal(hookOf(ad({ id: "3", ad_creative_bodies: ["{{product.name}} is here"] })), null);
    assert.equal(hookOf(ad({ id: "4", ad_creative_bodies: [] })), null);
  });
});

describe("groupByHook", () => {
  test("one group per hook, ranked by how long it kept running", () => {
    const groups = groupByHook([
      ad({ id: "a", ad_creative_bodies: ["Short test."], ad_delivery_start_time: "2025-03-01", ad_delivery_stop_time: "2025-03-05" }),
      ad({ id: "b", ad_creative_bodies: ["The winner."], ad_delivery_start_time: "2025-03-01", ad_delivery_stop_time: "2025-06-01" }),
      ad({ id: "c", ad_creative_bodies: ["The winner."], ad_delivery_start_time: "2025-02-01", publisher_platforms: ["FACEBOOK"] }),
    ], "2025-07-01");
    assert.deepEqual(groups.map((g) => g.hook), ["The winner.", "Short test."]);
    assert.equal(groups[0].ads.length, 2);
    assert.equal(groups[0].start, "2025-02-01");
    assert.equal(groups[0].stop, null, "one copy still running keeps the hook running");
    assert.deepEqual([...groups[0].platforms].sort(), ["Facebook", "Instagram"]);
  });
});

describe("stripToken", () => {
  test("drops the access token Meta echoes into paging.next", () => {
    const next = stripToken("https://graph.facebook.com/v27.0/ads_archive?after=abc&access_token=SECRET&limit=100");
    assert.equal(next.includes("SECRET"), false);
    assert.equal(next.includes("after=abc"), true);
  });
});

describe("collect", () => {
  let saved: string | undefined;
  beforeEach(() => { saved = process.env[META_TOKEN_ENV]; process.env[META_TOKEN_ENV] = "test-token"; });
  afterEach(() => { if (saved === undefined) delete process.env[META_TOKEN_ENV]; else process.env[META_TOKEN_ENV] = saved; });

  test("keeps their ads, drops strangers, pages without leaking the token into any URL", async () => {
    const first = adsArchiveUrl("status");
    const nextRaw = "https://graph.facebook.com/v27.0/ads_archive?after=p2&access_token=test-token";
    const seen: { url: string; opts?: FetchOpts }[] = [];
    const ctx = stubCtx({
      [first]: {
        data: [
          ad({ id: "10", ad_creative_bodies: ["POV: your AI followers are fighting."], ad_delivery_stop_time: "2025-03-10" }),
          ad({ id: "11", page_name: "Status Pro Plumbing", ad_creative_bodies: ["Leaky pipe?"] }),
        ],
        paging: { next: nextRaw },
      },
      [stripToken(nextRaw)]: {
        data: [ad({ id: "12", ad_creative_bodies: ["Become a celebrity tonight."], ad_delivery_start_time: "2025-02-15" })],
      },
    }, seen);

    const { events, metrics, coverage } = await metaads.collect(status, ctx);

    assert.equal(coverage.status, "ok");
    assert.match(coverage.note!, /2 ads from Status AI, 2 distinct hooks, 1 unrelated dropped/);
    assert.match(coverage.note!, /reached the EU/);
    assert.equal(events.length, 2);
    assert.match(events[0].title, /^Meta ad on Instagram, still running after \d+ days: “Become a celebrity tonight\.”$/);
    assert.equal(events[0].url, "https://www.facebook.com/ads/library/?id=12");
    assert.equal(channelOf(events[0]), "meta_ads");
    assert.deepEqual(metrics.map((m) => [m.date, m.value]), [["2025-02-01", 1], ["2025-03-01", 1]]);

    for (const s of seen) {
      assert.equal(s.url.includes("test-token"), false, `token in URL: ${s.url}`);
      assert.equal(s.opts?.headers?.authorization, "Bearer test-token");
    }
  });

  test("no ads from their Page is `empty`, and says EU-only ads are all it can see", async () => {
    const ctx = stubCtx({ [adsArchiveUrl("status")]: { data: [ad({ id: "1", page_name: "Status Pro Plumbing" })] } }, []);
    const { events, coverage } = await metaads.collect(status, ctx);
    assert.equal(events.length, 0);
    assert.equal(coverage.status, "empty");
    assert.match(coverage.note!, /outside the EU are invisible/);
  });

  test("an API error is `failed`, never `empty`, and never echoes the token", async () => {
    const ctx = stubCtx({ [adsArchiveUrl("status")]: { error: { code: 190, message: "Invalid OAuth 2.0 Access Token test-token" } } }, []);
    const { coverage } = await metaads.collect(status, ctx);
    assert.equal(coverage.status, "failed");
    assert.match(coverage.note!, /190/);
    assert.equal(coverage.note!.includes("test-token"), false);
  });
});

describe("prerequisites", () => {
  test("blocked without a configured token — an unset key says nothing about the app", () => {
    assert.deepEqual(missingNeeds(metaads, status, {}), [`${META_TOKEN_ENV} (not configured)`]);
    assert.deepEqual(missingNeeds(metaads, status, { [META_TOKEN_ENV]: "x" }), []);
  });
});
