// Unit tests: node --test test/
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { computeScore, normalizeReport, parseModelJson, sanitizeMeta, tierFor } from "../src/scoring.js";
import { issueTicket, verifyTicket, safeEqual } from "../src/security.js";
import { extractText } from "../src/gemini.js";
import { PLATFORMS, GOALS, DIMENSIONS } from "../src/config.js";
import { createGrowthPlan, growthProgress } from "../public/growth.js";

const allScores = (s) => Object.fromEntries(Object.keys(DIMENSIONS).map((k) => [k, { score: s, evidence: "e", fix: "f" }]));
const vertical = { width: 1080, height: 1920, duration: 30 };

test("weights are normalised for every platform × goal", () => {
  for (const p of Object.keys(PLATFORMS)) {
    for (const g of Object.keys(GOALS)) {
      const r = computeScore(allScores(10), p, g, vertical);
      assert.equal(r.score, 100, `${p}/${g}`);
      const sum = r.breakdown.reduce((a, b) => a + b.weight, 0);
      assert.ok(sum >= 98 && sum <= 102, `weights sum ${sum}`);
    }
  }
});

test("uniform 5/10 gives 50 for a clean vertical video", () => {
  assert.equal(computeScore(allScores(5), "instagram_reels", "views", vertical).score, 50);
});

test("goal changes the weighting", () => {
  const s = allScores(5);
  s.follow_trigger.score = 10;
  const views = computeScore(s, "youtube_shorts", "views", vertical).score;
  const followers = computeScore(s, "youtube_shorts", "followers", vertical).score;
  assert.ok(followers > views);
});

test("format penalties: landscape, low res, too long", () => {
  const r = computeScore(allScores(8), "instagram_reels", "views", { width: 640, height: 360, duration: 200 });
  const reasons = r.penalties.map((p) => p.reason).join(" | ");
  assert.match(reasons, /vertical/);
  assert.match(reasons, /below 720p/);
  assert.match(reasons, /over 180 s/);
  assert.equal(r.score, 80 - 10 - 4 - 10);
});

test("garbage scores are clamped, score stays in 0..100", () => {
  const r = computeScore({ hook: { score: 99 }, retention: { score: -5 }, audio: { score: "x" } }, "tiktok", "engagement", {});
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.equal(r.breakdown.find((b) => b.key === "hook").score, 10);
  assert.equal(r.breakdown.find((b) => b.key === "retention").score, 0);
});

test("tiers", () => {
  assert.equal(tierFor(85), "High potential");
  assert.equal(tierFor(50), "Average — fixable");
  assert.equal(tierFor(10), "Needs a rework");
});

test("normalizeReport sorts edits, fixes enums, cleans hashtags", () => {
  const r = normalizeReport({
    edits: [
      { timestamp: "0:20", category: "PACING", impact: "LOW", issue: "a", fix: "b" },
      { timestamp: "0:01", category: "NOPE", impact: "HIGH", issue: "c", fix: "d" },
      { timestamp: "0:05", category: "HOOK", impact: "WEIRD", issue: "e", fix: "f" },
    ],
    hashtags: ["exceltips", "#a b", 5, "#Viral", "fyp"],
    strengths: "not an array",
  });
  assert.deepEqual(r.edits.map((e) => e.impact), ["HIGH", "MEDIUM", "LOW"]);
  assert.equal(r.edits[0].category, "OTHER");
  assert.deepEqual(r.hashtags, ["#exceltips", "#ab"]);
  assert.deepEqual(r.strengths, []);
});

test("parseModelJson tolerates fenced output", () => {
  assert.deepEqual(parseModelJson('```json\n{"a":1}\n```'), { a: 1 });
  assert.equal(parseModelJson("nope"), null);
});

test("sanitizeMeta rejects junk", () => {
  assert.deepEqual(sanitizeMeta({ duration: "abc", width: -1, height: 1920.4 }), { duration: 0, width: 0, height: 1920 });
});

test("tickets: valid, tampered, wrong file, expired", async () => {
  const secret = "test-secret-1234567890";
  const t = await issueTicket(secret, "files/abc");
  await verifyTicket(secret, "files/abc", t);
  await assert.rejects(verifyTicket(secret, "files/other", t), /Invalid/);
  await assert.rejects(verifyTicket("other-secret-123456789", "files/abc", t), /Invalid/);
  await assert.rejects(verifyTicket(secret, "files/abc", t.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), /Invalid/);
  await assert.rejects(verifyTicket(secret, "files/abc", t, Date.now() + 31 * 60_000), /expired/);
  await assert.rejects(verifyTicket(secret, "files/abc", "garbage"), /malformed/);
});

test("safeEqual", () => {
  assert.ok(safeEqual("abc", "abc"));
  assert.ok(!safeEqual("abc", "abd"));
  assert.ok(!safeEqual("abc", "abcd"));
});

test("extractText: skips thoughts, surfaces safety blocks", () => {
  assert.equal(extractText({ candidates: [{ content: { parts: [{ text: "x", thought: true }, { text: "{}" }] } }] }), "{}");
  assert.throws(() => extractText({ promptFeedback: { blockReason: "SAFETY" } }), /refused/);
  assert.throws(() => extractText({ candidates: [{ finishReason: "SAFETY" }] }), /refused/);
  assert.throws(() => extractText({}), /no answer/);
});

test("growth plan creates 30 dated, platform-specific prompts with a follower target", () => {
  const plan = createGrowthPlan({
    startFollowers: "230",
    targetFollowers: 1000,
    startDate: new Date(2026, 0, 30),
    platform: "youtube_shorts",
    niche: "home coffee",
    audience: "new baristas"
  });
  assert.equal(plan.days.length, 30);
  assert.equal(plan.days[0].date, "2026-01-30");
  assert.equal(plan.days[2].date, "2026-02-01");
  assert.equal(plan.days[0].idea.includes("home coffee"), true);
  assert.equal(plan.days[0].idea.includes("new baristas"), true);
  assert.match(plan.days[0].action, /subscribe/);
  assert.equal(plan.startFollowers, 230);
  assert.equal(plan.targetFollowers, 1000);
});

test("growth progress recalculates remaining daily pace and handles reached milestones", () => {
  const plan = createGrowthPlan({ startFollowers: 900, targetFollowers: 1000, startDate: "2026-01-01" });
  plan.days[0].followers = "40";
  plan.days[0].views = "1200";
  plan.days[0].completed = true;
  const progress = growthProgress(plan);
  assert.equal(progress.currentFollowers, 940);
  assert.equal(progress.remaining, 60);
  assert.equal(progress.dailyTarget, 3);
  assert.equal(progress.completed, 1);
  assert.equal(progress.views, 1200);
  plan.days[1].followers = "60";
  assert.equal(growthProgress(plan).reached, true);
});

test("particle hero inline module is allowed by the strict CSP hash", async () => {
  const html = await readFile(new URL("../public/index.html", import.meta.url), "utf8");
  const headers = await readFile(new URL("../public/_headers", import.meta.url), "utf8");
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, "particle scene module exists");
  const source = match[1].replace(/\r\n/g, "\n");
  const hash = createHash("sha256").update(source, "utf8").digest("base64");
  assert.ok(headers.includes(`'sha256-${hash}'`), "CSP permits only this inline module");
  assert.match(headers, /script-src[^\n]*https:\/\/cdn\.jsdelivr\.net/);
});
