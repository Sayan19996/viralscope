// Deterministic scoring + defensive normalisation of model output. Pure functions.
import { PLATFORMS, GOALS, DIMENSIONS, CATEGORIES } from "./config.js";

export function computeScore(scores, platformKey, goalKey, meta = {}) {
  const p = PLATFORMS[platformKey];
  const mult = GOALS[goalKey].mult;
  const keys = Object.keys(DIMENSIONS);

  let wsum = 0;
  const w = {};
  for (const k of keys) {
    w[k] = p.weights[k] * mult[k];
    wsum += w[k];
  }

  let raw = 0;
  const breakdown = keys.map((k) => {
    const s = clampInt(scores?.[k]?.score, 0, 10);
    const weight = w[k] / wsum;
    raw += s * weight;
    return {
      key: k,
      label: DIMENSIONS[k].label,
      score: s,
      weight: Math.round(weight * 100),
      evidence: str(scores?.[k]?.evidence, 600),
      fix: str(scores?.[k]?.fix, 600),
    };
  });

  let score = Math.round(raw * 10);
  const penalties = formatPenalties(p, meta);
  for (const pen of penalties) score -= pen.points;
  score = Math.max(0, Math.min(100, score));

  return { score, tier: tierFor(score), breakdown, penalties };
}

export function formatPenalties(p, meta) {
  const out = [];
  const { width, height, duration } = meta || {};
  if (width && height) {
    const ratio = width / height;
    if (ratio > 0.8) out.push({ points: 10, reason: `Video is ${width}×${height}. ${p.label} is vertical: export 9:16 (1080×1920).` });
    else if (ratio > 0.6) out.push({ points: 3, reason: `Video is ${width}×${height} (not 9:16). It will show with bars or get cropped; export 1080×1920.` });
    if (Math.min(width, height) < 720) out.push({ points: 4, reason: `Resolution ${width}×${height} is below 720p; export at 1080×1920.` });
  }
  if (duration && duration > p.maxSeconds) out.push({ points: 10, reason: `Duration ${Math.round(duration)} s is over ${p.maxSeconds} s; ${p.label} won't push it to new viewers.` });
  if (duration && duration < 5) out.push({ points: 3, reason: `Under 5 s is usually too short to build watch time or a payoff.` });
  return out;
}

export function tierFor(score) {
  if (score >= 80) return "High potential";
  if (score >= 65) return "Strong";
  if (score >= 50) return "Average — fixable";
  if (score >= 35) return "Below average";
  return "Needs a rework";
}

// The model is constrained by a response schema, but we never trust it blindly.
export function normalizeReport(ai) {
  const a = ai && typeof ai === "object" ? ai : {};
  const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
  const det = a.detected || {};
  const impactOrder = { HIGH: 0, MEDIUM: 1, LOW: 2 };
  return {
    verdict: str(a.verdict, 700),
    detected: {
      topic: str(det.topic, 120),
      format: str(det.format, 80),
      language: str(det.language, 40),
      hasBurnedInCaptions: Boolean(det.hasBurnedInCaptions),
      hasVoice: Boolean(det.hasVoice),
      hasMusic: Boolean(det.hasMusic),
    },
    strengths: arr(a.strengths, 6).map((s) => str(s, 300)).filter(Boolean),
    edits: arr(a.edits, 12)
      .map((e) => ({
        timestamp: str(e?.timestamp, 20),
        category: CATEGORIES.includes(e?.category) ? e.category : "OTHER",
        impact: e?.impact in impactOrder ? e.impact : "MEDIUM",
        issue: str(e?.issue, 300),
        fix: str(e?.fix, 500),
      }))
      .filter((e) => e.issue || e.fix)
      .sort((x, y) => impactOrder[x.impact] - impactOrder[y.impact]),
    retentionRisks: arr(a.retentionRisks, 8).map((r) => ({ timestamp: str(r?.timestamp, 20), reason: str(r?.reason, 300) })).filter((r) => r.reason),
    hookRewrites: arr(a.hookRewrites, 4)
      .map((h) => ({ onScreenText: str(h?.onScreenText, 120), spokenLine: str(h?.spokenLine, 240), why: str(h?.why, 240) }))
      .filter((h) => h.onScreenText || h.spokenLine),
    caption: str(a.caption, 2200),
    hashtags: arr(a.hashtags, 8)
      .map((t) => str(t, 40).replace(/\s+/g, ""))
      .filter(Boolean)
      .map((t) => (t.startsWith("#") ? t : `#${t}`))
      .filter((t) => !/^#(viral|fyp|foryou|foryoupage|explore|explorepage|trending|reels)$/i.test(t)),
    coverIdea: str(a.coverIdea, 400),
    followCta: str(a.followCta, 400),
    nextVideoIdeas: arr(a.nextVideoIdeas, 4).map((s) => str(s, 300)).filter(Boolean),
  };
}

export function parseModelJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) {
      try {
        return JSON.parse(m[0]);
      } catch {}
    }
  }
  return null;
}

export function sanitizeMeta(m) {
  const n = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  return { duration: Math.round(n(m?.duration) * 10) / 10, width: Math.round(n(m?.width)), height: Math.round(n(m?.height)) };
}

export function str(v, max) {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function clampInt(v, lo, hi) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : 0;
}
