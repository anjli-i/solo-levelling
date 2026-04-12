from __future__ import annotations

import json
import os
from pathlib import Path

try:
    from dotenv import load_dotenv

    load_dotenv(Path(__file__).resolve().parent.parent / ".env")
except ImportError:
    pass

from fastapi import FastAPI
from fastapi.responses import HTMLResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

BASE_DIR = Path(__file__).resolve().parent.parent
STATIC_DIR = BASE_DIR / "static"


def supabase_config_js() -> str:
    url = os.getenv("SUPABASE_URL", "").strip()
    anon_key = os.getenv("SUPABASE_ANON_KEY", "").strip()
    return (
        "window.__SUPABASE_CONFIG__ = "
        + json.dumps({"url": url, "anonKey": anon_key})
        + ";"
    )


app = FastAPI(title="Solo Levelling")
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


@app.get("/config.js", response_class=PlainTextResponse)
async def supabase_config() -> PlainTextResponse:
    return PlainTextResponse(
        content=supabase_config_js(),
        media_type="application/javascript",
        headers={"Cache-Control": "no-store"},
    )


def _html(path: Path) -> HTMLResponse:
    return HTMLResponse(path.read_text(encoding="utf-8"))


@app.get("/")
async def index() -> HTMLResponse:
    return _html(STATIC_DIR / "index.html")


@app.get("/login")
async def login_page() -> HTMLResponse:
    return _html(STATIC_DIR / "login.html")


@app.get("/signup")
async def signup_page() -> HTMLResponse:
    return _html(STATIC_DIR / "signup.html")
