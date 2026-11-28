"use strict";
import { createGrowthPlan, growthProgress } from "./growth.js";

(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const MIME = { mov: "video/quicktime", mp4: "video/mp4", m4v: "video/mp4", webm: "video/webm", mkv: "video/x-matroska", "3gp": "video/3gpp", avi: "video/x-msvideo", mpeg: "video/mpeg", mpg: "video/mpeg" };

  const state = {
    file: null,
    meta: {},
    platform: "instagram_reels",
    goal: "views",
    upload: null, // { name, mimeType, ticket } — reusable for a retry if analysis fails
    turnstileToken: null,
    turnstileId: null,
    busy: false,
    cfg: { maxBytes: 95 * 1048576, maxSeconds: 180, accessCodeRequired: false, turnstileSiteKey: null, languages: [] },
  };

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  // ---------------- 30-day growth sprint ----------------
  const savedPlan = store.get("vs_growth", null);
  let growthPlan = savedPlan && savedPlan.version === 1 && Array.isArray(savedPlan.days) ? savedPlan : null;

  function renderGrowthPlan() {
    const output = $("#growthOutput");
    if (!growthPlan) {
      output.classList.add("hidden");
      output.innerHTML = "";
      return;
    }

    const progress = growthProgress(growthPlan);
    output.classList.remove("hidden");
    output.innerHTML = `
      <div class="growth-summary">
        <div class="growth-metric"><b>${progress.currentFollowers.toLocaleString()}</b><span>tracked followers / subscribers</span></div>
        <div class="growth-metric"><b>${progress.remaining.toLocaleString()}</b><span>more to reach ${growthPlan.targetFollowers.toLocaleString()}</span></div>
        <div class="growth-metric"><b>${progress.dailyTarget.toLocaleString()}</b><span>per remaining day to stay on pace</span></div>
        <div class="growth-metric"><b>${progress.completed}/${progress.totalDays}</b><span>videos marked published</span></div>
      </div>
      <div class="growth-progress" role="progressbar" aria-label="Progress toward follower milestone" aria-valuenow="${progress.progressPercent}" aria-valuemin="0" aria-valuemax="100">
        <span style="width:${progress.progressPercent}%"></span>
      </div>
      <p class="note">${progress.reached ? "Milestone reached. Keep testing and serving your audience." : `Logged ${progress.followersGained.toLocaleString()} new followers and ${progress.views.toLocaleString()} views so far. The daily target recalculates as you log results.`}</p>
      <div class="growth-plan-heading">
        <div><h3>${esc(growthPlan.platform)} · 30 daily video prompts</h3><span class="note">${esc(growthPlan.niche)} · for ${esc(growthPlan.audience)}</span></div>
        <button id="replaceGrowthPlan" class="ghost" type="button">Start a fresh plan</button>
      </div>
      <div class="growth-days">
        ${growthPlan.days.map((day) => `
          <article class="growth-day${day.completed ? " published" : ""}">
            <label class="growth-check"><input type="checkbox" data-growth-done="${day.day}" ${day.completed ? "checked" : ""} /><span>Day ${day.day} · ${esc(day.date)}</span></label>
            <div class="growth-day-content">
              <span class="growth-format">${esc(day.format)}</span>
              <h4>${esc(day.theme)}</h4>
              <p>${esc(day.idea)}</p>
              <p class="growth-hook">Hook: “${esc(day.hook)}”</p>
              <p class="note">Growth action: ${esc(day.action)}</p>
              <div class="row growth-log">
                <div><label for="growth-views-${day.day}">Views</label><input id="growth-views-${day.day}" type="number" min="0" step="1" inputmode="numeric" data-growth-metric="views" data-growth-day="${day.day}" value="${esc(day.views)}" /></div>
                <div><label for="growth-followers-${day.day}">New follows / subs</label><input id="growth-followers-${day.day}" type="number" min="0" step="1" inputmode="numeric" data-growth-metric="followers" data-growth-day="${day.day}" value="${esc(day.followers)}" /></div>
              </div>
            </div>
          </article>`).join("")}
      </div>`;
  }

  $("#createGrowthPlan").addEventListener("click", () => {
    if (!$("#growthTarget").value.trim()) {
      $("#growthError").textContent = "Enter the follower / subscriber milestone you want to track.";
      $("#growthError").style.display = "block";
      return;
    }
    const target = Number($("#growthTarget").value);
    if (!Number.isSafeInteger(target) || target < 0 || target > 1000000000) {
      $("#growthError").textContent = "Enter a milestone from 0 to 1,000,000,000.";
      $("#growthError").style.display = "block";
      return;
    }
    if (growthPlan && !confirm("Replace your saved 30-day plan and its logged progress?")) return;
    const followers = Number($("#followers").value);
    growthPlan = createGrowthPlan({
      startFollowers: Number.isSafeInteger(followers) && followers >= 0 ? followers : 0,
      targetFollowers: target,
      platform: state.platform,
      niche: $("#niche").value,
      audience: $("#audience").value
    });
    store.set("vs_growth", growthPlan);
    $("#growthError").style.display = "none";
    renderGrowthPlan();
  });

  $("#growthOutput").addEventListener("change", (event) => {
    const checkbox = event.target.closest("[data-growth-done]");
    const metric = event.target.closest("[data-growth-metric]");
    if (checkbox) {
      const day = growthPlan?.days.find((item) => item.day === Number(checkbox.dataset.growthDone));
      if (day) day.completed = checkbox.checked;
    } else if (metric) {
      const day = growthPlan?.days.find((item) => item.day === Number(metric.dataset.growthDay));
      if (day) day[metric.dataset.growthMetric] = metric.value;
    } else {
      return;
    }
    store.set("vs_growth", growthPlan);
    renderGrowthPlan();
  });

  $("#growthOutput").addEventListener("click", (event) => {
    if (event.target.id !== "replaceGrowthPlan" || !confirm("Replace your saved 30-day plan and its logged progress?")) return;
    growthPlan = null;
    store.set("vs_growth", null);
    $("#growthTarget").value = "1000";
    $("#createGrowthPlan").click();
  });
  renderGrowthPlan();

  // ---------------- config ----------------
  fetch("/api/config")
    .then((r) => r.json())
    .then((cfg) => {
      Object.assign(state.cfg, cfg);
      $("#maxmb").textContent = Math.round(cfg.maxBytes / 1048576);
      $("#maxmin").textContent = Math.round(cfg.maxSeconds / 60);
      const sel = $("#language");
      for (const l of cfg.languages || []) if (l) sel.insertAdjacentHTML("beforeend", `<option>${esc(l)}</option>`);
      sel.value = store.get("vs_lang", "");
      if (cfg.accessCodeRequired) {
        $("#codewrap").classList.remove("hidden");
        $("#code").value = store.get("vs_code", "");
      }
      if (cfg.turnstileSiteKey) loadTurnstile(cfg.turnstileSiteKey);
      updateGo();
    })
    .catch(() => showErr("Couldn't reach the server. Check your connection and reload."));

  // ---------------- Turnstile (optional) ----------------
  function loadTurnstile(siteKey) {
    window.__vsTurnstileReady = () => {
      state.turnstileId = window.turnstile.render("#turnstile", {
        sitekey: siteKey,
        theme: "dark",
        callback: (t) => { state.turnstileToken = t; updateGo(); },
        "expired-callback": () => { state.turnstileToken = null; updateGo(); },
        "error-callback": () => { state.turnstileToken = null; updateGo(); },
      });
    };
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__vsTurnstileReady";
    s.async = true;
    s.defer = true;
    document.head.appendChild(s);
  }
  function resetTurnstile() {
    state.turnstileToken = null;
    if (window.turnstile && state.turnstileId != null) window.turnstile.reset(state.turnstileId);
  }

  // ---------------- form controls ----------------
  for (const id of ["platform", "goal"]) {
    $("#" + id).addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      for (const x of $("#" + id).children) {
        x.classList.toggle("on", x === b);
        x.setAttribute("aria-pressed", String(x === b));
      }
      state[id] = b.dataset.v;
    });
  }
  $("#language").addEventListener("change", (e) => store.set("vs_lang", e.target.value));

  const drop = $("#drop"), input = $("#file"), video = $("#preview");
  drop.addEventListener("click", () => input.click());
  drop.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
  ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
  ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
  drop.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) pick(f); });
  input.addEventListener("change", () => input.files[0] && pick(input.files[0]));

  function mimeFor(f) {
    if (f.type && f.type.startsWith("video/")) return f.type;
    return MIME[(f.name.split(".").pop() || "").toLowerCase()] || "";
  }

  function pick(f) {
    hideErr();
    if (!mimeFor(f)) return showErr("That doesn't look like a video file.");
    if (f.size > state.cfg.maxBytes) {
      return showErr(`File is ${(f.size / 1048576).toFixed(1)} MB; the limit is ${Math.round(state.cfg.maxBytes / 1048576)} MB. Export at 1080p (bitrate ~8 Mbps) or trim it.`);
    }
    state.file = f;
    state.meta = {};
    state.upload = null;
    if (video.src) URL.revokeObjectURL(video.src);
    video.src = URL.createObjectURL(f);
    video.classList.remove("hidden");
    drop.classList.add("hidden");
    $("#meta").textContent = "Reading video…";
    video.onloadedmetadata = () => {
      state.meta = { duration: video.duration, width: video.videoWidth, height: video.videoHeight };
      showMeta();
    };
    video.onerror = () => {
      // e.g. HEVC on some desktops: the browser can't preview, but the AI can still read it.
      state.meta = {};
      $("#meta").innerHTML = `${esc(f.name)} · ${(f.size / 1048576).toFixed(1)} MB · preview not supported in this browser (analysis still works) · <a href="#" id="change">change</a>`;
      bindChange();
    };
    $("#go").textContent = "Analyze video";
    updateGo();
  }

  function showMeta() {
    const m = state.meta;
    const warn = [];
    if (m.width && m.height && m.width >= m.height) warn.push("not vertical (9:16 recommended)");
    if (m.duration > state.cfg.maxSeconds) warn.push(`longer than ${Math.round(state.cfg.maxSeconds / 60)} min, trim it first`);
    $("#meta").innerHTML =
      `${esc(state.file.name)} · ${(state.file.size / 1048576).toFixed(1)} MB · ${m.width}×${m.height} · ${fmt(m.duration)}` +
      (warn.length ? ` · <b style="color:#ffd0a6">⚠ ${esc(warn.join(", "))}</b>` : "") +
      ` · <a href="#" id="change">change</a>`;
    bindChange();
    updateGo();
  }
  function bindChange() {
    $("#change").onclick = (e) => { e.preventDefault(); input.value = ""; input.click(); };
  }

  function updateGo() {
    const tooLong = state.meta.duration > state.cfg.maxSeconds;
    const needsHuman = state.cfg.turnstileSiteKey && !state.turnstileToken && !state.upload;
    $("#go").disabled = state.busy || !state.file || tooLong || Boolean(needsHuman);
  }

  const fmt = (s) => { s = Math.round(s || 0); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
  const toSeconds = (ts) => { const m = String(ts).match(/(\d+):(\d{1,2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

  // ---------------- run ----------------
  $("#go").addEventListener("click", run);

  async function run() {
    hideErr();
    state.busy = true;
    updateGo();
    $("#steps").style.display = "block";
    const code = $("#code").value.trim();
    if (state.cfg.accessCodeRequired) store.set("vs_code", code);
    const auth = code ? { "x-access-code": code } : {};

    try {
      if (!state.upload) {
        setStep("up");
        const up = await uploadWithProgress(state.file, {
          ...auth,
          "x-video-duration": String(state.meta.duration || 0),
          ...(state.turnstileToken ? { "x-turnstile-token": state.turnstileToken } : {}),
        });
        resetTurnstile();
        state.upload = { name: up.name, mimeType: up.mimeType, ticket: up.ticket };
        if (up.remaining != null) $("#quota").textContent = `${up.remaining} free ${up.remaining === 1 ? "analysis" : "analyses"} left today.`;
      }
      setStep("proc");
      await waitActive(state.upload, auth);
      setStep("ai");
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "content-type": "application/json", ...auth },
        body: JSON.stringify({
          name: state.upload.name,
          ticket: state.upload.ticket,
          mimeType: state.upload.mimeType,
          platform: state.platform,
          goal: state.goal,
          meta: state.meta,
          niche: $("#niche").value,
          audience: $("#audience").value,
          followers: $("#followers").value,
          language: $("#language").value,
          caption: $("#caption").value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const e = new Error(data.error || `Analysis failed (${res.status})`);
        e.status = res.status;
        throw e;
      }
      setStep("done");
      state.upload = null; // file is deleted server-side; a new run needs a new upload
      render(data);
      saveHistory(data);
      $("#go").textContent = "Analyze again (re-uploads)";
    } catch (e) {
      const retryable = state.upload && ![401, 409, 410].includes(e.status);
      if (!retryable) state.upload = null;
      $("#go").textContent = retryable ? "Retry analysis (no re-upload)" : "Analyze video";
      showErr(e.message || String(e));
      setStep(null);
    } finally {
      state.busy = false;
      updateGo();
    }
  }

  function uploadWithProgress(file, headers) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", "/api/upload");
      xhr.setRequestHeader("content-type", mimeFor(file));
      for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
      xhr.upload.onprogress = (e) => {
        if (!e.lengthComputable) return;
        const p = Math.round((e.loaded / e.total) * 100);
        $("#pct").textContent = p + "%";
        $("#barfill").style.width = p + "%";
      };
      xhr.onload = () => {
        let d = {};
        try { d = JSON.parse(xhr.responseText); } catch {}
        if (xhr.status < 300 && d.ticket) return resolve(d);
        const err = new Error(d.error || (xhr.status === 413 ? "File too large." : `Upload failed (${xhr.status}).`));
        err.status = xhr.status;
        resetTurnstile();
        reject(err);
      };
      xhr.onerror = () => { resetTurnstile(); reject(new Error("Network error during upload. Check your connection and retry.")); };
      xhr.send(file);
    });
  }

  async function waitActive(up, auth) {
    const t0 = Date.now();
    while (Date.now() - t0 < 180000) {
      const r = await fetch(`/api/file?name=${encodeURIComponent(up.name)}`, { headers: { ...auth, "x-ticket": up.ticket } });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { const e = new Error(d.error || "Status check failed"); e.status = r.status; throw e; }
      if (d.state === "ACTIVE") return;
      if (d.state === "FAILED") { const e = new Error("The AI couldn't process this video. Re-export as MP4 (H.264, AAC) and try again."); e.status = 410; throw e; }
      await new Promise((res) => setTimeout(res, 2500));
    }
    throw new Error("Video processing timed out. Try again, or use a shorter clip.");
  }

  function setStep(s) {
    const order = ["up", "proc", "ai"];
    const idx = s === "done" ? 3 : order.indexOf(s);
    document.querySelectorAll(".step").forEach((el) => {
      const i = order.indexOf(el.dataset.s);
      el.classList.toggle("done", idx >= 0 && i < idx);
      el.classList.toggle("active", i === idx);
    });
    if (s === null || s === "up") { $("#pct").textContent = ""; $("#barfill").style.width = "0"; }
  }
  function showErr(m) { const e = $("#err"); e.textContent = m; e.style.display = "block"; }
  function hideErr() { $("#err").style.display = "none"; }

  // ---------------- render ----------------
  const colorFor = (s) => (s >= 65 ? "var(--good)" : s >= 50 ? "var(--mid)" : "var(--bad)");

  function render(d) {
    const r = d.report || {};
    const det = r.detected || {};
    const col = colorFor(d.score);
    const C = 2 * Math.PI * 74, off = C * (1 - d.score / 100);
    const ts = (t) => (t ? `<span class="ts" role="button" tabindex="0" data-ts="${esc(t)}">${esc(t)}</span>` : "");
    const list = (a) => (a || []).map((s) => `<li>${esc(s)}</li>`).join("");

    $("#results").innerHTML = `
    <div class="card">
      <div class="hero">
        <div class="ring" aria-label="Score ${d.score} out of 100">
          <svg width="170" height="170" aria-hidden="true"><circle cx="85" cy="85" r="74" stroke="#262c3d" stroke-width="12" fill="none"/>
          <circle cx="85" cy="85" r="74" stroke="${col}" stroke-width="12" fill="none" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}"/></svg>
          <div class="num"><div><b>${d.score}</b><span>/ 100 potential</span></div></div>
        </div>
        <div>
          <span class="tier" style="background:${col};color:#111">${esc(d.tier)}</span>
          <div class="verdict">${esc(r.verdict)}</div>
          <div class="chips">
            <span class="chip">${esc(d.platform)}</span><span class="chip">Goal: ${esc(d.goal)}</span>
            ${det.format ? `<span class="chip">${esc(det.format)}</span>` : ""}${det.topic ? `<span class="chip">${esc(det.topic)}</span>` : ""}
            <span class="chip">${det.hasBurnedInCaptions ? "Captions ✓" : "No burned-in captions"}</span>
          </div>
          ${(d.penalties || []).map((p) => `<div class="pen">−${p.points} · ${esc(p.reason)}</div>`).join("")}
          <div class="actions"><button type="button" class="ghost" id="copyReport">Copy full report</button></div>
        </div>
      </div>
    </div>

    <div class="grid sec">
      <div class="card">
        <h2>Fix these first</h2>
        ${(r.edits || []).map((e) => `<div class="edit"><div>${ts(e.timestamp)}</div><div>
          <div><span class="imp ${esc(e.impact)}">${esc(e.impact)}</span><span class="cat">${esc(e.category)}</span></div>
          <div style="margin-top:4px"><b>${esc(e.issue)}</b></div><div style="color:#cdd3e1">→ ${esc(e.fix)}</div></div></div>`).join("") || "<p class='note'>No edits returned.</p>"}
      </div>
      <div class="card">
        <h2>Score breakdown <small style="text-transform:none;letter-spacing:0">(tap a row)</small></h2>
        ${(d.breakdown || []).map((b) => `<div class="dimrow"><div class="dimhead" role="button" tabindex="0"><span>${esc(b.label)} <small>· weight ${b.weight}%</small></span><span style="color:${colorFor(b.score * 10)}">${b.score}/10</span></div>
          <div class="bar"><span style="width:${b.score * 10}%;background:${colorFor(b.score * 10)}"></span></div>
          <div class="dimbody"><p><span class="k">Evidence</span><br>${esc(b.evidence)}</p><p><span class="k">Fix</span><br>${esc(b.fix)}</p></div></div>`).join("")}
      </div>
    </div>

    <div class="grid sec">
      <div class="card">
        <h2>Hook rewrites (first 2 seconds)</h2>
        ${(r.hookRewrites || []).map((h) => `<div class="hook"><div class="copyrow"><div class="ost">${esc(h.onScreenText)}</div><button type="button" class="ghost" data-copy="${esc(h.onScreenText + "\n" + h.spokenLine)}">Copy</button></div>
          <div>🎙 “${esc(h.spokenLine)}”</div><div class="note" style="margin-top:4px">${esc(h.why)}</div></div>`).join("")}
        <h2 style="margin-top:16px">Swipe-away risks</h2>
        <ul class="clean">${(r.retentionRisks || []).map((x) => `<li>${ts(x.timestamp)} · ${esc(x.reason)}</li>`).join("")}</ul>
        <h2 style="margin-top:16px">What's working</h2>
        <ul class="clean">${list(r.strengths)}</ul>
      </div>
      <div class="card">
        <div class="copyrow"><h2 style="margin:0">Caption</h2><button type="button" class="ghost" data-copy="${esc((r.caption || "") + "\n\n" + (r.hashtags || []).join(" "))}">Copy with hashtags</button></div>
        <pre class="cap">${esc(r.caption)}\n\n${esc((r.hashtags || []).join(" "))}</pre>
        <h2 style="margin-top:16px">Cover / thumbnail</h2><p style="margin:0">${esc(r.coverIdea)}</p>
        <h2 style="margin-top:16px">Follow / subscribe CTA</h2><p style="margin:0">${esc(r.followCta)}</p>
        <h2 style="margin-top:16px">Turn it into a series</h2>
        <ul class="clean">${list(r.nextVideoIdeas)}</ul>
      </div>
    </div>`;

    const res = $("#results");
    res.style.display = "block";
    res.querySelectorAll(".dimhead").forEach((h) => {
      const toggle = () => h.parentElement.classList.toggle("open");
      h.addEventListener("click", toggle);
      h.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } });
    });
    res.querySelectorAll("[data-copy]").forEach((b) => b.addEventListener("click", () => copy(b, b.dataset.copy)));
    $("#copyReport").addEventListener("click", (e) => copy(e.target, reportText(d)));
    res.querySelectorAll(".ts").forEach((t) => {
      const seek = () => {
        const s = toSeconds(t.dataset.ts);
        if (s == null || video.classList.contains("hidden")) return;
        video.currentTime = s;
        video.play().catch(() => {});
        video.scrollIntoView({ behavior: "smooth", block: "center" });
      };
      t.addEventListener("click", seek);
      t.addEventListener("keydown", (e) => { if (e.key === "Enter") seek(); });
    });
    res.scrollIntoView({ behavior: "smooth" });
  }

  async function copy(btn, text) {
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text); btn.textContent = "Copied"; } catch { btn.textContent = "Copy failed"; }
    setTimeout(() => (btn.textContent = old), 1300);
  }

  function reportText(d) {
    const r = d.report || {};
    const L = [];
    L.push(`ViralScope audit — ${d.platform} — goal: ${d.goal}`, `Score: ${d.score}/100 (${d.tier})`, "", r.verdict, "");
    (d.penalties || []).forEach((p) => L.push(`Penalty −${p.points}: ${p.reason}`));
    L.push("", "FIX THESE FIRST");
    (r.edits || []).forEach((e, i) => L.push(`${i + 1}. [${e.impact}] ${e.timestamp} ${e.issue} → ${e.fix}`));
    L.push("", "SCORES");
    (d.breakdown || []).forEach((b) => L.push(`- ${b.label}: ${b.score}/10 — ${b.fix}`));
    L.push("", "HOOK REWRITES");
    (r.hookRewrites || []).forEach((h) => L.push(`- "${h.onScreenText}" / 🎙 "${h.spokenLine}"`));
    L.push("", "CAPTION", r.caption, (r.hashtags || []).join(" "), "", `Cover: ${r.coverIdea}`, `Follow CTA: ${r.followCta}`);
    return L.join("\n");
  }

  // ---------------- history & calibration (this browser only) ----------------
  const loadHist = () => store.get("vs_hist", []);
  const storeHist = (h) => store.set("vs_hist", h.slice(0, 200));

  function saveHistory(d) {
    const h = loadHist();
    h.unshift({ id: Date.now(), date: new Date().toISOString().slice(0, 10), file: state.file?.name || "", platform: d.platform, goal: d.goal, score: d.score, views: "" });
    storeHist(h);
    renderHist();
  }

  function renderHist() {
    const h = loadHist();
    $("#historyCard").classList.toggle("hidden", h.length === 0);
    $("#hist").innerHTML =
      `<tr><th>Date</th><th>File</th><th>Platform</th><th>Score</th><th>Actual views (7 d)</th></tr>` +
      h.map((x) => `<tr><td>${esc(x.date)}</td><td>${esc(x.file)}</td><td>${esc(x.platform)}</td><td><b>${Number(x.score) || 0}</b></td>
        <td><input data-id="${esc(x.id)}" inputmode="numeric" aria-label="Actual views" value="${esc(x.views)}" placeholder="e.g. 4200" /></td></tr>`).join("");
    $("#hist").querySelectorAll("input").forEach((i) =>
      i.addEventListener("change", () => {
        const all = loadHist();
        const it = all.find((x) => String(x.id) === i.dataset.id);
        if (it) { it.views = i.value.replace(/[^\d]/g, ""); i.value = it.views; storeHist(all); calibrate(); }
      })
    );
    calibrate();
  }

  function calibrate() {
    const pts = loadHist().filter((x) => Number(x.views) > 0).map((x) => [Number(x.score), Math.log10(Number(x.views))]);
    const el = $("#calib");
    if (pts.length < 5) { el.textContent = `${pts.length}/5 videos with real views logged.`; return; }
    const n = pts.length;
    const mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    let sxy = 0, sxx = 0, syy = 0;
    for (const [x, y] of pts) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
    const r = sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0;
    const verdict = r >= 0.5 ? "the score is tracking your results well." : r >= 0.25 ? "weak but positive relationship; lean on the edits more than the number." : "the score is NOT predicting your results yet. Trust the edit list, not the number.";
    el.innerHTML = `Correlation between score and log(views) over ${n} videos: <b>r = ${r.toFixed(2)}</b>, so ${esc(verdict)}`;
  }

  $("#clearHist").addEventListener("click", () => { if (confirm("Delete all saved history in this browser?")) { storeHist([]); renderHist(); } });
  renderHist();
})();
