// End-to-end test: real Worker (wrangler dev) against the mock Gemini server.
//   npm run test:e2e
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { rmSync } from "node:fs";

const MOCK = 9999;
const PORT = 8799;
const B = `http://127.0.0.1:${PORT}`;
const procs = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function start(cmd, args, env = {}) {
  const p = spawn(cmd, args, { env: { ...process.env, NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost", ...env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  p.stderr.on("data", (d) => (out += d));
  procs.push(p);
  return { p, out: () => out };
}
function stopAll() {
  for (const p of procs) {
    try { process.kill(-p.pid, "SIGTERM"); } catch { try { p.kill("SIGTERM"); } catch {} }
  }
}

async function waitFor(url, ms = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await sleep(500);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

const video = new Uint8Array(3 * 1024 * 1024).map((_, i) => i % 251);
let IP = "203.0.113.1";
const ipH = () => ({ "cf-connecting-ip": IP });
const upload = (headers = {}) =>
  fetch(`${B}/api/upload`, { method: "POST", headers: { "content-type": "video/mp4", "x-video-duration": "30", ...ipH(), ...headers }, body: video });

let step = 0;
const ok = (msg) => console.log(`  ✓ ${++step}. ${msg}`);

try {
  rmSync(".wrangler/e2e-state", { recursive: true, force: true }); // fresh quota state every run
  start(process.execPath, ["scripts/mock-gemini.mjs"], { MOCK_PORT: String(MOCK) });
  const wd = start(process.execPath, [
    "node_modules/wrangler/bin/wrangler.js", "dev", "--port", String(PORT), "--ip", "127.0.0.1", "--persist-to", ".wrangler/e2e-state",
    "--var", `GEMINI_BASE:http://127.0.0.1:${MOCK}`,
    "--var", "GEMINI_API_KEY:test-key",
    "--var", "SESSION_SECRET:e2e-session-secret-0123456789",
    "--var", "DAILY_LIMIT_PER_IP:3",
    "--var", "DAILY_LIMIT_GLOBAL:100",
  ]);
  await waitFor(`http://127.0.0.1:${MOCK}/__log`);
  await waitFor(`${B}/api/health`).catch((e) => { console.error(wd.out()); throw e; });
  console.log("E2E against wrangler dev + mock Gemini");

  // static + headers
  const home = await fetch(`${B}/`);
  assert.equal(home.status, 200);
  assert.match(home.headers.get("content-security-policy") || "", /default-src 'self'/);
  ok("homepage served with CSP");

  const cfg = await (await fetch(`${B}/api/config`)).json();
  assert.equal(cfg.maxSeconds, 180);
  assert.deepEqual(Object.keys(cfg.platforms).sort(), ["facebook_reels", "instagram_reels", "tiktok", "youtube_shorts"]);
  assert.equal(cfg.dailyLimitPerUser, 3);
  ok("config: short-form platforms only, 3-min cap");

  // validation
  let r = await fetch(`${B}/api/upload`, { method: "POST", headers: { "content-type": "text/plain" }, body: "hi" });
  assert.equal(r.status, 415);
  r = await upload({ "x-video-duration": "600" });
  assert.equal(r.status, 413);
  ok("rejects non-video and >3-min uploads");

  // happy path
  r = await upload();
  assert.equal(r.status, 200, await r.clone().text());
  const up = await r.json();
  assert.match(up.name, /^files\//);
  assert.ok(up.ticket);
  assert.equal(up.remaining, 2);
  ok(`upload streamed (3 MB) → ${up.name}, ticket issued, 2 left today`);

  r = await fetch(`${B}/api/file?name=${up.name}`, { headers: { "x-ticket": "123456789.bogusbogusbogusbogusbogus", ...ipH() } });
  assert.equal(r.status, 401);
  ok("status poll with forged ticket → 401");

  let st;
  for (let i = 0; i < 5; i++) {
    st = await (await fetch(`${B}/api/file?name=${up.name}`, { headers: { "x-ticket": up.ticket, ...ipH() } })).json();
    if (st.state === "ACTIVE") break;
  }
  assert.equal(st.state, "ACTIVE");
  ok("status poll → ACTIVE");

  const analyzeBody = { name: up.name, ticket: up.ticket, mimeType: "video/mp4", platform: "youtube_shorts", goal: "followers", meta: { duration: 30, width: 1080, height: 1920 }, niche: "Excel tips", language: "Hinglish" };
  r = await fetch(`${B}/api/analyze`, { method: "POST", headers: { "content-type": "application/json", ...ipH() }, body: JSON.stringify({ ...analyzeBody, name: "files/someoneelse" }) });
  assert.equal(r.status, 401);
  ok("analyze someone else's file with my ticket → 401");

  r = await fetch(`${B}/api/analyze`, { method: "POST", headers: { "content-type": "application/json", ...ipH() }, body: JSON.stringify(analyzeBody) });
  const res = await r.json();
  assert.equal(r.status, 200, JSON.stringify(res));
  assert.equal(res.model, "gemini-2.5-flash");
  assert.equal(res.platform, "YouTube Shorts");
  assert.ok(res.score > 0 && res.score < 100);
  assert.deepEqual(res.report.edits.map((e) => e.impact), ["HIGH", "MEDIUM", "LOW"]);
  assert.ok(!res.report.hashtags.includes("#viral"), "spam hashtags filtered");
  ok(`analyze → score ${res.score} (${res.tier}); fallback model used after 429; videoMetadata retry handled`);

  r = await fetch(`${B}/api/analyze`, { method: "POST", headers: { "content-type": "application/json", ...ipH() }, body: JSON.stringify(analyzeBody) });
  assert.equal(r.status, 409);
  ok("re-using the same ticket → 409 (single use)");

  await sleep(500);
  const log = await (await fetch(`http://127.0.0.1:${MOCK}/__log`)).json();
  const sess = log.find((l) => l.url.startsWith("/session/"));
  assert.equal(sess.bytes, video.length);
  assert.equal(Number(sess.contentLength), video.length);
  assert.ok(log.some((l) => l.method === "DELETE" && l.url === `/v1beta/${up.name}`));
  const gen = log.filter((l) => l.url.includes(":generateContent"));
  assert.ok(gen[0].body.includes(`"fileUri":"http://127.0.0.1:${MOCK}/v1beta/${up.name}"`));
  assert.ok(gen[0].body.includes("Hinglish"));
  assert.ok(gen.every((l) => l.key === "test-key"));
  ok("mock saw exact Content-Length, server-built fileUri, API key, and file DELETE");

  // daily quota (limit 3) for a fresh visitor: 3 uploads ok, the 4th is refused
  IP = "203.0.113.2";
  assert.equal((await upload()).status, 200);
  assert.equal((await upload()).status, 200);
  assert.equal((await upload()).status, 200);
  r = await upload();
  assert.equal(r.status, 429);
  assert.match((await r.json()).error, /today's 3 free analyses/);
  ok("per-visitor daily quota enforced (4th upload → 429)");

  // burst limiter: hammer status endpoint
  IP = "203.0.113.3";
  let burst = 0;
  for (let i = 0; i < 80; i++) {
    const x = await fetch(`${B}/api/file?name=${up.name}`, { headers: { "x-ticket": up.ticket, ...ipH() } });
    if (x.status === 429) { burst++; break; }
  }
  assert.equal(burst, 1);
  ok("burst rate limiter returns 429 when hammered");

  console.log(`\nAll ${step} e2e checks passed.`);
} catch (e) {
  console.error("\nE2E FAILED:", e.message);
  process.exitCode = 1;
} finally {
  stopAll();
}
