/** @typedef {'discipline'|'intelligence'|'vitality'|'social'|'creativity'} StatName */
/** @typedef {'daily'|'weekly'|'side'} QuestKind */

export const STAT_LABELS = {
  discipline: "Discipline",
  intelligence: "Intelligence",
  vitality: "Vitality",
  social: "Social",
  creativity: "Creativity",
};

export const PENALTY_ROTATION = [
  "No reels or social posting tomorrow.",
  "No music during the next study block.",
  "30 minutes of cleaning before leisure time.",
];

export const LEVEL_UNLOCKS = [
  { level: 2, title: "Mini Outing", description: "A short guilt-free outing or cafe break." },
  { level: 3, title: "Small Purchase", description: "A small reward or useful item." },
  { level: 5, title: "Creative Experiment", description: "A content experiment or passion-project session." },
  { level: 7, title: "Big Reward", description: "A larger planned reward after sustained consistency." },
];

export function today() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function weekKey(dayIso) {
  const d = new Date(`${dayIso}T12:00:00`);
  const y = getISOWeekYear(d);
  const w = getISOWeek(d);
  return `${y}-W${String(w).padStart(2, "0")}`;
}

function getISOWeekYear(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  return t.getUTCFullYear();
}

function getISOWeek(d) {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t - yearStart) / 86400000 + 1) / 7);
}

export function levelRequirement(level) {
  return 100 + (Math.max(level, 1) - 1) * 20;
}

export function levelState(totalXp) {
  let remaining = Math.max(totalXp, 0);
  let level = 1;
  let requirement = levelRequirement(level);
  while (remaining >= requirement) {
    remaining -= requirement;
    level += 1;
    requirement = levelRequirement(level);
  }
  return {
    level,
    xp_into_level: remaining,
    required_xp: requirement,
  };
}

export function questStatus(quest, dayIso) {
  if (quest.kind === "daily") {
    if (quest.completions.includes(dayIso)) return "completed";
    if (quest.misses.includes(dayIso)) return "missed";
    return "open";
  }
  if (quest.kind === "weekly") {
    const wk = weekKey(dayIso);
    return quest.completions.some((e) => e.startsWith(`${wk}:`)) ? "completed" : "open";
  }
  return quest.completions.includes(dayIso) ? "completed" : "open";
}

export function recentSummary(quests, days = 30) {
  const dailies = quests.filter((q) => q.kind === "daily");
  const summary = [];
  const base = new Date();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const day = new Date(base);
    day.setDate(day.getDate() - offset);
    const marker = day.toISOString().slice(0, 10);
    const completed = dailies.reduce((n, q) => n + (q.completions.includes(marker) ? 1 : 0), 0);
    const missed = dailies.reduce((n, q) => n + (q.misses.includes(marker) ? 1 : 0), 0);
    summary.push({
      date: marker,
      completed,
      missed,
      perfect: dailies.length > 0 && completed === dailies.length,
    });
  }
  return summary;
}

export function streakDays(summary) {
  let streak = 0;
  for (let i = summary.length - 1; i >= 0; i -= 1) {
    if (summary[i].perfect) streak += 1;
    else break;
  }
  return streak;
}

export function rankState(quests, summary) {
  const dailies = quests.filter((q) => q.kind === "daily");
  const totalSlots = Math.max(1, dailies.length * summary.length);
  const completionRate = summary.reduce((s, item) => s + item.completed, 0) / totalSlots;
  const weeklyClears = quests
    .filter((q) => q.kind === "weekly")
    .reduce((n, q) => n + q.completions.filter((e) => e.includes(":")).length, 0);

  if (completionRate >= 0.9) {
    return { letter: "S", label: "System runs automatically", completion_rate: Math.round(completionRate * 100) };
  }
  if (completionRate >= 0.8) {
    return { letter: "A", label: "Discipline without reminders", completion_rate: Math.round(completionRate * 100) };
  }
  if (completionRate >= 0.7 && weeklyClears >= 2) {
    return { letter: "B", label: "80% consistency", completion_rate: Math.round(completionRate * 100) };
  }
  if (completionRate >= 0.6 && weeklyClears >= 1) {
    return { letter: "C", label: "70% plus weekly growth", completion_rate: Math.round(completionRate * 100) };
  }
  if (completionRate >= 0.45) {
    return { letter: "D", label: "Building consistency", completion_rate: Math.round(completionRate * 100) };
  }
  return { letter: "E", label: "Inconsistent", completion_rate: Math.round(completionRate * 100) };
}

/**
 * @param {object} profile — row from profiles + stat_xp object
 * @param {object[]} questRows — DB-shaped quests
 * @param {object[]} penaltyRows
 * @param {object[]} logRows — activity_logs ordered desc by created_at, { message } or full row
 */
export function buildApiState(profile, questRows, penaltyRows, logRows) {
  const dayIso = today();
  const statXp = {};
  Object.keys(STAT_LABELS).forEach((k) => {
    statXp[k] = profile.stat_xp?.[k] ?? 0;
  });

  const quests = questRows.map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    kind: row.kind,
    stat: row.stat,
    statLabel: STAT_LABELS[row.stat],
    xp: row.xp,
    penaltyXp: row.penalty_xp,
    status: questStatus(
      {
        kind: row.kind,
        completions: row.completions ?? [],
        misses: row.misses ?? [],
      },
      dayIso,
    ),
    completions: row.completions ?? [],
    misses: row.misses ?? [],
  }));

  const dailies = quests.filter((q) => q.kind === "daily");
  const dailyTotal = dailies.length;
  const dailyCompleted = dailies.filter((q) => q.status === "completed").length;
  const dailyMissed = dailies.filter((q) => q.status === "missed").length;

  const summary = recentSummary(
    questRows.map((row) => ({
      kind: row.kind,
      completions: row.completions ?? [],
      misses: row.misses ?? [],
    })),
  );

  const lvl = levelState(profile.total_xp ?? 0);
  const nextUnlock = LEVEL_UNLOCKS.find((u) => u.level > lvl.level) ?? null;

  const stats = Object.keys(STAT_LABELS).map((key) => ({
    key,
    label: STAT_LABELS[key],
    xp: statXp[key] ?? 0,
  }));
  stats.sort((a, b) => b.xp - a.xp);

  const rank = rankState(
    questRows.map((row) => ({
      kind: row.kind,
      completions: row.completions ?? [],
      misses: row.misses ?? [],
    })),
    summary,
  );

  const logMessages = logRows.map((r) => r.message ?? r);

  return {
    player: {
      name: profile.display_name ?? "Player",
      totalXp: profile.total_xp ?? 0,
      level: lvl.level,
      xpIntoLevel: lvl.xp_into_level,
      xpForNextLevel: lvl.required_xp,
      streak: streakDays(summary),
      rank,
      stats,
    },
    today: {
      date: dayIso,
      completedDaily: dailyCompleted,
      missedDaily: dailyMissed,
      totalDaily: dailyTotal,
      quests,
    },
    questManager: {
      quests,
      stats: Object.keys(STAT_LABELS).map((key) => ({ key, label: STAT_LABELS[key] })),
      kinds: [
        { key: "daily", label: "Daily" },
        { key: "weekly", label: "Weekly" },
        { key: "side", label: "Side" },
      ],
    },
    penalties: penaltyRows.map((p) => ({
      id: p.id,
      title: p.title,
      createdOn: p.created_on ?? p.createdOn,
      resolved: p.resolved,
    })),
    progress: summary,
    nextUnlock,
    log: logMessages,
  };
}

export function formatLogMessage(body) {
  const ts = new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${ts} - ${body}`;
}

export const DEFAULT_QUESTS = [
  {
    title: "Focused Study Session",
    description: "Finish one focused study session without distractions.",
    kind: "daily",
    stat: "intelligence",
    xp: 10,
    penalty_xp: -15,
  },
  {
    title: "Movement Block",
    description: "Do 20 to 30 minutes of movement, walking, or exercise.",
    kind: "daily",
    stat: "vitality",
    xp: 10,
    penalty_xp: -15,
  },
  {
    title: "Protect Bedtime",
    description: "No doom scrolling before bed.",
    kind: "daily",
    stat: "discipline",
    xp: 10,
    penalty_xp: -15,
  },
  {
    title: "LeetCode Set",
    description: "Finish 3 LeetCode problems this week.",
    kind: "weekly",
    stat: "intelligence",
    xp: 40,
    penalty_xp: 0,
  },
  {
    title: "Post One Video",
    description: "Ship one reel, short, or video this week.",
    kind: "weekly",
    stat: "creativity",
    xp: 35,
    penalty_xp: 0,
  },
  {
    title: "Deep Clean Reset",
    description: "Do one meaningful room reset or deep clean session.",
    kind: "weekly",
    stat: "discipline",
    xp: 30,
    penalty_xp: 0,
  },
  {
    title: "Read 10 Pages",
    description: "Read 10 pages of a useful or inspiring book.",
    kind: "side",
    stat: "intelligence",
    xp: 5,
    penalty_xp: 0,
  },
  {
    title: "Journal One Page",
    description: "Write one page of reflection or planning.",
    kind: "side",
    stat: "creativity",
    xp: 5,
    penalty_xp: 0,
  },
  {
    title: "Learn 5 German Words",
    description: "Add 5 new German words to memory today.",
    kind: "side",
    stat: "social",
    xp: 5,
    penalty_xp: 0,
  },
];
