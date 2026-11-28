// Thin Gemini REST client: resumable upload (streamed), file status, generateContent with fallbacks.
import { HttpError } from "./http.js";

const DEFAULT_BASE = "https://generativelanguage.googleapis.com";
const base = (env) => env.GEMINI_BASE || DEFAULT_BASE;
const keyHeader = (env) => ({ "x-goog-api-key": env.GEMINI_API_KEY });

export async function uploadStream(env, body, size, mime) {
  const start = await fetch(`${base(env)}/upload/v1beta/files`, {
    method: "POST",
    headers: {
      ...keyHeader(env),
      "X-Goog-Upload-Protocol": "resumable",
      "X-Goog-Upload-Command": "start",
      "X-Goog-Upload-Header-Content-Length": String(size),
      "X-Goog-Upload-Header-Content-Type": mime,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ file: { display_name: `viralscope-${Date.now()}` } }),
  });
  if (!start.ok) throw await upstreamError(start, "Could not start the upload");
  const uploadUrl = start.headers.get("x-goog-upload-url");
  if (start.body) await start.body.cancel();
  if (!uploadUrl) throw new HttpError(502, "The AI service did not return an upload URL.");

  // FixedLengthStream gives the outgoing request an exact Content-Length while streaming,
  // so nothing is buffered in the Worker (128 MB memory, 10 ms CPU on the free plan).
  const { readable, writable } = new FixedLengthStream(size);
  const [res] = await Promise.all([
    fetch(uploadUrl, {
      method: "POST",
      headers: { "X-Goog-Upload-Offset": "0", "X-Goog-Upload-Command": "upload, finalize" },
      body: readable,
    }),
    body.pipeTo(writable),
  ]);
  if (!res.ok) throw await upstreamError(res, "Upload failed");
  const f = (await res.json()).file || {};
  if (!f.name || !f.uri) throw new HttpError(502, "Upload finished but no file reference came back.");
  return { name: f.name, uri: f.uri, mimeType: f.mimeType || mime, state: f.state };
}

export async function getFile(env, name) {
  const res = await fetch(`${base(env)}/v1beta/${name}`, { headers: keyHeader(env) });
  if (res.status === 404) throw new HttpError(410, "This upload has expired. Please upload the video again.");
  if (!res.ok) throw await upstreamError(res, "Could not read file status");
  const d = await res.json();
  return { state: d.state, error: d.error?.message || null };
}

export function deleteFile(env, name) {
  return fetch(`${base(env)}/v1beta/${name}`, { method: "DELETE", headers: keyHeader(env) })
    .then((r) => r.body?.cancel())
    .catch(() => {});
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Try the primary model, then the fallback. Retries transient 5xx once per model,
 * moves on for quota (429) / unknown model (404), and drops videoMetadata if a model rejects it.
 */
export async function generate(env, payload) {
  const models = [env.GEMINI_MODEL || "gemini-3.5-flash", env.FALLBACK_MODEL || "gemini-2.5-flash"].filter(
    (m, i, a) => m && a.indexOf(m) === i
  );
  let lastErr;
  let body = payload;
  for (const model of models) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await fetch(`${base(env)}/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { ...keyHeader(env), "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok) return { data: await res.json(), model };
      lastErr = await upstreamError(res, `Model ${model} failed`);

      if (res.status === 400 && hasVideoMetadata(body) && /fps|video_?metadata/i.test(lastErr.message)) {
        body = stripVideoMetadata(body);
        continue; // retry same model without custom fps
      }
      if ((res.status === 500 || res.status === 503) && attempt === 0) {
        await sleep(1500);
        continue;
      }
      break; // 429, 404, other 4xx, or second 5xx -> next model
    }
    if (lastErr && ![404, 429, 502, 503].includes(lastErr.status)) break;
  }
  if (lastErr?.status === 429) {
    throw new HttpError(429, "The AI's free daily capacity is used up. Please try again later (it resets at midnight Pacific time).");
  }
  throw lastErr || new HttpError(502, "The AI service failed.");
}

export function extractText(data) {
  const fb = data?.promptFeedback;
  if (fb?.blockReason) throw new HttpError(422, `The AI refused this video (${fb.blockReason}). Try a different clip.`);
  const cand = data?.candidates?.[0];
  if (!cand) throw new HttpError(502, "The AI returned no answer. Please retry.");
  if (["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII"].includes(cand.finishReason)) {
    throw new HttpError(422, `The AI refused this video (${cand.finishReason}). Try a different clip.`);
  }
  return (cand.content?.parts || [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
}

function hasVideoMetadata(p) {
  return p.contents?.[0]?.parts?.some((x) => x.videoMetadata);
}
function stripVideoMetadata(p) {
  const c = structuredClone(p);
  c.contents[0].parts = c.contents[0].parts.map(({ videoMetadata, ...rest }) => rest);
  return c;
}

async function upstreamError(res, prefix) {
  let detail = "";
  try {
    const t = await res.text();
    try {
      detail = JSON.parse(t).error?.message || t;
    } catch {
      detail = t;
    }
  } catch {}
  const status = res.status === 429 ? 429 : res.status === 404 ? 404 : res.status >= 500 ? 502 : res.status;
  return new HttpError(status, `${prefix} (${res.status}): ${String(detail).slice(0, 300)}`);
}
