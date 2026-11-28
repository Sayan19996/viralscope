const DAYS = [
  ["Pain-point promise", "Problem / solution", "Name one frustrating problem [audience] has with [niche] and show a small, specific win.", "If [audience] struggle with [niche], try this."],
  ["The costly mistake", "Mistake teardown", "Show a common beginner mistake, why it fails, and the better move.", "Stop doing this if you want [audience outcome]."],
  ["Myth versus fact", "Myth-busting", "Challenge one popular belief in your niche, then demonstrate the truth.", "Most people get this wrong about [niche]."],
  ["Three-step quick win", "Fast tutorial", "Teach three steps viewers can try today; make each step visible.", "Here are 3 quick steps to [audience outcome]."],
  ["Before and after", "Transformation", "Show a real before/after or a clearly labelled example, and explain what changed.", "I changed one thing in [niche] and got this result."],
  ["A personal lesson", "Short story", "Tell a brief story about a real lesson you learned; end with what viewers can use.", "I wish I knew this before I started [niche]."],
  ["Answer a real question", "FAQ response", "Answer one question people actually ask you; invite the next question.", "You asked: how do you [niche task]?"],
  ["Show your process", "Behind the scenes", "Record your actual process from first step to finished result.", "Here is what [niche task] looks like behind the scenes."],
  ["Compare two options", "A versus B", "Compare two approaches fairly and explain who each one suits.", " [Option A] or [option B] for [audience]?"],
  ["A saveable checklist", "Checklist", "Give viewers a concise checklist they can pause and save.", "Save this [niche] checklist before you [task]."],
  ["React with expertise", "Expert reaction", "Respond to a relevant claim or trend with your own useful context; credit the source.", "My honest take on this [niche] advice."],
  ["A small case study", "Case study", "Break down a real example and focus on one lesson, not an unsupported promise.", "What this [niche] example can teach you."],
  ["Make it simpler", "Plain-language explainer", "Explain one confusing term in plain language with a concrete example.", " [Niche term] explained in under 30 seconds."],
  ["Reply to a comment", "Comment reply", "Answer a genuine audience comment on screen and ask a helpful follow-up.", "Answering your question about [niche]."],
  ["A quick tool demo", "Screen-recorded demo", "Demonstrate one tool or workflow and show the result, not just the interface.", "Watch me use [tool] to [audience outcome]."],
  ["What I would do first", "Starter roadmap", "Give a beginner one realistic first step and one thing to skip.", "Starting [niche] today? Do this first."],
  ["Spot the difference", "Visual comparison", "Show two examples side by side and explain the details that matter.", "Can you spot what makes this [niche example] work?"],
  ["A useful unpopular opinion", "Opinion with evidence", "Share a respectful, defensible point of view and give the reason behind it.", "Unpopular [niche] opinion: [clear point]."],
  ["Do this, not that", "Quick contrast", "Show a less effective approach next to a better alternative.", "Instead of [common approach], try this."],
  ["A viewer challenge", "Participatory prompt", "Set a simple, safe challenge viewers can try and report back on.", "Try this [niche] challenge and tell me what happens."],
  ["The result, then the steps", "Outcome breakdown", "Lead with a real result, then explain the steps and context behind it.", "Here is how I got [real result] with [niche method]."],
  ["Three things to avoid", "Rapid list", "List three specific pitfalls and make the most important one the payoff.", "Avoid these 3 [niche] mistakes."],
  ["Part two of a series", "Series episode", "Continue your strongest topic with a clear series label and a distinct new takeaway.", "Part 2: one more way to [audience outcome]."],
  ["Build something in public", "Process update", "Show progress on a real project and share what did not work as well as what did.", "Day [number] of building [project]: here's what changed."],
  ["A niche-specific reaction", "Trend adaptation", "Use a trend only if it helps explain a real niche insight; keep your original point central.", "This trend is a good way to explain [niche insight]."],
  ["Answer the next question", "FAQ follow-up", "Use a question from comments or your audience research and answer it with an example.", "The follow-up to your question about [niche]."],
  ["A one-minute mini lesson", "Mini lesson", "Teach one slightly deeper idea with a hook, two clear steps, and a concise takeaway.", "In 30 seconds, understand [useful niche concept]."],
  ["Your best-performing idea, improved", "Remix a winner", "Revisit a topic that earned saves, shares, or thoughtful comments; change the hook and add new value.", "The most useful [niche] tip I shared deserves a better example."],
  ["Invite the audience in", "Community question", "Ask one narrow question your ideal viewers can answer from experience, then join the discussion.", "If you work on [audience problem], which part is hardest?"],
  ["Month-end recap and next promise", "Series finale", "Share the most useful lesson from the month and preview the next episode in your series.", "One month of [niche lessons]: start with this."]
];

const PLATFORM_ACTIONS = {
  instagram_reels: "Give viewers a specific reason to save or send this to a friend; reply thoughtfully to early comments.",
  youtube_shorts: "Connect this Short to the next episode in your series and invite viewers to subscribe for that specific value.",
  facebook_reels: "Make the takeaway useful to share with a friend or relevant group; join the conversation in the comments.",
  tiktok: "End with one focused question, then make a reply video to a useful comment."
};

const PLATFORMS = {
  instagram_reels: "Instagram Reels",
  youtube_shorts: "YouTube Shorts",
  facebook_reels: "Facebook Reels",
  tiktok: "TikTok"
};

function localDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function count(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

export function createGrowthPlan({ startFollowers = 0, targetFollowers = 1000, startDate = new Date(), platform = "instagram_reels", niche = "", audience = "" } = {}) {
  const start = count(startFollowers);
  const target = count(targetFollowers);
  const dateParts = typeof startDate === "string" && /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  const startAt = dateParts
    ? new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]))
    : new Date(startDate);
  if (Number.isNaN(startAt.getTime())) throw new TypeError("A valid plan start date is required.");
  const topic = niche.trim() || "your niche";
  const viewer = audience.trim() || "your ideal viewer";

  return {
    version: 1,
    startFollowers: start,
    targetFollowers: target,
    platform: PLATFORMS[platform] || PLATFORMS.instagram_reels,
    niche: topic,
    audience: viewer,
    days: DAYS.map(([theme, format, idea, hook], index) => {
      const date = new Date(startAt);
      date.setDate(startAt.getDate() + index);
      return {
        day: index + 1,
        date: localDate(date),
        theme,
        format,
        idea: idea.replaceAll("[niche]", topic).replaceAll("[audience]", viewer).replaceAll("[audience outcome]", "a practical result"),
        hook: hook.trim().replaceAll("[niche]", topic).replaceAll("[audience]", viewer).replaceAll("[audience outcome]", "a practical result"),
        action: PLATFORM_ACTIONS[platform] || PLATFORM_ACTIONS.instagram_reels,
        views: "",
        followers: "",
        completed: false
      };
    })
  };
}

export function growthProgress(plan) {
  const days = Array.isArray(plan?.days) ? plan.days : [];
  const followersGained = days.reduce((total, day) => total + count(day.followers), 0);
  const views = days.reduce((total, day) => total + count(day.views), 0);
  const currentFollowers = count(plan?.startFollowers) + followersGained;
  const target = count(plan?.targetFollowers);
  const remaining = Math.max(0, target - currentFollowers);
  const openDays = days.filter((day) => !day.completed).length;

  return {
    followersGained,
    views,
    currentFollowers,
    remaining,
    completed: days.filter((day) => day.completed).length,
    totalDays: days.length,
    dailyTarget: openDays ? Math.ceil(remaining / openDays) : remaining,
    progressPercent: target === 0 ? 100 : Math.min(100, Math.round((currentFollowers / target) * 100)),
    reached: currentFollowers >= target
  };
}
