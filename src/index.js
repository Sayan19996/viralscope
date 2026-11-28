// ViralScope — Cloudflare Worker entry point.
//
//   GET  /api/health   liveness
//   GET  /api/config   public settings for the UI
//   POST /api/upload   Turnstile + quota check, then streams the video to Gemini; returns a signed ticket
//   GET  /api/file     polls Gemini processing state (ticket required)
//   POST /api/analyze  single-use per ticket; model rates the rubric, the score is computed here
//
// Everything else is served from /public by the static-assets binding.

import { MAX_BYTES, MAX_SECONDS, PLATFORMS, GOALS, LANGUAGES } from "./config.js";
import { computeScore, normalizeReport, parseModelJson, sanitizeMeta, str } from "./scoring.js";
import { SYSTEM_PROMPT, buildUserPrompt, RESPONSE_SCHEMA } from "./prompt.js";
import { uploadStream, getFile, deleteFile, generate, extractText } from "./gemini.js";
import { signingSecret, issueTicket, verifyTicket, ipKey, verifyTurnstile, checkAccessCode } from "./security.js";
import { dayStub } from "./quota.js";
import { HttpError, json } from "./http.js";

export { QuotaCounter } from "./quota.js";

const FILE_NAME = /^files\/[a-z0-9-]{1,64}$/i;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);

    const t0 = Date.now();
    const rid = crypto.randomUUID().slice(0, 8);
    const log = { rid, path: url.pathname, method: request.method };
    let res;
    try {
      res = await route(request, env, ctx, url, log);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : "Unexpected server error. Please retry.";
      if (!(err instanceof HttpError)) log.error = String(err?.stack || err).slice(0, 500);
      else log.error = err.message.slice(0, 200);
      res = json({ error: message, ...(err.extra || {}) }, status);
    }
    log.status = res.status;
    log.ms = Date.now() - t0;
    console.log(JSON.stringify(log));
    res.headers.set("x-request-id", rid);
    return res;
  },
};

async function route(request, env, ctx, url, log) {
  const { pathname } = url;
  const m = request.method;

  if (pathname === "/api/health" && m === "GET") return json({ ok: true });
  if (pathname === "/api/config" && m === "GET") return config(env);

  if (!env.GEMINI_API_KEY) throw new HttpError(503, "Service is not configured yet (missing GEMINI_API_KEY).");
  checkAccessCode(env, request);
  const secret = signingSecret(env);
  const ip = await ipKey(secret, request);

  if (pathname === "/api/upload" && m === "POST") {
    await burst(env.WRITE_LIMITER, ip);
    return upload(request, env, secret, ip, log);
  }
  if (pathname === "/api/file" && m === "GET") {
    await burst(env.POLL_LIMITER, ip);
    return fileStatus(request, env, url, secret);
  }
  if (pathname === "/api/analyze" && m === "POST") {
    await burst(env.WRITE_LIMITER, ip);
    return analyze(request, env, ctx, secret, log);
  }
  throw new HttpError(404, "Not found");
}

function config(env) {
  return json(
    {
      maxBytes: MAX_BYTES,
      maxSeconds: MAX_SECONDS,
      accessCodeRequired: Boolean(env.ACCESS_CODE),
      turnstileSiteKey: env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY ? env.TURNSTILE_SITE_KEY : null,
      dailyLimitPerUser: intVar(env.DAILY_LIMIT_PER_IP, 5),
      platforms: Object.fromEntries(Object.entries(PLATFORMS).map(([k, p]) => [k, { label: p.label, sweetSpot: p.sweetSpot }])),
      languages: LANGUAGES,
    },
    200,
    { "cache-control": "public, max-age=60" }
  );
}

async function burst(limiter, key) {
  if (!limiter) return; // binding not configured
  const { success } = await limiter.limit({ key });
  if (!success) throw new HttpError(429, "Too many requests. Slow down and try again in a minute.");
}

// ---------------------------------------------------------------------------
async function upload(request, env, secret, ip, log) {
  const size = Number(request.headers.get("content-length"));
  const mime = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  const declaredDuration = Number(request.headers.get("x-video-duration") || 0);
  if (!request.body || !size) throw new HttpError(411, "Content-Length header is required.");
  if (size > MAX_BYTES) throw new HttpError(413, `Video is larger than ${Math.round(MAX_BYTES / 1048576)} MB. Export at 1080p or trim it.`);
  if (!/^video\/[a-z0-9.+-]+$/.test(mime)) throw new HttpError(415, "Only video files are accepted.");
  if (declaredDuration > MAX_SECONDS + 2) throw new HttpError(413, `Video is longer than ${MAX_SECONDS / 60} minutes. Short-form only.`);

  await verifyTurnstile(env, request.headers.get("x-turnstile-token"), request);

  const perIp = intVar(env.DAILY_LIMIT_PER_IP, 5);
  const global = intVar(env.DAILY_LIMIT_GLOBAL, 200);
  const stub = env.QUOTA ? dayStub(env) : null;
  let remaining = null;
  if (stub) {
    const q = await stub.consume(ip, perIp, global);
    if (!q.ok) {
      throw new HttpError(
        429,
        q.reason === "ip"
          ? `You've used today's ${perIp} free analyses. Come back tomorrow (resets 05:30 IST).`
          : "Today's free capacity is used up. Please come back tomorrow (resets 05:30 IST)."
      );
    }
    remaining = q.remaining;
  }

  try {
    const f = await uploadStream(env, request.body, size, mime);
    log.bytes = size;
    return json({ name: f.name, mimeType: f.mimeType, state: f.state, ticket: await issueTicket(secret, f.name), remaining });
  } catch (err) {
    if (stub) await stub.refund(ip).catch(() => {});
    throw err;
  }
}

async function fileStatus(request, env, url, secret) {
  const name = url.searchParams.get("name") || "";
  if (!FILE_NAME.test(name)) throw new HttpError(400, "Bad file reference.");
  await verifyTicket(secret, name, request.headers.get("x-ticket"));
  return json(await getFile(env, name));
}

async function analyze(request, env, ctx, secret, log) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") throw new HttpError(400, "JSON body required.");
  const name = String(body.name || "");
  if (!FILE_NAME.test(name)) throw new HttpError(400, "Missing uploaded file reference.");
  const issuedAt = await verifyTicket(secret, name, body.ticket);

  const platformKey = body.platform in PLATFORMS ? body.platform : "instagram_reels";
  const goalKey = body.goal in GOALS ? body.goal : "views";
  const platform = PLATFORMS[platformKey];
  const mimeType = /^video\/[a-z0-9.+-]+$/.test(body.mimeType || "") ? body.mimeType : "video/mp4";
  const meta = sanitizeMeta(body.meta);
  if (meta.duration > MAX_SECONDS + 2) throw new HttpError(413, `Video is longer than ${MAX_SECONDS / 60} minutes. Short-form only.`);

  const language = LANGUAGES.includes(body.language) ? body.language : "";
  const c = {
    niche: str(body.niche, 120),
    audience: str(body.audience, 160),
    caption: str(body.caption, 2200),
    followers: str(body.followers, 30),
    language,
  };

  // Single use per upload: stops one ticket from burning the quota repeatedly.
  const stub = env.QUOTA ? dayStub(env, issuedAt) : null;
  if (stub && !(await stub.claimTicket(name))) {
    throw new HttpError(409, "This upload was already analysed. Upload the video again to re-run it.");
  }

  const base = env.GEMINI_BASE || "https://generativelanguage.googleapis.com";
  const videoPart = { fileData: { mimeType, fileUri: `${base}/v1beta/${name}` } };
  // Sample 2 fps for clips up to 90 s so quick cuts in the first seconds are actually seen.
  if (!meta.duration || meta.duration <= 90) videoPart.videoMetadata = { fps: 2 };

  const payload = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [{ role: "user", parts: [videoPart, { text: buildUserPrompt(platform, goalKey, c, meta) }] }],
    generationConfig: { temperature: 0.4, responseMimeType: "application/json", responseSchema: RESPONSE_SCHEMA },
  };

  let report, model;
  try {
    const out = await generate(env, payload);
    model = out.model;
    const parsed = parseModelJson(extractText(out.data));
    if (!parsed || !parsed.scores) throw new HttpError(502, "The AI returned an unreadable answer. Please retry.");
    report = normalizeReport(parsed);
    report._scores = parsed.scores;
  } catch (err) {
    // Let the user retry with the same upload.
    if (stub) await stub.releaseTicket(name).catch(() => {});
    throw err;
  }

  ctx.waitUntil(deleteFile(env, name));

  const scoring = computeScore(report._scores, platformKey, goalKey, meta);
  delete report._scores;
  log.model = model;
  log.score = scoring.score;
  return json({ platform: platform.label, platformKey, goal: goalKey, model, meta, ...scoring, report });
}

function intVar(v, d) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : d;
}
