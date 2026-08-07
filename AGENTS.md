# AGENTS.md — AgriChart AI

Context for AI agents working in this repository. Read this before making changes.

## What this project is

AgriChart AI: mandi (agricultural market) price intelligence and market advisory
for smallholder Indian farmers. Prices come from Agmarknet via data.gov.in; an AI
layer produces spoken, jargon-free sell/hold/transport advice in the farmer's
language (Hindi, Telugu, Tamil, English).

## Stack

- TypeScript (strict), Node 22, npm (install-scripts are restricted on this
  host — postinstall warnings from prisma/esbuild/protobufjs are expected)
- Prisma 6 + SQLite (`prisma/dev.db`) — no migrations, `db push` workflow
- Next.js 16 (App Router, Turbopack) — API routes only so far, no pages yet
- Python 3.11/3.12 scraper, run via `uv run --with requests` (PEP 668 host —
  never `pip install` globally; `uv` is installed)
- Google Gemini 1.5 Flash via `@google/genai` for structured advisories

## Layout

- `prisma/schema.prisma` — Mandi, Commodity, DailyPrice (SQLite provider)
- `prisma/seed.ts` — deterministic seed: 5 commodities (Tomato, Onion, Potato,
  Rice, Cotton) x 4 mandis (Bowenpally/TS, Guntur/AP, Kurnool/AP, Lasalgaon/MH),
  7 days of prices = 140 rows. Idempotent (deletes then recreates).
- `types/agri.ts` — domain interfaces + MarketAdvisory (action enum:
  SELL_NOW | HOLD | TRANSPORT)
- `lib/marketData.ts` — `getLatestMarketPrices(commodity?, district?)`.
  Prisma-first; on throw OR empty result serves `public/mandi_prices_fallback.json`.
  NEVER rejects. Filters are title-cased before querying.
- `scripts/scrape_prices.py` — data.gov.in (Agmarknet) fetch → upsert into
  dev.db → atomic dump of fallback JSON. Degrades gracefully at every stage.
- `app/api/advisory/route.ts` — POST { query, location?, language } → Gemini
  structured output (responseSchema) → advisory JSON; static language-aware
  fallback on any failure. 400 only for malformed bodies.
- `public/mandi_prices_fallback.json` — generated artifact (committed; its
  `generatedAt` timestamp churns on every scraper run)
- `prisma/verify.ts`, `scripts/test-marketdata.ts` — manual smoke scripts

## Commands

```bash
npx prisma db push        # create/sync SQLite schema
npx prisma db seed        # seed (tsx prisma/seed.ts, via package.json prisma.seed)
uv run --with requests scripts/scrape_prices.py   # fetch + dump fallback JSON
npx tsx scripts/test-marketdata.ts                # smoke-test data layer
npx next dev -p 3100                              # API dev server
npx tsc --noEmit                                  # type-check (project-wide ONLY —
                                                  # single-file tsc breaks on the
                                                  # space in "D:\AgriChart AI")
```

## Environment variables

- `DATABASE_URL` — `file:./dev.db` (in .env, gitignored)
- `GEMINI_API_KEY` / `GOOGLE_API_KEY` — Gemini; route serves fallback without it
- `DATA_GOV_IN_API_KEY` — data.gov.in key (free registration). The documented
  public sample key now returns 403, and api.data.gov.in often read-times-out —
  the scraper is designed to degrade to a DB-sourced fallback dump.

## Hard contracts (violating these breaks things silently)

1. **Prisma-on-SQLite DateTime = ms-epoch INTEGER, LOCAL midnight.** Raw-SQL
   writers must insert integer epochs computed as local midnight
   (`int(datetime.strptime(d, "%Y-%m-%d").astimezone().timestamp() * 1000)`),
   never ISO text — text defeats ON CONFLICT dedup, corrupts ORDER BY, and
   breaks Prisma reads. Verify with
   `SELECT DISTINCT typeof(date) FROM daily_prices` → must be `integer`.
2. **Never rename/move `prisma/dev.db` under a live Prisma client** (Windows):
   Prisma recreates an empty file on failed connect; rename-back hits EPERM,
   delete hits EBUSY — real data loss happened once. Simulate DB-down with a
   child process env: `DATABASE_URL=file:./no-such-dir/missing.db`.
3. **`getLatestMarketPrices` and the advisory route never throw/reject** —
   keep every failure path caught, degrading to fallback JSON / fallback advisory.
4. **None-safe coercion in the scraper**: `str(rec.get("x") or "")` — plain
   `str(rec.get("x", ""))` turns API null into the literal string "None".

## Workflow conventions

- Commits follow the `requesting-code-review` pipeline: static security scan →
  baseline tsc/py_compile → independent reviewer subagent (fail-closed JSON
  verdict) → fix loop (max 2) → commit with `[verified]` prefix.
- Ad-hoc verification harnesses are throwaway: create under
  `%TEMP%\hermes-verify-*`, run, delete. Never commit them. Assert exact
  semantics (row counts, source markers), not just "didn't crash".
- Fallback JSON dump is atomic (tmp file + rename); readers re-sort in code and
  cache by mtime.
- Git identity: ayman <robawt@users.noreply.github.com> (repo-local config).

## Host quirks (Windows 10, git-bash)

- Project path contains a space — always quote "D:/AgriChart AI".
- gh CLI: `C:\Program Files\GitHub CLI\gh.exe` (not on PATH).
- `npx` from Python subprocess needs `shell=True` (it's npx.cmd).
- Dynamic `import()` of absolute paths in tsx needs `pathToFileURL(...).href`.
- Top-level await rejected under `"module": "commonjs"` tsconfig — wrap in main().
- Killed background dev servers can leave orphan Next children holding ports —
  check with netstat, kill with `taskkill /PID <pid> /F /T`.
- No WSL; CodeRabbit CLI has no Windows build.

## Current state (2026-08-07)

- 3 commits, all [verified]: initial schema/seed → resilient pipeline →
  advisory route. Working tree clean.
- NOT yet pushed to GitHub: repo `robawt/agrichart-ai` exists (public, empty);
  push blocked on auth (fine-grained PAT lacks Contents:write; gh device login
  was never completed).
- Gemini path untested end-to-end (no valid GEMINI_API_KEY on this machine);
  fallback path fully tested incl. invalid-key handling.
- Live Agmarknet fetch untested (no DATA_GOV_IN_API_KEY); degrade path tested.
- Non-blocking reviewer suggestions backlog: tests for route 400/timeout
  branches, prompt length cap, per-commodity fetch isolation in scraper,
  timezone-assumption note, ESM-migration note for __dirname in marketData.ts.

## Related Hermes skills (in the user's library)

`systematic-debugging`, `requesting-code-review`, `resilient-data-pipelines`,
`db-failure-injection`, `sqlite-data-layer-verification`,
`prisma-sqlite-data-layer`, `prisma-typescript-data-layer`, `github-auth`,
`github-repo-management`.
