import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.1/+esm";
import {
  buildApiState,
  today,
  questStatus,
  formatLogMessage,
  PENALTY_ROTATION,
  DEFAULT_QUESTS,
  weekKey,
  STAT_LABELS,
} from "./game-engine.js";

const cfg = window.__SUPABASE_CONFIG__;
if (!cfg?.url || !cfg?.anonKey) {
  document.body.innerHTML =
    '<div class="page-shell"><p class="panel" style="padding:24px">Missing Supabase configuration. Set SUPABASE_URL and SUPABASE_ANON_KEY on the server and restart.</p></div>';
  throw new Error("Missing Supabase config");
}

const supabase = createClient(cfg.url, cfg.anonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});

const playerName = document.getElementById("player-name");
const rankLetter = document.getElementById("rank-letter");
const levelNumber = document.getElementById("level-number");
const streakValue = document.getElementById("streak-value");
const xpBar = document.getElementById("xp-bar");
const xpLabel = document.getElementById("xp-label");
const rankLabel = document.getElementById("rank-label");
const nextUnlock = document.getElementById("next-unlock");
const dailySummary = document.getElementById("daily-summary");
const dailyQuests = document.getElementById("daily-quests");
const weeklyQuests = document.getElementById("weekly-quests");
const sideQuests = document.getElementById("side-quests");
const statsGrid = document.getElementById("stats-grid");
const penaltiesList = document.getElementById("penalties-list");
const penaltyCount = document.getElementById("penalty-count");
const progressGrid = document.getElementById("progress-grid");
const logList = document.getElementById("log-list");
const refreshBtn = document.getElementById("refresh-btn");
const resetBtn = document.getElementById("reset-btn");
const questForm = document.getElementById("quest-form");
const questTitleInput = document.getElementById("quest-title");
const questDescriptionInput = document.getElementById("quest-description");
const questKindInput = document.getElementById("quest-kind");
const questStatInput = document.getElementById("quest-stat");
const questXpInput = document.getElementById("quest-xp");
const questPenaltyXpInput = document.getElementById("quest-penalty-xp");
const managerMode = document.getElementById("manager-mode");
const managerQuests = document.getElementById("manager-quests");
const questCancelBtn = document.getElementById("quest-cancel-btn");
const authEmail = document.getElementById("auth-email");
const logoutBtn = document.getElementById("logout-btn");

let currentState = null;
let editingQuestId = null;
function statusFromRow(quest, dayIso) {
  return questStatus(
    {
      kind: quest.kind,
      completions: quest.completions ?? [],
      misses: quest.misses ?? [],
    },
    dayIso,
  );
}

async function requireUser() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user) {
    window.location.href = "/login";
    return null;
  }
  if (authEmail) authEmail.textContent = session.user.email ?? "";
  return session.user;
}

async function fetchGameData(userId) {
  let { data: profile, error: pe } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();

  if (pe) throw pe;

  if (!profile) {
    const emptyStats = Object.fromEntries(Object.keys(STAT_LABELS).map((k) => [k, 0]));
    const { error: insE } = await supabase.from("profiles").upsert(
      {
        id: userId,
        display_name: "Player",
        total_xp: 0,
        stat_xp: emptyStats,
      },
      { onConflict: "id" },
    );
    if (insE) throw insE;
    const res = await supabase.from("profiles").select("*").eq("id", userId).single();
    if (res.error) throw res.error;
    profile = res.data;
  }

  const [{ data: questRows, error: qe }, { data: penaltyRows, error: pene }, { data: logRows, error: le }] = await Promise.all([
    supabase.from("quests").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
    supabase.from("penalties").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
    supabase.from("activity_logs").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(24),
  ]);

  if (qe) throw qe;
  if (pene) throw pene;
  if (le) throw le;

  return {
    profile,
    questRows: questRows ?? [],
    penaltyRows: penaltyRows ?? [],
    logRows: logRows ?? [],
  };
}

async function appendLog(userId, body) {
  const message = formatLogMessage(body);
  const { error } = await supabase.from("activity_logs").insert({ user_id: userId, message });
  if (error) throw error;
}

async function ensureSeedQuests(userId) {
  const { count, error: cErr } = await supabase
    .from("quests")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId);
  if (cErr) throw cErr;
  if (count && count > 0) return;

  const rows = DEFAULT_QUESTS.map((q) => ({
    user_id: userId,
    title: q.title,
    description: q.description,
    kind: q.kind,
    stat: q.stat,
    xp: q.xp,
    penalty_xp: q.kind === "daily" ? q.penalty_xp : 0,
    completions: [],
    misses: [],
  }));
  const { error } = await supabase.from("quests").insert(rows);
  if (error) throw error;
  await appendLog(userId, "System initialized.");
  await appendLog(userId, "Visible progress is now live.");
}

async function loadState() {
  const user = await requireUser();
  if (!user) return;
  await ensureSeedQuests(user.id);
  const data = await fetchGameData(user.id);
  return buildApiState(data.profile, data.questRows, data.penaltyRows, data.logRows);
}

function questActions(quest) {
  if (quest.kind === "daily") {
    return `
      <div class="quest-actions">
        <button class="primary-btn" data-action="complete" data-id="${quest.id}" ${quest.status === "completed" ? "disabled" : ""}>Complete</button>
        <button class="ghost-btn" data-action="miss" data-id="${quest.id}" ${quest.status !== "open" ? "disabled" : ""}>Miss</button>
      </div>
    `;
  }

  return `
    <div class="quest-actions">
      <button class="primary-btn" data-action="complete" data-id="${quest.id}" ${quest.status === "completed" ? "disabled" : ""}>Complete</button>
    </div>
  `;
}

function renderQuestList(root, quests) {
  root.innerHTML = quests
    .map(
      (quest) => `
    <article class="quest-card ${quest.status}">
      <div class="quest-copy">
        <div class="quest-head">
          <h3>${escapeHtml(quest.title)}</h3>
          <span class="status-badge ${quest.status}">${quest.status}</span>
        </div>
        <p>${escapeHtml(quest.description)}</p>
        <div class="quest-meta">
          <span>${escapeHtml(quest.statLabel)}</span>
          <span>+${quest.xp} XP</span>
          ${quest.kind === "daily" ? `<span>${quest.penaltyXp} XP if missed</span>` : ""}
        </div>
      </div>
      ${questActions(quest)}
    </article>
  `,
    )
    .join("");
}

function escapeHtml(s) {
  const d = document.createElement("div");
  d.textContent = s;
  return d.innerHTML;
}

function renderStats(stats) {
  const maxValue = Math.max(...stats.map((item) => item.xp), 1);
  statsGrid.innerHTML = stats
    .map(
      (stat) => `
    <article class="stat-card">
      <div class="stat-head">
        <h3>${escapeHtml(stat.label)}</h3>
        <strong>${stat.xp}</strong>
      </div>
      <div class="mini-bar">
        <div class="mini-fill" style="width:${(stat.xp / maxValue) * 100}%"></div>
      </div>
    </article>
  `,
    )
    .join("");
}

function renderPenalties(penalties) {
  const active = penalties.filter((penalty) => !penalty.resolved);
  penaltyCount.textContent = `${active.length} active`;

  if (!penalties.length) {
    penaltiesList.innerHTML = `<p class="empty-state">No penalties yet. Keep the pressure productive.</p>`;
    return;
  }

  penaltiesList.innerHTML = penalties
    .map(
      (penalty) => `
    <article class="penalty-card ${penalty.resolved ? "resolved" : "open"}">
      <div>
        <h3>${escapeHtml(penalty.title)}</h3>
        <p>Created ${escapeHtml(penalty.createdOn)}</p>
      </div>
      <button class="secondary-btn" data-action="resolve-penalty" data-id="${penalty.id}" ${penalty.resolved ? "disabled" : ""}>
        ${penalty.resolved ? "Resolved" : "Mark Done"}
      </button>
    </article>
  `,
    )
    .join("");
}

function renderProgress(progress) {
  progressGrid.innerHTML = progress
    .map(
      (day) => `
    <div class="progress-day ${day.perfect ? "perfect" : day.completed ? "partial" : day.missed ? "missed" : "empty"}" title="${day.date}: ${day.completed} complete, ${day.missed} missed"></div>
  `,
    )
    .join("");
}

function renderLog(entries) {
  logList.innerHTML = entries.map((entry) => `<p>${escapeHtml(entry)}</p>`).join("");
}

function renderUnlock(unlock, level) {
  if (!unlock) {
    nextUnlock.innerHTML = `
      <p class="label">Unlock track</p>
      <strong>All listed rewards reached</strong>
      <p>Version 2 can expand the privilege ladder further.</p>
    `;
    return;
  }

  nextUnlock.innerHTML = `
    <p class="label">Next unlock</p>
    <strong>Level ${unlock.level}: ${escapeHtml(unlock.title)}</strong>
    <p>${escapeHtml(unlock.description)}</p>
    <span class="unlock-distance">${Math.max(unlock.level - level, 0)} levels away</span>
  `;
}

function optionMarkup(value, label, selectedValue) {
  return `<option value="${value}" ${value === selectedValue ? "selected" : ""}>${escapeHtml(label)}</option>`;
}

function resetQuestForm() {
  editingQuestId = null;
  managerMode.textContent = "Create mode";
  questForm.reset();
  questXpInput.value = 10;
  questPenaltyXpInput.value = -15;
  if (currentState) {
    populateQuestFormOptions(currentState.questManager);
    togglePenaltyInput();
  }
}

function populateQuestFormOptions(manager) {
  const selectedKind = questKindInput.value || "daily";
  const selectedStat = questStatInput.value || "discipline";
  questKindInput.innerHTML = manager.kinds.map((kind) => optionMarkup(kind.key, kind.label, selectedKind)).join("");
  questStatInput.innerHTML = manager.stats.map((stat) => optionMarkup(stat.key, stat.label, selectedStat)).join("");
}

function togglePenaltyInput() {
  const isDaily = questKindInput.value === "daily";
  questPenaltyXpInput.disabled = !isDaily;
  if (!isDaily) {
    questPenaltyXpInput.value = 0;
  } else if (!questPenaltyXpInput.value) {
    questPenaltyXpInput.value = -15;
  }
}

function renderManager(manager) {
  populateQuestFormOptions(manager);
  managerQuests.innerHTML = manager.quests
    .map(
      (quest) => `
    <article class="manager-card">
      <div>
        <h3>${escapeHtml(quest.title)}</h3>
        <p>${escapeHtml(quest.kind)} - ${escapeHtml(quest.statLabel)} - ${quest.xp} XP</p>
      </div>
      <div class="quest-actions">
        <button class="secondary-btn" data-action="edit-quest" data-id="${quest.id}">Edit</button>
        <button class="ghost-btn" data-action="delete-quest" data-id="${quest.id}">Delete</button>
      </div>
    </article>
  `,
    )
    .join("");
}

function startEditingQuest(questId) {
  const quest = currentState.questManager.quests.find((item) => item.id === questId);
  if (!quest) return;
  editingQuestId = questId;
  managerMode.textContent = `Editing ${quest.title}`;
  questTitleInput.value = quest.title;
  questDescriptionInput.value = quest.description;
  questKindInput.value = quest.kind;
  questStatInput.value = quest.stat;
  questXpInput.value = quest.xp;
  questPenaltyXpInput.value = quest.penaltyXp;
  togglePenaltyInput();
  questTitleInput.focus();
}

function normalizeQuestPayload() {
  const title = questTitleInput.value.trim();
  const description = questDescriptionInput.value.trim();
  const kind = questKindInput.value;
  const stat = questStatInput.value;
  const xp = Number(questXpInput.value);
  const penalty_xp = Number(questPenaltyXpInput.value || 0);
  if (!title) throw new Error("Title is required.");
  if (!Number.isFinite(xp) || xp <= 0) throw new Error("XP must be greater than 0.");
  if (kind !== "daily" && penalty_xp !== 0) throw new Error("Only daily quests can use penalty XP.");
  return { title, description, kind, stat, xp, penalty_xp: kind === "daily" ? penalty_xp : 0 };
}

async function runCompleteQuest(questId) {
  const user = await requireUser();
  if (!user) return;
  const dayIso = today();
  const { data: quest, error } = await supabase.from("quests").select("*").eq("id", questId).single();
  if (error || !quest) throw new Error("Quest not found.");
  if (quest.user_id !== user.id) throw new Error("Forbidden.");

  const status = statusFromRow(quest, dayIso);
  if (status === "completed") throw new Error("Quest already completed.");

  let completions = [...(quest.completions ?? [])];
  const misses = [...(quest.misses ?? [])].filter((m) => m !== dayIso);

  if (quest.kind === "daily") {
    completions = [...completions, dayIso];
  } else if (quest.kind === "weekly") {
    completions = [...completions, `${weekKey(dayIso)}:${dayIso}`];
  } else {
    completions = [...completions, dayIso];
  }

  const { data: profile, error: pErr } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (pErr || !profile) throw pErr ?? new Error("Profile not found.");

  const stat_xp = { ...(profile.stat_xp || {}) };
  stat_xp[quest.stat] = (stat_xp[quest.stat] || 0) + quest.xp;

  const { error: uq } = await supabase
    .from("quests")
    .update({ completions, misses })
    .eq("id", questId);
  if (uq) throw uq;

  const { error: up } = await supabase
    .from("profiles")
    .update({
      total_xp: (profile.total_xp || 0) + quest.xp,
      stat_xp,
    })
    .eq("id", user.id);
  if (up) throw up;

  await appendLog(user.id, `Completed '${quest.title}' for +${quest.xp} XP in ${STAT_LABELS[quest.stat]}.`);
}

async function runMissQuest(questId) {
  const user = await requireUser();
  if (!user) return;
  const dayIso = today();
  const { data: quest, error } = await supabase.from("quests").select("*").eq("id", questId).single();
  if (error || !quest) throw new Error("Quest not found.");
  if (quest.kind !== "daily") throw new Error("Only daily quests can be marked missed.");
  if (quest.user_id !== user.id) throw new Error("Forbidden.");

  const status = statusFromRow(quest, dayIso);
  if (status === "completed") throw new Error("Completed quest cannot be marked missed.");
  if (status === "missed") throw new Error("Quest already marked missed.");

  const misses = [...(quest.misses ?? []), dayIso];

  const { count } = await supabase.from("penalties").select("*", { count: "exact", head: true }).eq("user_id", user.id);

  const penaltyTitle = PENALTY_ROTATION[(count ?? 0) % PENALTY_ROTATION.length];

  const { error: uq } = await supabase.from("quests").update({ misses }).eq("id", questId);
  if (uq) throw uq;

  const { error: ip } = await supabase.from("penalties").insert({
    user_id: user.id,
    title: penaltyTitle,
    created_on: dayIso,
    resolved: false,
  });
  if (ip) throw ip;

  const { data: profile, error: pErr } = await supabase.from("profiles").select("*").eq("id", user.id).single();
  if (pErr || !profile) throw pErr ?? new Error("Profile not found.");

  const newTotal = Math.max(0, (profile.total_xp || 0) + quest.penalty_xp);
  const { error: up } = await supabase.from("profiles").update({ total_xp: newTotal }).eq("id", user.id);
  if (up) throw up;

  await appendLog(
    user.id,
    `Missed '${quest.title}'. ${quest.penalty_xp} XP and penalty added: ${penaltyTitle}`,
  );
}

async function runResolvePenalty(penaltyId) {
  const user = await requireUser();
  if (!user) return;
  const { data: pen, error } = await supabase.from("penalties").select("*").eq("id", penaltyId).single();
  if (error || !pen) throw new Error("Penalty not found.");
  if (pen.user_id !== user.id) throw new Error("Forbidden.");
  if (pen.resolved) throw new Error("Penalty already resolved.");

  const { error: up } = await supabase
    .from("penalties")
    .update({ resolved: true, resolved_on: today() })
    .eq("id", penaltyId);
  if (up) throw up;

  await appendLog(user.id, `Resolved penalty: ${pen.title}`);
}

function attachActions() {
  document.querySelectorAll("[data-action='complete']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await runCompleteQuest(button.dataset.id);
        render(await loadState());
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });

  document.querySelectorAll("[data-action='miss']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await runMissQuest(button.dataset.id);
        render(await loadState());
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });

  document.querySelectorAll("[data-action='resolve-penalty']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        await runResolvePenalty(button.dataset.id);
        render(await loadState());
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });

  document.querySelectorAll("[data-action='edit-quest']").forEach((button) => {
    button.addEventListener("click", () => startEditingQuest(button.dataset.id));
  });

  document.querySelectorAll("[data-action='delete-quest']").forEach((button) => {
    button.addEventListener("click", async () => {
      const quest = currentState.questManager.quests.find((item) => item.id === button.dataset.id);
      const confirmed = window.confirm(`Delete "${quest?.title || "this quest"}"?`);
      if (!confirmed) return;
      try {
        const user = await requireUser();
        if (!user) return;
        const { error } = await supabase.from("quests").delete().eq("id", button.dataset.id);
        if (error) throw error;
        await appendLog(user.id, `Deleted quest '${quest?.title || "quest"}'.`);
        resetQuestForm();
        render(await loadState());
      } catch (err) {
        alert(err.message || String(err));
      }
    });
  });
}

function render(state) {
  currentState = state;
  playerName.textContent = state.player.name;
  rankLetter.textContent = state.player.rank.letter;
  levelNumber.textContent = state.player.level;
  streakValue.textContent = state.player.streak;
  xpBar.style.width = `${(state.player.xpIntoLevel / state.player.xpForNextLevel) * 100}%`;
  xpLabel.textContent = `${state.player.xpIntoLevel} / ${state.player.xpForNextLevel} XP`;
  rankLabel.textContent = `${state.player.rank.label} - ${state.player.rank.completion_rate}% completion`;
  dailySummary.textContent = `${state.today.completedDaily} / ${state.today.totalDaily} cleared`;

  renderUnlock(state.nextUnlock, state.player.level);
  renderQuestList(dailyQuests, state.today.quests.filter((quest) => quest.kind === "daily"));
  renderQuestList(weeklyQuests, state.today.quests.filter((quest) => quest.kind === "weekly"));
  renderQuestList(sideQuests, state.today.quests.filter((quest) => quest.kind === "side"));
  renderStats(state.player.stats);
  renderPenalties(state.penalties);
  renderProgress(state.progress);
  renderLog(state.log);
  renderManager(state.questManager);
  attachActions();
}

async function boot() {
  const user = await requireUser();
  if (!user) return;
  try {
    render(await loadState());
  } catch (err) {
    console.error(err);
    alert(err.message || String(err));
  }
}

refreshBtn.addEventListener("click", async () => {
  try {
    render(await loadState());
  } catch (err) {
    alert(err.message || String(err));
  }
});

resetBtn.addEventListener("click", async () => {
  if (!window.confirm("Reset your quests, XP, penalties, and log to the default demo state?")) {
    return;
  }
  const user = await requireUser();
  if (!user) return;
  try {
    await supabase.from("quests").delete().eq("user_id", user.id);
    await supabase.from("penalties").delete().eq("user_id", user.id);
    await supabase.from("activity_logs").delete().eq("user_id", user.id);

    const emptyStats = Object.fromEntries(Object.keys(STAT_LABELS).map((k) => [k, 0]));
    const { error: pErr } = await supabase
      .from("profiles")
      .update({
        total_xp: 0,
        stat_xp: emptyStats,
      })
      .eq("id", user.id);
    if (pErr) throw pErr;

    await ensureSeedQuests(user.id);
    resetQuestForm();
    render(await loadState());
  } catch (err) {
    alert(err.message || String(err));
  }
});

questKindInput.addEventListener("change", togglePenaltyInput);
questCancelBtn.addEventListener("click", resetQuestForm);
questForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  let payload;
  try {
    payload = normalizeQuestPayload();
  } catch (err) {
    alert(err.message);
    return;
  }

  const user = await requireUser();
  if (!user) return;

  try {
    if (editingQuestId) {
      const { error } = await supabase
        .from("quests")
        .update({
          title: payload.title,
          description: payload.description,
          kind: payload.kind,
          stat: payload.stat,
          xp: payload.xp,
          penalty_xp: payload.penalty_xp,
        })
        .eq("id", editingQuestId);
      if (error) throw error;
      await appendLog(user.id, `Updated quest '${payload.title}'.`);
    } else {
      const { error } = await supabase.from("quests").insert({
        user_id: user.id,
        title: payload.title,
        description: payload.description,
        kind: payload.kind,
        stat: payload.stat,
        xp: payload.xp,
        penalty_xp: payload.penalty_xp,
        completions: [],
        misses: [],
      });
      if (error) throw error;
      await appendLog(user.id, `Created quest '${payload.title}'.`);
    }
    resetQuestForm();
    render(await loadState());
  } catch (err) {
    alert(err.message || String(err));
  }
});

if (logoutBtn) {
  logoutBtn.addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.href = "/login";
  });
}

boot();
