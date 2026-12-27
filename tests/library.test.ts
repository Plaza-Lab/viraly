import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { DEMO } from "../lib/demo.ts";
import { cardOf, slugFor } from "../lib/library.ts";
import type { Report } from "../lib/report.ts";

describe("slugFor — a short address from a padded store name", () => {
  const cases: [string, string | null, string][] = [
    ["Habit Tracker - HabitKit", "habitkit.app", "habitkit"], // the brand is after the dash
    ["Cal AI - Calorie Tracker", "calai.app", "cal-ai"],
    ["Opal: Screen Time Control", "opalapp.com", "opal"],
    ["Bear Markdown Notes & Journal", "bear.app", "bear"], // the brand runs into keywords
    ["Hinge Dating App: Match & Date", "hinge.co", "hinge"],
    ["Gentler Streak Workout Tracker", "gentlerstories.com", "gentler-streak"], // no match: two words
    ["Don't Forget: Voice Flashcards", null, "dont-forget"],
    ["Flighty – Live Flight Tracker", "flighty.com", "flighty"],
  ];
  for (const [name, domain, slug] of cases) {
    test(`${name} → ${slug}`, () => assert.equal(slugFor(name, domain), slug));
  }
});

describe("cardOf — what a library card carries", () => {
  const card = cardOf({ slug: "habitkit", report: DEMO as Report });

  test("the headline is the report's own answer", () => {
    assert.equal(card.shape, DEMO.answer.shape);
  });

  test("the sparkline is the snapshots, scaled to 0–1, oldest first", () => {
    assert.ok(card.spark.length >= 3);
    for (const [t, v] of card.spark) assert.ok(t >= 0 && t <= 1 && v >= 0 && v <= 1);
    assert.deepEqual(card.spark[0][0], 0);
    assert.deepEqual(card.spark.at(-1)![0], 1);
  });

  test("channels are ones they worked themselves, not product moves", () => {
    assert.ok(card.channels.length > 0);
    for (const c of card.channels) {
      assert.ok(!["product", "pricing", "positioning"].includes(c.channel));
      assert.ok(DEMO.playbook.find((r) => r.channel === c.channel)!.theirs > 0);
    }
  });
});
