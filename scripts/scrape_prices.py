#!/usr/bin/env python3
"""
AgriChart AI - Agmarknet price scraper.

Fetches daily modal commodity prices from data.gov.in (Agmarknet resource
9ef84268-d588-465a-a308-a864a43d0070), upserts them into prisma/dev.db
(SQLite, Prisma schema) and concurrently dumps a fresh JSON copy to
data/mandi_prices_fallback.json for the zero-latency fallback path.
(Deliberately not under public/ — see lib/marketData.ts for why.)

Resilience contract: this script NEVER crashes the pipeline. If the remote
API is unreachable, the API key is missing, or the response is malformed,
it logs a warning and rebuilds the fallback JSON from whatever is already
in the local database, so downstream consumers always get fresh-shaped data.

Usage:
    uv run --with requests scripts/scrape_prices.py

Environment:
    DATA_GOV_IN_API_KEY   API key for api.data.gov.in (optional; a public
                          sample key is tried as a last resort).
"""

from __future__ import annotations

import json
import os
import sqlite3
import sys
import threading
from datetime import datetime, timezone
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
DB_PATH = ROOT / "prisma" / "dev.db"
FALLBACK_JSON = ROOT / "data" / "mandi_prices_fallback.json"

RESOURCE_ID = "9ef84268-d588-465a-a308-a864a43d0070"  # Agmarknet daily prices
API_URL = f"https://api.data.gov.in/resource/{RESOURCE_ID}"
SAMPLE_API_KEY = "579b464db66ec23bdd000001"  # data.gov.in public sample key

# Commodities + mandis tracked by AgriChart AI (must match prisma/seed.ts).
TRACKED_COMMODITIES = ["Tomato", "Onion", "Potato", "Rice", "Cotton"]

TRACKED_MANDIS = [
    # (api market match substring, name, district, state)
    ("bowenpally", "Bowenpally Market Yard", "Hyderabad", "Telangana"),
    ("guntur", "Guntur Market Yard", "Guntur", "Andhra Pradesh"),
    ("kurnool", "Kurnool Market Committee", "Kurnool", "Andhra Pradesh"),
    ("lasalgaon", "Lasalgaon APMC", "Nashik", "Maharashtra"),
]

COMMODITY_META = {
    "Tomato": ("Hybrid", "Vegetable"),
    "Onion": ("Nasik Red", "Vegetable"),
    "Potato": ("Jyoti", "Vegetable"),
    "Rice": ("Sona Masoori", "Cereal"),
    "Cotton": ("Shankar-6", "Fibre Crop"),
}

REQUEST_TIMEOUT = 20  # seconds


def log(msg: str) -> None:
    print(f"[scrape_prices {datetime.now():%H:%M:%S}] {msg}", flush=True)


# ---------------------------------------------------------------------------
# 1. Fetch from data.gov.in
# ---------------------------------------------------------------------------

def fetch_agmarknet_records() -> list[dict]:
    """Fetch recent Agmarknet records for tracked commodities.

    Returns a list of raw API records. Raises on network/parse failure;
    callers must handle.
    """
    api_key = os.environ.get("DATA_GOV_IN_API_KEY", "").strip() or SAMPLE_API_KEY
    all_records: list[dict] = []

    for commodity in TRACKED_COMMODITIES:
        params = {
            "api-key": api_key,
            "format": "json",
            "limit": 500,
            "filters[commodity]": commodity,
        }
        resp = requests.get(API_URL, params=params, timeout=REQUEST_TIMEOUT)
        resp.raise_for_status()
        payload = resp.json()
        records = payload.get("records", [])
        if not isinstance(records, list):
            raise ValueError(f"Unexpected payload shape for {commodity}: {type(records)}")
        all_records.extend(records)
        log(f"  fetched {len(records)} raw records for {commodity}")

    return all_records


# ---------------------------------------------------------------------------
# 2. Normalize raw records into our schema shape
# ---------------------------------------------------------------------------

def _parse_float(value) -> float | None:
    try:
        f = float(str(value).replace(",", "").strip())
        return f if f > 0 else None
    except (TypeError, ValueError):
        return None


def _parse_date(value: str) -> str | None:
    """Normalize dd/mm/yyyy (Agmarknet) to ISO yyyy-mm-dd."""
    for fmt in ("%d/%m/%Y", "%Y-%m-%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(value.strip(), fmt).strftime("%Y-%m-%d")
        except (ValueError, AttributeError):
            continue
    return None


def normalize_records(raw: list[dict]) -> list[dict]:
    """Map raw Agmarknet rows onto our mandis; drop anything that doesn't fit."""
    out: list[dict] = []
    for rec in raw:
        try:
            commodity = str(rec.get("commodity", "")).strip().title()
            if commodity not in TRACKED_COMMODITIES:
                continue

            market = str(rec.get("market", "")).lower()
            mandi = next((m for m in TRACKED_MANDIS if m[0] in market), None)
            if mandi is None:
                continue

            modal = _parse_float(rec.get("modal_price"))
            if modal is None:
                continue
            min_p = _parse_float(rec.get("min_price")) or round(modal * 0.9, 2)
            max_p = _parse_float(rec.get("max_price")) or round(modal * 1.1, 2)

            date_iso = _parse_date(str(rec.get("arrival_date", "")))
            if date_iso is None:
                continue

            variety, category = COMMODITY_META[commodity]
            out.append({
                "mandi_match": mandi[0],
                "mandi_name": mandi[1],
                "district": mandi[2],
                "state": mandi[3],
                "commodity": commodity,
                "variety": str(rec.get("variety") or "").strip() or variety,
                "category": category,
                "unit": "Quintal",
                "min_price": min_p,
                "max_price": max_p,
                "modal_price": modal,
                "date": date_iso,
            })
        except Exception as e:  # never let one bad row kill the run
            log(f"  WARNING: skipping malformed record ({e})")
            continue
    # Keep only the latest date per (mandi, commodity)
    latest: dict[tuple[str, str], dict] = {}
    for row in out:
        key = (row["mandi_match"], row["commodity"])
        if key not in latest or row["date"] > latest[key]["date"]:
            latest[key] = row
    return list(latest.values())


# ---------------------------------------------------------------------------
# 3. Write into prisma/dev.db (Prisma schema: mandis / commodities / daily_prices)
# ---------------------------------------------------------------------------

def upsert_into_db(rows: list[dict]) -> int:
    """Upsert normalized rows into the SQLite DB. Returns rows written."""
    if not DB_PATH.exists():
        raise FileNotFoundError(f"Database not found at {DB_PATH} - run `npx prisma db push` first")

    written = 0
    conn = sqlite3.connect(str(DB_PATH), timeout=30)
    try:
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys = ON")

        for row in rows:
            # Mandi
            cur.execute(
                "SELECT id FROM mandis WHERE name = ? AND district = ? AND state = ?",
                (row["mandi_name"], row["district"], row["state"]),
            )
            r = cur.fetchone()
            if r:
                mandi_id = r[0]
            else:
                cur.execute(
                    "INSERT INTO mandis (name, district, state) VALUES (?, ?, ?)",
                    (row["mandi_name"], row["district"], row["state"]),
                )
                mandi_id = cur.lastrowid

            # Commodity
            cur.execute(
                "SELECT id FROM commodities WHERE name = ? AND variety = ?",
                (row["commodity"], row["variety"]),
            )
            r = cur.fetchone()
            if r:
                commodity_id = r[0]
            else:
                cur.execute(
                    "INSERT INTO commodities (name, variety, category, unit) VALUES (?, ?, ?, ?)",
                    (row["commodity"], row["variety"], row["category"], row["unit"]),
                )
                commodity_id = cur.lastrowid

            # DailyPrice (unique on mandiId+commodityId+date)
            # Prisma stores DateTime as ms-epoch INTEGER; seed.ts writes dates
            # at LOCAL midnight (JS setHours(0,0,0,0)), so match that convention
            # or the ON CONFLICT dedup and ORDER BY date DESC both break.
            dt = datetime.strptime(row["date"], "%Y-%m-%d").astimezone()  # naive -> local midnight
            epoch_ms = int(dt.timestamp() * 1000)
            cur.execute(
                """INSERT INTO daily_prices (mandiId, commodityId, minPrice, maxPrice, modalPrice, date)
                   VALUES (?, ?, ?, ?, ?, ?)
                   ON CONFLICT(mandiId, commodityId, date)
                   DO UPDATE SET minPrice=excluded.minPrice,
                                 maxPrice=excluded.maxPrice,
                                 modalPrice=excluded.modalPrice""",
                (
                    mandi_id, commodity_id,
                    row["min_price"], row["max_price"], row["modal_price"],
                    epoch_ms,
                ),
            )
            written += 1

        conn.commit()
    finally:
        conn.close()
    return written


# ---------------------------------------------------------------------------
# 4. Fallback JSON dump (full price history, newest first)
# ---------------------------------------------------------------------------

def build_fallback_payload() -> dict:
    if not DB_PATH.exists():
        # sqlite3.connect() would silently create a 0-byte dev.db here.
        raise FileNotFoundError(f"Database not found at {DB_PATH} - run `npx prisma db push` first")
    conn = sqlite3.connect(str(DB_PATH), timeout=30)
    conn.row_factory = sqlite3.Row
    try:
        cur = conn.cursor()
        cur.execute(
            """SELECT dp.id, dp.minPrice, dp.maxPrice, dp.modalPrice, dp.date,
                      m.name AS mandi, m.district, m.state,
                      c.name AS commodity, c.variety, c.category, c.unit
               FROM daily_prices dp
               JOIN mandis m ON m.id = dp.mandiId
               JOIN commodities c ON c.id = dp.commodityId
               ORDER BY dp.date DESC"""
        )
        records = [dict(r) for r in cur.fetchall()]
    finally:
        conn.close()
    # SQLite stores Prisma DateTime as ms-epoch integers; normalize to ISO.
    for rec in records:
        d = rec.get("date")
        if isinstance(d, (int, float)):
            rec["date"] = datetime.fromtimestamp(d / 1000, tz=timezone.utc).isoformat()
    return {
        "source": "agrichart-ai fallback dump",
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "recordCount": len(records),
        "records": records,
    }


def dump_fallback_json() -> int:
    payload = build_fallback_payload()
    FALLBACK_JSON.parent.mkdir(parents=True, exist_ok=True)
    tmp = FALLBACK_JSON.with_suffix(".tmp")
    tmp.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    tmp.replace(FALLBACK_JSON)  # atomic swap - readers never see a partial file
    return payload["recordCount"]


# ---------------------------------------------------------------------------
# Main pipeline
# ---------------------------------------------------------------------------

def main() -> int:
    log("starting Agmarknet scrape")
    live_rows: list[dict] = []

    # Step 1+2: fetch and normalize (fully guarded)
    try:
        raw = fetch_agmarknet_records()
        live_rows = normalize_records(raw)
        log(f"normalized {len(live_rows)} rows matching tracked mandis/commodities")
    except Exception as e:
        log(f"WARNING: live fetch failed ({type(e).__name__}: {e})")
        log("continuing with local database as source - fallback stays fresh-shaped")

    # Step 3: DB write (guarded - a DB hiccup must not stop the JSON dump)
    if live_rows:
        try:
            written = upsert_into_db(live_rows)
            log(f"upserted {written} daily_prices rows into {DB_PATH.name}")
        except Exception as e:
            log(f"WARNING: database write failed ({type(e).__name__}: {e})")

    # Step 4: concurrent JSON dump (threaded so a slow disk never blocks exit)
    result: dict[str, int] = {}
    error: dict[str, str] = {}

    def _dump():
        try:
            result["count"] = dump_fallback_json()
        except Exception as e:  # noqa: BLE001 - last line of defense
            error["err"] = f"{type(e).__name__}: {e}"

    t = threading.Thread(target=_dump, name="fallback-json-dump", daemon=True)
    t.start()
    t.join(timeout=60)

    if "count" in result:
        log(f"wrote {result['count']} records to {FALLBACK_JSON.relative_to(ROOT)}")
    elif t.is_alive():
        log("ERROR: fallback JSON dump timed out after 60s")
        return 1
    else:
        log(f"ERROR: fallback JSON dump failed ({error.get('err', 'unknown')})")
        return 1

    log("done")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as fatal:  # absolute last resort - log, don't traceback-bomb
        log(f"FATAL (caught at top level): {type(fatal).__name__}: {fatal}")
        sys.exit(1)
