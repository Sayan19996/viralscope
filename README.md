# ViralScope

ViralScope is a pre-publish AI audit for **short-form video**: Instagram Reels, YouTube Shorts, Facebook Reels and TikTok, up to 3 minutes long.

The landing page opens with a Three.js particle-wave hero (10,000 points in one draw call), with reduced-motion support. Upload a clip and you get:
- a 0–100 potential score
- 8 rubric scores, each with evidence and a fix
- timestamped edits, ordered by impact
- 3 hook rewrites
- a retention-risk map
- a caption and hashtags
- a cover-frame idea, a follow/subscribe CTA, and ideas for turning the clip into a series

Build a repeatable publishing habit with the **30-day growth sprint**:
- 30 daily short-video prompts tailored to your niche, audience and chosen platform
- practical hooks, varied formats, and a platform-specific engagement action for each day
- a configurable follower/subscriber milestone, with the remaining daily pace recalculated as results are logged
- private tracking for published videos, views and new followers/subscribers (saved only in your browser)

The milestone is a planning target, not a follower forecast or guarantee. Growth depends on the content, audience response, account and platform distribution.

| | |
|---|---|
| AI | Google Gemini API, free tier (`gemini-3.5-flash`, falling back to `gemini-2.5-flash`). The model watches the frames and hears the audio. |
| Hosting | Cloudflare Workers + static assets, auto-deployed from git (Workers Builds). |
| State | One SQLite Durable Object per day (quota + single-use tickets). Free plan compatible. |
| Cost | ₹0 within the free tiers. |

---

## 1. Deploy (≈15 minutes)

### Prerequisites
- A GitHub account and a free Cloudflare account
- A Gemini API key: https://aistudio.google.com/apikey
- Node 20+ (only needed for running it locally)

### Steps

**1. Push to GitHub**
```bash
cd viralscope
git init && git add . && git commit -m "ViralScope v1"
git branch -M main
git remote add origin https://github.com/<you>/viralscope.git
git push -u origin main
```

**2. Connect the repo to Cloudflare.** In the dashboard, go to **Workers & Pages → Create → Import a repository** and pick `viralscope`. Keep the defaults: build command empty, deploy command `npx wrangler deploy`. The first deploy creates the Durable Object and the rate-limit bindings automatically.

**3. Add secrets.** Go to Worker → **Settings → Variables and Secrets → Add**, type **Secret**:

| Name | Required | Value |
|---|---|---|
| `GEMINI_API_KEY` | yes | your AI Studio key |
| `SESSION_SECRET` | yes | output of `openssl rand -base64 32` |
| `TURNSTILE_SECRET` | before public launch | see step 4 |
| `ACCESS_CODE` | optional | a password, for a private beta |

**4. Turn on bot protection (Turnstile, free).**
- Dashboard → **Turnstile → Add widget**.
- Hostname: your `*.workers.dev` URL or your custom domain. Mode: Managed.
- Put the **site key** in `wrangler.jsonc` → `vars.TURNSTILE_SITE_KEY`, then commit and push.
- Put the **secret key** in the `TURNSTILE_SECRET` secret.
- Turnstile switches on only when both are set.

**5. Match the daily cap to your Gemini quota.**
- In AI Studio → Usage / Rate limits, read the requests-per-day for your models.
- Set `DAILY_LIMIT_GLOBAL` in `wrangler.jsonc` comfortably below that number. Each analysis is roughly one request, or two if it falls back to the second model.
- `DAILY_LIMIT_PER_IP` (default 5) is the per-visitor allowance.

**6. Optional: custom domain.** Worker → **Settings → Domains & Routes → Add custom domain**.

**7. Smoke test.**
- Open `https://<your-worker>.workers.dev/api/health`. It should return `{"ok":true}`.
- Upload a real 15–60 s vertical Reel.
- Check the logs under Worker → **Observability**. Each request logs one JSON line with route, status, ms, model and score. IPs and video content are never logged.

From then on, every push to `main` redeploys. CI (`.github/workflows/ci.yml`) runs unit tests, the end-to-end test and a deploy dry-run on every push and PR.

> Review the operator/contact details in `public/privacy.html` before sharing the link.

---

## 2. Run locally

```bash
npm install
cp .dev.vars.example .dev.vars    # add your real key
npm run dev                        # http://localhost:8787 (uses your real Gemini quota)

npm run dev:mock                   # no key needed: runs against scripts/mock-gemini.mjs
npm test                           # unit tests (scoring, tickets, parsing)
npm run test:e2e                   # full flow: wrangler dev + mock Gemini (12 checks)
npm run check                      # deploy dry-run
```

---

## 3. How the score works

1. The model rates **8 dimensions from 0 to 10**, and must cite timestamps for each: hook, retention & pacing, shareability (sends), engagement triggers, clarity, audio, production & format, follow trigger.
   - It is calibrated so that 5 = an average creator's post; most videos land between 3 and 6.
2. The **score is computed in code** (`src/scoring.js`), not by the model:
   `Σ score × platform weight × goal multiplier`, normalised to 0–100, then minus hard penalties for:
   - not 9:16
   - below 720p
   - over 3 min
   - under 5 s
3. The platform weights follow each platform's stated ranking signals. For Instagram Reels these are watch time, sends per reach and likes per reach. Change them in `src/config.js`.

**It is a content-quality score, not a view forecast.** Reach also depends on account history, timing and trends, and none of that is in the file. The History panel lets each user log real 7-day views; once 5 or more videos are logged, it shows how well the score correlates with them. Use this to tune the weights for your niche.

---

## 4. Security & abuse protection

| Threat | Protection |
|---|---|
| Bots draining your Gemini quota | Turnstile on upload; per-visitor and global **daily caps** (Durable Object); burst limits of 8 uploads/analyses per minute and 60 polls per minute per visitor |
| Re-running the AI on one upload | Upload returns an **HMAC-signed ticket**, bound to that file and valid for 30 min; analysis is **single-use** per ticket (409 on reuse) |
| Analysing or probing someone else's file | Ticket must match the file name; the Gemini `fileUri` is built server-side, never taken from the client |
| Long or huge files | 95 MB cap (Cloudflare Free allows 100 MB); 3-min cap checked client-side and server-side; MIME must be `video/*` |
| Prompt injection via caption/video text | The system prompt treats captions and on-screen text as content to evaluate; output is schema-constrained, then normalised and length-capped |
| XSS | All model output is HTML-escaped; strict CSP (`script-src 'self'`, no inline scripts, no eval) |
| Key leakage | The Gemini key lives only in a Worker secret and is never sent to the browser |
| Privacy | Raw IPs are never stored (keyed hash only, deleted after 3 days); the video is deleted from Gemini after analysis; history stays in the user's browser |

---

## 5. Limits you should know

- **Gemini free tier:**
  - Content may be used by Google to improve its products, which is why the app warns users.
  - Quotas are per Google Cloud project.
  - When daily capacity runs out, users get a clean "come back tomorrow" message.
  - **Before charging anyone, enable billing on the Gemini project.** Paid-tier data isn't used for training.
- **Cloudflare Workers Free:**
  - 100k requests/day and 10 ms CPU per request. The upload is streamed (`FixedLengthStream`), so CPU use stays tiny.
  - Durable Objects Free: 100k requests/day.
- **Model names change.** If Google retires a model, edit `GEMINI_MODEL` / `FALLBACK_MODEL` in `wrangler.jsonc` and push. No code changes are needed.
- **Browser preview:** some HEVC `.mov` files can't be previewed in desktop Chrome. Analysis still works, but the client can't check duration or aspect ratio, so the server-side checks rely on what's declared.

---

## 6. Project layout

```
src/
  index.js        router, upload / poll / analyze handlers, structured logs
  config.js       platforms, weights, goals, rubric, limits
  scoring.js      deterministic score, penalties, output normalisation
  prompt.js       system prompt, user prompt, Gemini response schema
  gemini.js       streamed resumable upload, status, generate with retries/fallback
  security.js     HMAC tickets, IP hashing, Turnstile, access code
  quota.js        QuotaCounter Durable Object (daily caps, single-use tickets)
  http.js         JSON responses + security headers
public/
  index.html, app.js, growth.js, app.css, privacy.html, _headers (CSP etc.), robots.txt
scripts/
  mock-gemini.mjs local Gemini stand-in
  e2e.mjs         end-to-end test
test/unit.test.mjs
```

## 7. Roadmap (highest value first)

1. **Real performance data:** connect the Instagram Graph API and YouTube Analytics API so reach, average watch time and sends are pulled in automatically, then fit the platform weights to real outcomes. This is what makes the score defensible against generic "virality score" tools.
2. Accounts + paid plan (Razorpay); switch the Gemini project to billing at the same time.
3. Before/after: re-upload the edited cut and show the score change.
4. Browser-side compression (ffmpeg.wasm) for files over 95 MB.
