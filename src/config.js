// Static product configuration. Pure data, so it can be imported by tests.

// Cloudflare Free/Pro plans reject request bodies over 100 MB.
export const MAX_BYTES = 95 * 1024 * 1024;
// Instagram does not recommend Reels over 3 min to non-followers; Shorts max out at 3 min.
export const MAX_SECONDS = 180;
export const TICKET_TTL_SECONDS = 30 * 60;

export const PLATFORMS = {
  instagram_reels: {
    label: "Instagram Reels",
    maxSeconds: 180,
    sweetSpot: "15–90 s",
    notes:
      "Instagram says its top ranking signals are watch time (completion), sends per reach (DM shares, the strongest signal for reaching non-followers) and likes per reach; saves also count. Reels over 3 minutes are not recommended to non-followers. Original content is favoured; reposts, other apps' watermarks and recycled clips are down-ranked. Most Reels views come from non-followers.",
    weights: { hook: 0.2, retention: 0.22, shareability: 0.22, engagement: 0.08, clarity: 0.08, audio: 0.06, production: 0.06, follow_trigger: 0.08 },
  },
  youtube_shorts: {
    label: "YouTube Shorts",
    maxSeconds: 180,
    sweetSpot: "20–60 s",
    notes:
      "Shorts are judged on viewed-vs-swiped-away, average percentage viewed and loops/rewatches. Maximum length is 3 minutes. Subscribers come from a clear niche promise and series formats that make viewers want the next one; a related-video link can route Shorts viewers to long-form.",
    weights: { hook: 0.24, retention: 0.24, shareability: 0.14, engagement: 0.08, clarity: 0.08, audio: 0.06, production: 0.06, follow_trigger: 0.1 },
  },
  facebook_reels: {
    label: "Facebook Reels",
    maxSeconds: 180,
    sweetSpot: "15–60 s",
    notes:
      "Meta ranks Reels on watch time/completion, shares and meaningful comments. Facebook skews older than Instagram; relatable, emotional, practical and humorous content travels via shares to groups and Messenger. Originality is rewarded; unoriginal reposts lose reach.",
    weights: { hook: 0.2, retention: 0.22, shareability: 0.22, engagement: 0.12, clarity: 0.08, audio: 0.05, production: 0.05, follow_trigger: 0.06 },
  },
  tiktok: {
    label: "TikTok",
    maxSeconds: 180,
    sweetSpot: "15–45 s",
    notes:
      "TikTok tests each video on a small batch and expands on completion rate, rewatches, shares and comments. Native-feeling, trend-aware, sound-on content performs; overly polished ad-like content often underperforms.",
    weights: { hook: 0.24, retention: 0.24, shareability: 0.16, engagement: 0.1, clarity: 0.06, audio: 0.08, production: 0.04, follow_trigger: 0.08 },
  },
};

export const GOALS = {
  views: { label: "maximum views / reach to non-followers", mult: { hook: 1.25, retention: 1.2, shareability: 1.25, engagement: 0.9, clarity: 0.9, audio: 1, production: 0.9, follow_trigger: 0.7 } },
  followers: { label: "maximum new followers / subscribers", mult: { hook: 1, retention: 1, shareability: 1, engagement: 0.9, clarity: 1.2, audio: 1, production: 1, follow_trigger: 1.8 } },
  engagement: { label: "maximum engagement (comments, saves, shares)", mult: { hook: 1, retention: 1, shareability: 1.3, engagement: 1.8, clarity: 1, audio: 0.9, production: 0.8, follow_trigger: 0.9 } },
};

export const DIMENSIONS = {
  hook: { label: "Hook", desc: "Hook (first 1–3 s): does the opening frame + first line stop the scroll and open a curiosity loop?" },
  retention: { label: "Retention & pacing", desc: "Retention & pacing: dead air, slow setups, missing pattern interrupts, payoff placement, loopable ending." },
  shareability: { label: "Shareability (sends)", desc: "Shareability: would a viewer DM/send this to a specific friend? (relatable, useful, surprising, identity, humour)" },
  engagement: { label: "Engagement triggers", desc: "Engagement triggers: reasons to comment, save, reply or debate." },
  clarity: { label: "Clarity & value", desc: "Clarity & value: one clear idea, delivered fast, understandable with sound off (captions / on-screen text)." },
  audio: { label: "Audio", desc: "Audio: voice clarity, levels, music choice, trend/original-audio potential." },
  production: { label: "Production & format", desc: "Production & format: 9:16 framing, lighting, resolution, text inside safe zones (not under the UI), legibility, no foreign watermarks." },
  follow_trigger: { label: "Follow / subscribe trigger", desc: "Follow/subscribe trigger: a reason to follow — series hook, niche promise, personality, an earned CTA." },
};

export const CATEGORIES = ["HOOK", "PACING", "CAPTIONS_TEXT", "AUDIO", "VISUAL", "STORY", "CTA", "FORMAT", "OTHER"];

export const LANGUAGES = ["", "English", "Hindi", "Hinglish", "Bengali", "Marathi", "Tamil", "Telugu", "Gujarati", "Kannada", "Malayalam", "Punjabi", "Arabic", "Spanish"];
