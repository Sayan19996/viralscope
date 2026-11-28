// Signed upload tickets, IP hashing, Turnstile verification, constant-time compare.
// Uses only WebCrypto, so it runs in Workers and in Node 20+ (for tests).
import { HttpError } from "./http.js";
import { TICKET_TTL_SECONDS } from "./config.js";

const enc = new TextEncoder();
const keyCache = new Map();

async function hmacKey(secret) {
  if (!keyCache.has(secret)) {
    keyCache.set(
      secret,
      crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"])
    );
  }
  return keyCache.get(secret);
}

async function hmac(secret, msg) {
  const sig = await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(msg));
  return b64url(new Uint8Array(sig));
}

function b64url(bytes) {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** SESSION_SECRET is recommended; otherwise derive one from the API key so tickets still can't be forged. */
export function signingSecret(env) {
  if (env.SESSION_SECRET && env.SESSION_SECRET.length >= 16) return env.SESSION_SECRET;
  if (!env.GEMINI_API_KEY) throw new HttpError(500, "Server is not configured.");
  return `derived:${env.GEMINI_API_KEY}`;
}

/** Ticket binds an uploaded Gemini file to this server and expires. Format: "<exp>.<sig>". */
export async function issueTicket(secret, fileName, now = Date.now()) {
  const exp = Math.floor(now / 1000) + TICKET_TTL_SECONDS;
  return `${exp}.${await hmac(secret, `ticket|${fileName}|${exp}`)}`;
}

/** Returns the ticket's issue time (ms) when valid; throws otherwise. */
export async function verifyTicket(secret, fileName, ticket, now = Date.now()) {
  const m = /^(\d{9,12})\.([A-Za-z0-9_-]{20,})$/.exec(ticket || "");
  if (!m) throw new HttpError(401, "Missing or malformed upload ticket. Upload the video again.");
  const exp = Number(m[1]);
  if (exp * 1000 < now) throw new HttpError(401, "Upload ticket expired. Upload the video again.");
  const expected = await hmac(secret, `ticket|${fileName}|${exp}`);
  if (!safeEqual(expected, m[2])) throw new HttpError(401, "Invalid upload ticket.");
  return (exp - TICKET_TTL_SECONDS) * 1000;
}

/** Store only a keyed hash of the IP (privacy), never the raw address. */
export async function ipKey(secret, request) {
  const ip = request.headers.get("cf-connecting-ip") || "local";
  return (await hmac(secret, `ip|${ip}`)).slice(0, 22);
}

export function safeEqual(a, b) {
  a = String(a);
  b = String(b);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function verifyTurnstile(env, token, request) {
  if (!env.TURNSTILE_SECRET) return; // Turnstile disabled
  if (!token) throw new HttpError(403, "Please complete the human check first.");
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) form.append("remoteip", ip);
  const res = await fetch(env.TURNSTILE_VERIFY_URL || "https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: form,
  });
  const d = await res.json().catch(() => ({}));
  if (!d.success) throw new HttpError(403, "Human check failed or expired. Please try again.");
}

export function checkAccessCode(env, request) {
  if (!env.ACCESS_CODE) return;
  if (!safeEqual(request.headers.get("x-access-code") || "", env.ACCESS_CODE)) {
    throw new HttpError(401, "Wrong or missing access code.");
  }
}
