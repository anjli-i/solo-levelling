from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI, HTTPException
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

StatName = Literal["discipline", "intelligence", "vitality", "social", "creativity"]
QuestKind = Literal["daily", "weekly", "side"]

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
STATE_FILE = DATA_DIR / "life_rpg_state.json"
STATIC_DIR = BASE_DIR / "static"

STAT_LABELS: dict[StatName, str] = {
    "discipline": "Discipline",
    "intelligence": "Intelligence",
    "vitality": "Vitality",
    "social": "Social",
    "creativity": "Creativity",
}

PENALTY_ROTATION = [
    "No reels or social posting tomorrow.",
    "No music during the next study block.",
    "30 minutes of cleaning before leisure time.",
]

LEVEL_UNLOCKS = [
    {"level": 2, "title": "Mini Outing", "description": "A short guilt-free outing or cafe break."},
    {"level": 3, "title": "Small Purchase", "description": "A small reward or useful item."},
    {"level": 5, "title": "Creative Experiment", "description": "A content experiment or passion-project session."},
    {"level": 7, "title": "Big Reward", "description": "A larger planned reward after sustained consistency."},
]


@dataclass
class Quest:
    id: str
    title: str
    description: str
    kind: QuestKind
    stat: StatName
    xp: int
    penalty_xp: int = 0
    completions: list[str] = field(default_factory=list)
    misses: list[str] = field(default_factory=list)


@dataclass
class Penalty:
    id: str
    title: str
    created_on: str
    resolved: bool = False
    resolved_on: str | None = None


@dataclass
class PlayerProfile:
    name: str = "Anjli"
    total_xp: int = 0
    stat_xp: dict[StatName, int] = field(
        default_factory=lambda: {
            "discipline": 0,
            "intelligence": 0,
            "vitality": 0,
            "social": 0,
            "creativity": 0,
        }
    )


@dataclass
class LifeRPGState:
    player: PlayerProfile
    quests: list[Quest]
    penalties: list[Penalty] = field(default_factory=list)
    log: list[str] = field(default_factory=list)


class QuestAction(BaseModel):
    action: Literal["complete", "miss"]


class QuestPayload(BaseModel):
    title: str
    description: str
    kind: QuestKind
    stat: StatName
    xp: int
    penalty_xp: int = 0


def today() -> date:
    return date.today()


def today_iso() -> str:
    return today().isoformat()


def week_key(day: date) -> str:
    iso_year, iso_week, _ = day.isocalendar()
    return f"{iso_year}-W{iso_week:02d}"


def create_default_state() -> LifeRPGState:
    return LifeRPGState(
        player=PlayerProfile(),
        quests=[
            Quest(
                id="daily-study",
                title="Focused Study Session",
                description="Finish one focused study session without distractions.",
                kind="daily",
                stat="intelligence",
                xp=10,
                penalty_xp=-15,
            ),
            Quest(
                id="daily-movement",
                title="Movement Block",
                description="Do 20 to 30 minutes of movement, walking, or exercise.",
                kind="daily",
                stat="vitality",
                xp=10,
                penalty_xp=-15,
            ),
            Quest(
                id="daily-no-scroll",
                title="Protect Bedtime",
                description="No doom scrolling before bed.",
                kind="daily",
                stat="discipline",
                xp=10,
                penalty_xp=-15,
            ),
            Quest(
                id="weekly-leetcode",
                title="LeetCode Set",
                description="Finish 3 LeetCode problems this week.",
                kind="weekly",
                stat="intelligence",
                xp=40,
            ),
            Quest(
                id="weekly-content",
                title="Post One Video",
                description="Ship one reel, short, or video this week.",
                kind="weekly",
                stat="creativity",
                xp=35,
            ),
            Quest(
                id="weekly-clean",
                title="Deep Clean Reset",
                description="Do one meaningful room reset or deep clean session.",
                kind="weekly",
                stat="discipline",
                xp=30,
            ),
            Quest(
                id="side-read",
                title="Read 10 Pages",
                description="Read 10 pages of a useful or inspiring book.",
                kind="side",
                stat="intelligence",
                xp=5,
            ),
            Quest(
                id="side-journal",
                title="Journal One Page",
                description="Write one page of reflection or planning.",
                kind="side",
                stat="creativity",
                xp=5,
            ),
            Quest(
                id="side-german",
                title="Learn 5 German Words",
                description="Add 5 new German words to memory today.",
                kind="side",
                stat="social",
                xp=5,
            ),
        ],
        log=[
            "System initialized.",
            "Visible progress is now live.",
        ],
    )


def load_state() -> LifeRPGState:
    if not STATE_FILE.exists():
        state = create_default_state()
        save_state(state)
        return state
    try:
        payload = json.loads(STATE_FILE.read_text(encoding="utf-8"))
        return LifeRPGState(
            player=PlayerProfile(**payload["player"]),
            quests=[Quest(**quest) for quest in payload.get("quests", [])],
            penalties=[Penalty(**penalty) for penalty in payload.get("penalties", [])],
            log=list(payload.get("log", [])),
        )
    except (json.JSONDecodeError, KeyError, TypeError):
        state = create_default_state()
        save_state(state)
        return state


def save_state(state: LifeRPGState) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    STATE_FILE.write_text(json.dumps(asdict(state), indent=2), encoding="utf-8")


def level_requirement(level: int) -> int:
    return 100 + (max(level, 1) - 1) * 20


def level_state(total_xp: int) -> dict[str, int]:
    remaining = max(total_xp, 0)
    level = 1
    requirement = level_requirement(level)
    spent = 0
    while remaining >= requirement:
        remaining -= requirement
        spent += requirement
        level += 1
        requirement = level_requirement(level)
    return {
        "level": level,
        "xp_into_level": remaining,
        "required_xp": requirement,
        "spent": spent,
    }


def append_log(state: LifeRPGState, message: str) -> None:
    timestamp = datetime.now().strftime("%d %b, %I:%M %p")
    state.log.append(f"{timestamp} - {message}")
    state.log = state.log[-24:]


def find_quest(state: LifeRPGState, quest_id: str) -> Quest:
    for quest in state.quests:
        if quest.id == quest_id:
            return quest
    raise HTTPException(status_code=404, detail="Quest not found.")


def normalize_quest_payload(payload: QuestPayload) -> QuestPayload:
    title = payload.title.strip()
    description = payload.description.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Title is required.")
    if payload.xp <= 0:
        raise HTTPException(status_code=400, detail="XP must be greater than 0.")
    if payload.kind != "daily" and payload.penalty_xp != 0:
        raise HTTPException(status_code=400, detail="Only daily quests can use penalty XP.")
    payload.title = title
    payload.description = description
    return payload


def quest_status(quest: Quest, day: date) -> str:
    marker = day.isoformat()
    if quest.kind == "daily":
        if marker in quest.completions:
            return "completed"
        if marker in quest.misses:
            return "missed"
        return "open"
    if quest.kind == "weekly":
        return "completed" if any(entry.startswith(week_key(day)) for entry in quest.completions) else "open"
    return "completed" if marker in quest.completions else "open"


def apply_penalty(state: LifeRPGState, quest: Quest, day: date) -> None:
    penalty = Penalty(
        id=f"penalty-{len(state.penalties) + 1}",
        title=PENALTY_ROTATION[len(state.penalties) % len(PENALTY_ROTATION)],
        created_on=day.isoformat(),
    )
    state.penalties.append(penalty)
    state.player.total_xp = max(0, state.player.total_xp + quest.penalty_xp)
    append_log(state, f"Missed '{quest.title}'. {quest.penalty_xp} XP and penalty added: {penalty.title}")


def complete_quest(state: LifeRPGState, quest: Quest, day: date) -> None:
    status = quest_status(quest, day)
    if status == "completed":
        raise HTTPException(status_code=400, detail="Quest already completed.")

    marker = day.isoformat()
    if quest.kind == "daily":
        quest.completions.append(marker)
        if marker in quest.misses:
            quest.misses.remove(marker)
    elif quest.kind == "weekly":
        quest.completions.append(f"{week_key(day)}:{marker}")
    else:
        quest.completions.append(marker)

    state.player.total_xp += quest.xp
    state.player.stat_xp[quest.stat] += quest.xp
    append_log(state, f"Completed '{quest.title}' for +{quest.xp} XP in {STAT_LABELS[quest.stat]}.")


def miss_quest(state: LifeRPGState, quest: Quest, day: date) -> None:
    if quest.kind != "daily":
        raise HTTPException(status_code=400, detail="Only daily quests can be marked missed.")
    status = quest_status(quest, day)
    if status == "completed":
        raise HTTPException(status_code=400, detail="Completed quest cannot be marked missed.")
    if status == "missed":
        raise HTTPException(status_code=400, detail="Quest already marked missed.")
    quest.misses.append(day.isoformat())
    apply_penalty(state, quest, day)


def create_quest(state: LifeRPGState, payload: QuestPayload) -> Quest:
    payload = normalize_quest_payload(payload)
    quest = Quest(
        id=f"quest-{uuid4().hex[:10]}",
        title=payload.title,
        description=payload.description,
        kind=payload.kind,
        stat=payload.stat,
        xp=payload.xp,
        penalty_xp=payload.penalty_xp if payload.kind == "daily" else 0,
    )
    state.quests.append(quest)
    append_log(state, f"Created quest '{quest.title}'.")
    return quest


def update_quest_details(state: LifeRPGState, quest_id: str, payload: QuestPayload) -> Quest:
    payload = normalize_quest_payload(payload)
    quest = find_quest(state, quest_id)
    quest.title = payload.title
    quest.description = payload.description
    quest.kind = payload.kind
    quest.stat = payload.stat
    quest.xp = payload.xp
    quest.penalty_xp = payload.penalty_xp if payload.kind == "daily" else 0
    append_log(state, f"Updated quest '{quest.title}'.")
    return quest


def delete_quest(state: LifeRPGState, quest_id: str) -> None:
    quest = find_quest(state, quest_id)
    state.quests = [item for item in state.quests if item.id != quest_id]
    append_log(state, f"Deleted quest '{quest.title}'.")


def resolve_penalty(state: LifeRPGState, penalty_id: str) -> None:
    penalty = next((item for item in state.penalties if item.id == penalty_id), None)
    if not penalty:
        raise HTTPException(status_code=404, detail="Penalty not found.")
    if penalty.resolved:
        raise HTTPException(status_code=400, detail="Penalty already resolved.")
    penalty.resolved = True
    penalty.resolved_on = today_iso()
    append_log(state, f"Resolved penalty: {penalty.title}")


def recent_summary(state: LifeRPGState, days: int = 30) -> list[dict[str, Any]]:
    dailies = [quest for quest in state.quests if quest.kind == "daily"]
    summary: list[dict[str, Any]] = []
    for offset in range(days - 1, -1, -1):
        day = today() - timedelta(days=offset)
        marker = day.isoformat()
        completed = sum(marker in quest.completions for quest in dailies)
        missed = sum(marker in quest.misses for quest in dailies)
        summary.append(
            {
                "date": marker,
                "completed": completed,
                "missed": missed,
                "perfect": bool(dailies) and completed == len(dailies),
            }
        )
    return summary


def streak_days(summary: list[dict[str, Any]]) -> int:
    streak = 0
    for item in reversed(summary):
        if item["perfect"]:
            streak += 1
        else:
            break
    return streak


def rank_state(state: LifeRPGState, summary: list[dict[str, Any]]) -> dict[str, Any]:
    total_slots = max(1, len([quest for quest in state.quests if quest.kind == "daily"]) * len(summary))
    completion_rate = sum(item["completed"] for item in summary) / total_slots
    weekly_clears = sum(1 for quest in state.quests if quest.kind == "weekly" for entry in quest.completions if ":" in entry)

    if completion_rate >= 0.9:
        return {"letter": "S", "label": "System runs automatically", "completion_rate": round(completion_rate * 100)}
    if completion_rate >= 0.8:
        return {"letter": "A", "label": "Discipline without reminders", "completion_rate": round(completion_rate * 100)}
    if completion_rate >= 0.7 and weekly_clears >= 2:
        return {"letter": "B", "label": "80% consistency", "completion_rate": round(completion_rate * 100)}
    if completion_rate >= 0.6 and weekly_clears >= 1:
        return {"letter": "C", "label": "70% plus weekly growth", "completion_rate": round(completion_rate * 100)}
    if completion_rate >= 0.45:
        return {"letter": "D", "label": "Building consistency", "completion_rate": round(completion_rate * 100)}
    return {"letter": "E", "label": "Inconsistent", "completion_rate": round(completion_rate * 100)}


def api_state(state: LifeRPGState) -> dict[str, Any]:
    day = today()
    summary = recent_summary(state)
    lvl = level_state(state.player.total_xp)
    quests = [
        {
            "id": quest.id,
            "title": quest.title,
            "description": quest.description,
            "kind": quest.kind,
            "stat": quest.stat,
            "statLabel": STAT_LABELS[quest.stat],
            "xp": quest.xp,
            "penaltyXp": quest.penalty_xp,
            "status": quest_status(quest, day),
        }
        for quest in state.quests
    ]
    daily_total = len([quest for quest in state.quests if quest.kind == "daily"])
    daily_completed = len([quest for quest in state.quests if quest.kind == "daily" and quest_status(quest, day) == "completed"])
    daily_missed = len([quest for quest in state.quests if quest.kind == "daily" and quest_status(quest, day) == "missed"])
    next_unlock = next((unlock for unlock in LEVEL_UNLOCKS if unlock["level"] > lvl["level"]), None)
    stats = [{"key": key, "label": label, "xp": state.player.stat_xp[key]} for key, label in STAT_LABELS.items()]
    stats.sort(key=lambda item: item["xp"], reverse=True)

    return {
        "player": {
            "name": state.player.name,
            "totalXp": state.player.total_xp,
            "level": lvl["level"],
            "xpIntoLevel": lvl["xp_into_level"],
            "xpForNextLevel": lvl["required_xp"],
            "streak": streak_days(summary),
            "rank": rank_state(state, summary),
            "stats": stats,
        },
        "today": {
            "date": day.isoformat(),
            "completedDaily": daily_completed,
            "missedDaily": daily_missed,
            "totalDaily": daily_total,
            "quests": quests,
        },
        "questManager": {
            "quests": quests,
            "stats": [{"key": key, "label": label} for key, label in STAT_LABELS.items()],
            "kinds": [
                {"key": "daily", "label": "Daily"},
                {"key": "weekly", "label": "Weekly"},
                {"key": "side", "label": "Side"},
            ],
        },
        "penalties": [
            {
                "id": penalty.id,
                "title": penalty.title,
                "createdOn": penalty.created_on,
                "resolved": penalty.resolved,
            }
            for penalty in state.penalties
        ],
        "progress": summary,
        "nextUnlock": next_unlock,
        "log": list(reversed(state.log)),
    }


app = FastAPI(title="Solo Levelling")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
game_state = load_state()


@app.get("/")
async def index() -> HTMLResponse:
    return HTMLResponse((STATIC_DIR / "index.html").read_text(encoding="utf-8"))


@app.get("/api/state")
async def get_state() -> dict[str, Any]:
    return api_state(game_state)


@app.post("/api/quests/{quest_id}")
async def update_quest(quest_id: str, payload: QuestAction) -> dict[str, Any]:
    quest = find_quest(game_state, quest_id)
    if payload.action == "complete":
        complete_quest(game_state, quest, today())
    else:
        miss_quest(game_state, quest, today())
    save_state(game_state)
    return api_state(game_state)


@app.post("/api/quests")
async def create_quest_action(payload: QuestPayload) -> dict[str, Any]:
    create_quest(game_state, payload)
    save_state(game_state)
    return api_state(game_state)


@app.put("/api/quests/{quest_id}/details")
async def update_quest_details_action(quest_id: str, payload: QuestPayload) -> dict[str, Any]:
    update_quest_details(game_state, quest_id, payload)
    save_state(game_state)
    return api_state(game_state)


@app.delete("/api/quests/{quest_id}")
async def delete_quest_action(quest_id: str) -> dict[str, Any]:
    delete_quest(game_state, quest_id)
    save_state(game_state)
    return api_state(game_state)


@app.post("/api/penalties/{penalty_id}/resolve")
async def mark_penalty_done(penalty_id: str) -> dict[str, Any]:
    resolve_penalty(game_state, penalty_id)
    save_state(game_state)
    return api_state(game_state)


@app.post("/api/reset")
async def reset_demo() -> dict[str, Any]:
    global game_state
    game_state = create_default_state()
    save_state(game_state)
    return api_state(game_state)
