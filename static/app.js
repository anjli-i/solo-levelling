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

let currentState = null;
let editingQuestId = null;

async function api(url, options = {}) {
  const response = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  if (!response.ok) {
    let message = "Request failed.";
    try {
      const payload = await response.json();
      message = payload.detail || message;
    } catch {
      message = response.statusText || message;
    }
    throw new Error(message);
  }

  return response.json();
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
  root.innerHTML = quests.map((quest) => `
    <article class="quest-card ${quest.status}">
      <div class="quest-copy">
        <div class="quest-head">
          <h3>${quest.title}</h3>
          <span class="status-badge ${quest.status}">${quest.status}</span>
        </div>
        <p>${quest.description}</p>
        <div class="quest-meta">
          <span>${quest.statLabel}</span>
          <span>+${quest.xp} XP</span>
          ${quest.kind === "daily" ? `<span>${quest.penaltyXp} XP if missed</span>` : ""}
        </div>
      </div>
      ${questActions(quest)}
    </article>
  `).join("");
}

function renderStats(stats) {
  const maxValue = Math.max(...stats.map((item) => item.xp), 1);
  statsGrid.innerHTML = stats.map((stat) => `
    <article class="stat-card">
      <div class="stat-head">
        <h3>${stat.label}</h3>
        <strong>${stat.xp}</strong>
      </div>
      <div class="mini-bar">
        <div class="mini-fill" style="width:${(stat.xp / maxValue) * 100}%"></div>
      </div>
    </article>
  `).join("");
}

function renderPenalties(penalties) {
  const active = penalties.filter((penalty) => !penalty.resolved);
  penaltyCount.textContent = `${active.length} active`;

  if (!penalties.length) {
    penaltiesList.innerHTML = `<p class="empty-state">No penalties yet. Keep the pressure productive.</p>`;
    return;
  }

  penaltiesList.innerHTML = penalties.map((penalty) => `
    <article class="penalty-card ${penalty.resolved ? "resolved" : "open"}">
      <div>
        <h3>${penalty.title}</h3>
        <p>Created ${penalty.createdOn}</p>
      </div>
      <button class="secondary-btn" data-action="resolve-penalty" data-id="${penalty.id}" ${penalty.resolved ? "disabled" : ""}>
        ${penalty.resolved ? "Resolved" : "Mark Done"}
      </button>
    </article>
  `).join("");
}

function renderProgress(progress) {
  progressGrid.innerHTML = progress.map((day) => `
    <div class="progress-day ${day.perfect ? "perfect" : day.completed ? "partial" : day.missed ? "missed" : "empty"}" title="${day.date}: ${day.completed} complete, ${day.missed} missed"></div>
  `).join("");
}

function renderLog(entries) {
  logList.innerHTML = entries.map((entry) => `<p>${entry}</p>`).join("");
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
    <strong>Level ${unlock.level}: ${unlock.title}</strong>
    <p>${unlock.description}</p>
    <span class="unlock-distance">${Math.max(unlock.level - level, 0)} levels away</span>
  `;
}

function optionMarkup(value, label, selectedValue) {
  return `<option value="${value}" ${value === selectedValue ? "selected" : ""}>${label}</option>`;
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
  managerQuests.innerHTML = manager.quests.map((quest) => `
    <article class="manager-card">
      <div>
        <h3>${quest.title}</h3>
        <p>${quest.kind} - ${quest.statLabel} - ${quest.xp} XP</p>
      </div>
      <div class="quest-actions">
        <button class="secondary-btn" data-action="edit-quest" data-id="${quest.id}">Edit</button>
        <button class="ghost-btn" data-action="delete-quest" data-id="${quest.id}">Delete</button>
      </div>
    </article>
  `).join("");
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

function attachActions() {
  document.querySelectorAll("[data-action='complete']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        render(await api(`/api/quests/${button.dataset.id}`, {
          method: "POST",
          body: JSON.stringify({ action: "complete" }),
        }));
      } catch (error) {
        alert(error.message);
      }
    });
  });

  document.querySelectorAll("[data-action='miss']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        render(await api(`/api/quests/${button.dataset.id}`, {
          method: "POST",
          body: JSON.stringify({ action: "miss" }),
        }));
      } catch (error) {
        alert(error.message);
      }
    });
  });

  document.querySelectorAll("[data-action='resolve-penalty']").forEach((button) => {
    button.addEventListener("click", async () => {
      try {
        render(await api(`/api/penalties/${button.dataset.id}/resolve`, {
          method: "POST",
        }));
      } catch (error) {
        alert(error.message);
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
        render(await api(`/api/quests/${button.dataset.id}`, {
          method: "DELETE",
        }));
        resetQuestForm();
      } catch (error) {
        alert(error.message);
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

async function loadState() {
  try {
    render(await api("/api/state"));
  } catch (error) {
    alert(error.message);
  }
}

refreshBtn.addEventListener("click", loadState);
resetBtn.addEventListener("click", async () => {
  if (!window.confirm("Reset the app back to the initial demo state?")) {
    return;
  }
  try {
    render(await api("/api/reset", { method: "POST" }));
  } catch (error) {
    alert(error.message);
  }
});

questKindInput.addEventListener("change", togglePenaltyInput);
questCancelBtn.addEventListener("click", resetQuestForm);
questForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const payload = {
    title: questTitleInput.value,
    description: questDescriptionInput.value,
    kind: questKindInput.value,
    stat: questStatInput.value,
    xp: Number(questXpInput.value),
    penalty_xp: Number(questPenaltyXpInput.value || 0),
  };

  try {
    const url = editingQuestId ? `/api/quests/${editingQuestId}/details` : "/api/quests";
    const method = editingQuestId ? "PUT" : "POST";
    render(await api(url, {
      method,
      body: JSON.stringify(payload),
    }));
    resetQuestForm();
  } catch (error) {
    alert(error.message);
  }
});

loadState();
