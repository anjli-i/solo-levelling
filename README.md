# Solo Levelling

Solo Levelling is a mobile-friendly life RPG built with Python and FastAPI. It turns real habits into quests, XP, levels, stats, streaks, ranks, and penalties.

## Version 1

- Single-user dashboard for Anjli
- Daily, weekly, and side quests
- XP rewards and level progression
- Five stats: Discipline, Intelligence, Vitality, Social, Creativity
- Penalties for missed daily quests
- 30-day consistency grid and rank system
- Local JSON persistence

## Tech Stack

- Python
- FastAPI
- Plain HTML, CSS, and JavaScript

## Run Locally

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn app.main:app --reload
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000)
