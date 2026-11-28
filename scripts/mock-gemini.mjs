// Local stand-in for the Gemini API, so you can develop and test without spending quota.
//   node scripts/mock-gemini.mjs            (listens on :9999)
// Behaviour: primary model returns 429 (exercises the fallback), the fallback rejects
// videoMetadata once (exercises the fps-strip retry), then answers with a valid report.
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT || 9999);
const files = new Map(); // name -> polls
const log = [];
let rejectedFps = false;

const dim = (s, what) => ({ score: s, evidence: `0:00-0:03 ${what}`, fix: `Improve ${what}` });
const REPORT = {
  verdict: "Useful tip, but the first 3 seconds are a slow intro, so most viewers swipe before the value.",
  detected: { topic: "Excel shortcuts", format: "talking head + screen recording", language: "English", hasBurnedInCaptions: false, hasVoice: true, hasMusic: false },
  scores: {
    hook: dim(4, "greeting instead of a hook"), retention: dim(5, "pause at 0:12"), shareability: dim(6, "practical tip"),
    engagement: dim(4, "no question asked"), clarity: dim(7, "single clear idea"), audio: dim(6, "clear voice, room echo"),
    production: dim(5, "text near bottom UI"), follow_trigger: dim(3, "no series promise"),
  },
  strengths: ["Clear, confident voice", "One idea per video"],
  edits: [
    { timestamp: "0:20", category: "PACING", impact: "LOW", issue: "Pause", fix: "Jump cut" },
    { timestamp: "0:00-0:03", category: "HOOK", impact: "HIGH", issue: "Opens with 'Hi guys'", fix: "Cut to 0:04 and open on the result" },
    { timestamp: "0:00-0:30", category: "CAPTIONS_TEXT", impact: "BOGUS", issue: "No captions", fix: "Add burned-in captions" },
  ],
  retentionRisks: [{ timestamp: "0:12", reason: "1.5 s of dead air" }],
  hookRewrites: [{ onScreenText: "Stop doing this in Excel", spokenLine: "You're wasting 2 hours a day on this", why: "Leads with pain" }],
  caption: "This one shortcut saves me 2 hours a week. Save it for later.",
  hashtags: ["exceltips", "#productivity", "#viral"],
  coverIdea: "Use the before/after frame at 0:05",
  followCta: "Say 'Part 2 tomorrow: the shortcut nobody uses' at 0:28",
  nextVideoIdeas: ["Part 2: Power Query in 30 s"],
};

const send = (res, status, obj, headers = {}) => {
  res.writeHead(status, { "content-type": "application/json", ...headers });
  res.end(typeof obj === "string" ? obj : JSON.stringify(obj));
};

http
  .createServer((req, res) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => { size += c.length; if (size < 200_000) chunks.push(c); });
    req.on("end", () => {
      const u = req.url;
      const body = Buffer.concat(chunks).toString();
      log.push({ method: req.method, url: u, key: req.headers["x-goog-api-key"] || null, bytes: size, contentLength: req.headers["content-length"] || null, body: body.slice(0, 20000) });

      if (u === "/__log") return send(res, 200, log);
      if (u.startsWith("/upload/v1beta/files") && req.headers["x-goog-upload-command"] === "start") {
        const id = Math.random().toString(36).slice(2, 10);
        return send(res, 200, {}, { "x-goog-upload-url": `http://127.0.0.1:${PORT}/session/${id}` });
      }
      if (u.startsWith("/session/")) {
        const name = `files/${u.split("/")[2]}`;
        files.set(name, 0);
        return send(res, 200, { file: { name, uri: `https://generativelanguage.googleapis.com/v1beta/${name}`, mimeType: "video/mp4", state: "PROCESSING", sizeBytes: String(size) } });
      }
      const fm = u.match(/^\/v1beta\/(files\/[a-z0-9]+)$/);
      if (fm) {
        if (!files.has(fm[1])) return send(res, 404, { error: { message: "not found" } });
        if (req.method === "DELETE") { files.delete(fm[1]); return send(res, 200, {}); }
        const n = files.get(fm[1]) + 1;
        files.set(fm[1], n);
        return send(res, 200, { name: fm[1], state: n > 1 ? "ACTIVE" : "PROCESSING" });
      }
      if (u.includes(":generateContent")) {
        if (!req.headers["x-goog-api-key"]) return send(res, 403, { error: { message: "no key" } });
        if (u.includes(process.env.MOCK_QUOTA_MODEL || "gemini-3.5-flash")) return send(res, 429, { error: { message: "Resource has been exhausted" } });
        if (!rejectedFps && body.includes("videoMetadata")) {
          rejectedFps = true;
          return send(res, 400, { error: { message: "Invalid JSON payload received. Unknown name \"videoMetadata\"" } });
        }
        return send(res, 200, { candidates: [{ finishReason: "STOP", content: { parts: [{ text: "thinking", thought: true }, { text: JSON.stringify(REPORT) }] } }] });
      }
      send(res, 404, { error: { message: "mock: no route" } });
    });
  })
  .listen(PORT, "127.0.0.1", () => console.log(`mock gemini on :${PORT}`));
