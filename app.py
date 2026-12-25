"""Roblox Avatar Picker: lokalny backend.

Uruchomienie:  python app.py   ->  http://127.0.0.1:8000

Błędy (pole "detail") to klucze tekstów z static/i18n.js, żeby interfejs mógł je
pokazać w wybranym języku.
"""

from __future__ import annotations

import asyncio
import json
import mimetypes
import os
import re
import sys
import threading
import time
import webbrowser
from contextlib import asynccontextmanager
from datetime import date
from pathlib import Path
from typing import Literal

import httpx
import uvicorn
from fastapi import FastAPI, HTTPException, Query, Response
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from starlette.middleware.trustedhost import TrustedHostMiddleware

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"

# Dane użytkownika leżą obok kodu, a w wersji .exe w jego profilu (plik .exe
# rozpakowuje się przy każdym starcie do katalogu tymczasowego).
USER_DIR = BASE_DIR
if getattr(sys, "frozen", False):
    USER_DIR = Path(os.environ["LOCALAPPDATA"]) / "RobloxAvatarPicker"
    USER_DIR.mkdir(parents=True, exist_ok=True)
ENV_FILE = USER_DIR / ".env"
STATE_FILE = USER_DIR / "data" / "state.json"
PORT = int(os.environ.get("PORT", "8000"))

GROUPS_API = "https://groups.roblox.com/v1/groups"
THUMBS_API = "https://thumbnails.roblox.com/v1/users"

# Pola dopisywane do każdej postaci w Characters.luau.
DEFAULT_RARITY = "Common"
DEFAULT_COST = 100
DEFAULT_INCOME = 5

# Windows potrafi mieć w rejestrze .js jako text/plain, a wtedy przeglądarka
# odmawia załadowania modułów ES.
mimetypes.add_type("text/javascript", ".js")


# --------------------------------------------------------------------------
# Klient HTTP: odstępy między zapytaniami i ponawianie po 429 / 5xx
# --------------------------------------------------------------------------

MIN_INTERVAL = 0.15  # sekundy między zapytaniami do tego samego hosta API
MAX_RETRIES = 5

client: httpx.AsyncClient
next_slot: dict[str, float] = {}


@asynccontextmanager
async def lifespan(_: FastAPI):
    global client
    client = httpx.AsyncClient(
        timeout=20,
        follow_redirects=False,  # klucz API nie może polecieć za przekierowaniem na inny host
        headers={"User-Agent": "roblox-avatar-picker/1.0", "Accept": "*/*"},
    )
    yield
    await client.aclose()


def retry_delay(response: httpx.Response, attempt: int) -> float:
    for header in ("retry-after", "x-ratelimit-reset"):
        try:
            return min(max(float(response.headers[header]), 1), 60)
        except (KeyError, ValueError):
            continue
    return min(2**attempt, 30)


async def api_get(url: str, *, params: dict | None = None, headers: dict | None = None) -> httpx.Response:
    """GET do API Robloxa. Zwraca każdą odpowiedź poza 429 i 5xx, które ponawia."""
    host = httpx.URL(url).host
    for attempt in range(MAX_RETRIES + 1):
        now = time.monotonic()
        slot = max(now, next_slot.get(host, 0))
        next_slot[host] = slot + MIN_INTERVAL
        await asyncio.sleep(slot - now)

        try:
            response = await client.get(url, params=params, headers=headers)
        except httpx.TransportError:
            delay, status = min(2**attempt, 30), 502
        else:
            if response.status_code != 429 and response.status_code < 500:
                return response
            delay, status = retry_delay(response, attempt), response.status_code

        # Limit dotyczy całego hosta, więc wstrzymujemy też pozostałe zapytania.
        next_slot[host] = max(next_slot[host], time.monotonic() + delay)

    if status == 429:
        raise HTTPException(429, "rate_limited")
    raise HTTPException(502, "roblox_unreachable")


# --------------------------------------------------------------------------
# Klucz Open Cloud (potrzebny tylko do podglądu 3D)
# --------------------------------------------------------------------------


def read_api_key() -> str | None:
    if key := os.environ.get("ROBLOX_API_KEY", "").strip():
        return key
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text("utf-8").splitlines():
            name, _, value = line.partition("=")
            if name.strip() == "ROBLOX_API_KEY":
                return value.strip().strip("\"'") or None
    return None


def save_api_key(key: str) -> None:
    lines = ENV_FILE.read_text("utf-8").splitlines() if ENV_FILE.exists() else []
    lines = [line for line in lines if line.partition("=")[0].strip() != "ROBLOX_API_KEY"]
    lines.append(f"ROBLOX_API_KEY={key}")
    ENV_FILE.write_text("\n".join(lines) + "\n", "utf-8")


# --------------------------------------------------------------------------
# Zapisane decyzje
# --------------------------------------------------------------------------


class State:
    def __init__(self) -> None:
        self.accepted: dict[int, dict] = {}
        self.rejected: set[int] = set()
        if STATE_FILE.exists():
            raw = json.loads(STATE_FILE.read_text("utf-8"))
            self.accepted = {c["userId"]: c for c in raw["accepted"]}
            self.rejected = set(raw["rejected"])

    def save(self) -> None:
        STATE_FILE.parent.mkdir(exist_ok=True)
        tmp = STATE_FILE.with_suffix(".tmp")
        payload = {"accepted": list(self.accepted.values()), "rejected": sorted(self.rejected)}
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), "utf-8")
        os.replace(tmp, STATE_FILE)

    def is_decided(self, user_id: int) -> bool:
        return user_id in self.accepted or user_id in self.rejected

    def forget(self, user_id: int) -> None:
        self.accepted.pop(user_id, None)
        self.rejected.discard(user_id)

    def public(self) -> dict:
        return {"accepted": list(self.accepted.values()), "rejectedCount": len(self.rejected)}


state = State()

app = FastAPI(title="Roblox Avatar Picker", lifespan=lifespan)
# Serwer jest tylko dla tego komputera; inne nagłówki Host odrzucamy.
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])


# --------------------------------------------------------------------------
# Grupa i członkowie
# --------------------------------------------------------------------------


@app.get("/api/groups/{group_id}")
async def get_group(group_id: int):
    info, roles = await asyncio.gather(
        api_get(f"{GROUPS_API}/{group_id}"),
        api_get(f"{GROUPS_API}/{group_id}/roles"),
    )
    if info.status_code != 200 or roles.status_code != 200:
        raise HTTPException(404, "group_not_found")

    # Ranga 0 to "Guest", czyli osoby spoza grupy.
    visible = [r for r in roles.json()["roles"] if r["rank"] > 0 and r["memberCount"] > 0]

    # Domyślne są dwie rzeczy: ranga bazowa (isBase), do której Roblox zalicza
    # wszystkich członków, oraz najniższa zwykła ranga nadawana po dołączeniu.
    ranks = sorted({r["rank"] for r in visible if not r.get("isBase")})
    lowest = ranks[0] if len(ranks) > 1 else None

    return {
        "id": group_id,
        "name": info.json()["name"],
        "memberCount": info.json()["memberCount"],
        "roles": [
            {
                "id": r["id"],
                "name": r["name"],
                "rank": r["rank"],
                "memberCount": r["memberCount"],
                "isEveryone": bool(r.get("isBase")),
                "isDefault": bool(r.get("isBase")) or r["rank"] == lowest,
            }
            for r in sorted(visible, key=lambda r: (r.get("isBase", False), -r["rank"]))
        ],
    }


@app.get("/api/groups/{group_id}/roles/{role_id}/members")
async def get_members(group_id: int, role_id: int, cursor: str | None = None):
    """Jedna strona (do 100 osób) danej rangi, bez osób już ocenionych."""
    params = {"limit": 100, "sortOrder": "Asc"}
    if cursor:
        params["cursor"] = cursor
    response = await api_get(f"{GROUPS_API}/{group_id}/roles/{role_id}/users", params=params)
    if response.status_code == 403:
        raise HTTPException(403, "members_hidden")
    if response.status_code != 200:
        raise HTTPException(502, "members_failed")

    page = response.json()
    return {
        "members": [
            {"userId": m["userId"], "name": m["username"], "displayName": m["displayName"]}
            for m in page["data"]
            if not state.is_decided(m["userId"])
        ],
        "nextCursor": page["nextPageCursor"],
    }


# --------------------------------------------------------------------------
# Avatar 3D / 2D
# --------------------------------------------------------------------------


class KeyRejected(Exception):
    """Roblox nie przyjął klucza Open Cloud."""


def is_rbxcdn(url: str) -> bool:
    parsed = httpx.URL(url)
    return parsed.scheme == "https" and parsed.host.endswith(".rbxcdn.com")


async def fetch_3d(user_id: int, key: str) -> dict | None:
    """Opis modelu 3D albo None, gdy Roblox go nie ma."""
    for attempt in range(5):
        response = await api_get(f"{THUMBS_API}/avatar-3d", params={"userId": user_id}, headers={"x-api-key": key})
        if response.status_code in (401, 403):
            raise KeyRejected
        if response.status_code != 200:
            return None
        thumb = response.json()
        if thumb["state"] != "Pending":
            break
        await asyncio.sleep(1 + attempt * 0.5)  # Roblox dopiero renderuje model

    url = thumb.get("imageUrl")
    if thumb["state"] != "Completed" or not url or not is_rbxcdn(url):
        return None
    try:
        response = await client.get(url)
        response.raise_for_status()
        model = response.json()
        return {
            "mode": "3d",
            "obj": f"/api/cdn/{model['obj']}",
            "mtl": f"/api/cdn/{model['mtl']}",
            "camera": model.get("camera"),
        }
    except (httpx.HTTPError, ValueError, KeyError):
        return None


async def fetch_2d(user_id: int) -> str | None:
    params = {"userIds": user_id, "size": "720x720", "format": "Png", "isCircular": "false"}
    for attempt in range(4):
        response = await api_get(f"{THUMBS_API}/avatar", params=params)
        data = response.json().get("data") if response.status_code == 200 else None
        if not data:
            return None
        if data[0]["state"] != "Pending":
            return data[0]["imageUrl"] or None
        await asyncio.sleep(1 + attempt * 0.5)
    return None


@app.get("/api/avatar/{user_id}")
async def get_avatar(user_id: int, only2d: bool = Query(False)):
    reason = None
    if not only2d:
        key = read_api_key()
        if key is None:
            reason = "no_key"
        else:
            try:
                if model := await fetch_3d(user_id, key):
                    return model
                reason = "no_model"
            except KeyRejected:
                reason = "bad_key"
    return {"mode": "2d", "imageUrl": await fetch_2d(user_id), "reason": reason}


# Hash pliku, ewentualnie z członami po "/"; bez kropek, więc nie da się wyjść poza CDN.
ASSET_RE = re.compile(r"[A-Za-z0-9_-]{16,}(/[A-Za-z0-9_-]+)*")


def cdn_hosts(asset: str) -> list[int]:
    """Numery serwerów tN.rbxcdn.com; pierwszy wynika z hasha, reszta to zapas."""
    n = 31
    for char in asset:
        n ^= ord(char)
    first = n % 8
    return [first] + [i for i in range(8) if i != first]


@app.get("/api/cdn/{asset:path}")
async def proxy_asset(asset: str):
    """Pośrednik do plików .obj, .mtl i tekstur (CDN Robloxa nie wysyła nagłówków CORS)."""
    if not ASSET_RE.fullmatch(asset):
        raise HTTPException(400, "bad_asset_id")
    for host in cdn_hosts(asset):
        try:
            response = await client.get(f"https://t{host}.rbxcdn.com/{asset}")
        except httpx.TransportError:
            continue
        if response.status_code == 200:
            kind = response.headers.get("content-type", "")
            return Response(
                response.content,
                media_type=kind if kind.startswith("image/") else "text/plain",
                headers={"Cache-Control": "public, max-age=86400, immutable"},
            )
    raise HTTPException(404, "asset_not_found")


# --------------------------------------------------------------------------
# Decyzje, klucz, eksport
# --------------------------------------------------------------------------


class Decision(BaseModel):
    userId: int
    name: str
    displayName: str = ""
    decision: Literal["accept", "reject"]


class ApiKey(BaseModel):
    key: str


@app.get("/api/state")
async def get_state():
    return {**state.public(), "hasKey": read_api_key() is not None}


@app.post("/api/decisions")
async def add_decision(body: Decision):
    state.forget(body.userId)
    if body.decision == "accept":
        state.accepted[body.userId] = {
            "userId": body.userId,
            "name": body.name,
            "displayName": body.displayName,
        }
    else:
        state.rejected.add(body.userId)
    state.save()
    return state.public()


@app.delete("/api/decisions/{user_id}")
async def remove_decision(user_id: int):
    state.forget(user_id)
    state.save()
    return state.public()


@app.delete("/api/rejected")
async def clear_rejected():
    state.rejected.clear()
    state.save()
    return state.public()


@app.post("/api/key")
async def set_key(body: ApiKey):
    key = body.key.strip()
    if not key or not key.isascii() or not key.isprintable() or " " in key:
        raise HTTPException(400, "key_malformed")
    try:
        await fetch_3d(1, key)
    except KeyRejected:
        raise HTTPException(400, "key_rejected") from None
    save_api_key(key)
    return {"hasKey": True}


def luau_string(text: str) -> str:
    text = text.replace("\\", "\\\\").replace('"', '\\"')
    return '"' + re.sub(r"[\x00-\x1f\x7f]", lambda m: f"\\{ord(m[0]):03d}", text) + '"'


def build_luau(characters: list[dict]) -> str:
    rows = "".join(
        "\t{\n"
        f"\t\tUserId = {c['userId']},\n"
        f"\t\tName = {luau_string(c['name'])},\n"
        f"\t\tRarity = {luau_string(DEFAULT_RARITY)},\n"
        f"\t\tCost = {DEFAULT_COST},\n"
        f"\t\tIncome = {DEFAULT_INCOME},\n"
        "\t},\n"
        for c in characters
    )
    return (
        "--!strict\n"
        f"-- Roblox Avatar Picker, {date.today().isoformat()}, characters: {len(characters)}\n\n"
        "export type Character = {\n"
        "\tUserId: number,\n"
        "\tName: string,\n"
        "\tRarity: string,\n"
        "\tCost: number,\n"
        "\tIncome: number,\n"
        "}\n\n"
        f"local Characters: {{ Character }} = {{\n{rows}}}\n\n"
        "return Characters\n"
    )


@app.get("/api/export")
async def export_luau():
    return Response(
        build_luau(list(state.accepted.values())).encode("utf-8"),
        media_type="application/octet-stream",
        headers={"Content-Disposition": 'attachment; filename="Characters.luau"', "Cache-Control": "no-store"},
    )


@app.get("/")
async def index():
    return FileResponse(STATIC_DIR / "index.html")


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")


if __name__ == "__main__":
    threading.Timer(1, webbrowser.open, [f"http://127.0.0.1:{PORT}"]).start()
    uvicorn.run(app, host="127.0.0.1", port=PORT)
