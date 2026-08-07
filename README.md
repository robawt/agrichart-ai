# AgriChart AI

Voice-first mandi (agricultural market) price intelligence for smallholder
Indian farmers. A farmer walks into an APMC yard, scans a QR code, taps one
giant microphone button, asks "टमाटर का भाव क्या है?" — and gets a big
traffic-light answer (SELL / HOLD / OTHER MANDI) spoken back in their own
language. No typing, no reading required.

Languages: **Hindi, Telugu, Tamil, English** (voice + UI).

---

## How it works

```
 Farmer's phone                    Server (Next.js 16)
 ──────────────                    ─────────────────────
 ┌──────────────┐   POST /api/advisory   ┌────────────────────────────┐
 │ app/page.tsx │ ─────────────────────▶ │ app/api/advisory/route.ts  │
 │  (voice UI)  │  { query, language }   │                            │
 └─────┬────────┘                        │  1. getLatestMarketPrices()│
       │                                 │     → Prisma → SQLite      │
       │ Web Speech API                  │     → fallback JSON on any │
       │ (mic in / speech out)           │       failure              │
       ▼                                 │  2. Gemini 1.5 Flash,      │
 hooks/useVoice.ts                       │     structured JSON output │
  ├ startListening('hi-IN')              │  3. Static fallback        │
  └ speak(advice, 'hi-IN')               │     advisory on any failure│
                                         └────────────────────────────┘
 Data ingestion (offline/batch):
 scripts/scrape_prices.py ──▶ data.gov.in (Agmarknet) ──▶ upsert into
 prisma/dev.db ──▶ atomic dump of public/mandi_prices_fallback.json
```

### Pieces

| Path | Role |
|---|---|
| `app/page.tsx` | Main farmer UI: language switcher, giant pulsing mic, live transcript, 1-tap crop grid (Tomato/Onion/Potato/Paddy/Cotton), traffic-light advisory card, Play-audio button. All touch targets ≥ 64px. |
| `app/qr/page.tsx` | APMC poster page. Server-renders a QR code for the **URL the page was actually reached on** (host header), so a printed code always points at the right LAN/public address. Bilingual operator + farmer instructions. |
| `app/layout.tsx` / `app/globals.css` | PWA meta tags, no-pinch-zoom viewport, dark high-contrast base styles, mic pulse / badge glow animations (with `prefers-reduced-motion` support). |
| `public/manifest.json` + `public/icons/` | PWA manifest (`display: standalone`, `theme_color: #166534`, short name `AgriChart`) and generated icons (192/512/maskable/apple-touch). |
| `hooks/useVoice.ts` | Zero-dependency React hook over the Web Speech API. `startListening(languageCode)` for `hi-IN/te-IN/ta-IN/mr-IN/en-IN`; `speak(text, languageCode)` auto-cancels ongoing speech; never throws (permission denials degrade silently). |
| `app/api/advisory/route.ts` | `POST { query, location?, language }` → Gemini structured output `{ recommendedMandi, priceDifference, action, spokenAdvice }`. Always HTTP 200; language-aware static fallback on any failure (no key, timeout, bad payload). |
| `lib/marketData.ts` | `getLatestMarketPrices(commodity?, district?)`. Prisma-first, serves `public/mandi_prices_fallback.json` on throw or empty result. Never rejects. |
| `scripts/scrape_prices.py` | Fetches Agmarknet prices via data.gov.in, upserts into SQLite, atomically rewrites the fallback JSON. Degrades gracefully at every stage. |
| `prisma/schema.prisma` / `prisma/seed.ts` | Mandi, Commodity, DailyPrice models. Seed: 5 commodities × 4 mandis × 7 days = 140 rows, idempotent. |

### Design contracts (do not break)

1. **The data layer and advisory API never throw.** Every failure path
   degrades to the fallback JSON / fallback advisory. Keep it that way.
2. **Prisma-on-SQLite dates are ms-epoch integers at local midnight.** Raw-SQL
   writers must match (`typeof(date)` = `integer`) or dedup/ordering breaks.
3. **The voice hook never throws.** Unsupported browsers and mic-permission
   denials just render the UI in tap-only mode.
4. **The QR page trusts no header blindly:** `x-forwarded-proto` is accepted
   only as `http`/`https`; QR generation failure renders a message, not a 500.

---

## Run it

### Prereqs

- Node 22+ and npm
- `uv` (for the Python scraper — never `pip install` globally on this host)
- Optional API keys (the app runs without them, in fallback mode):
  - `GEMINI_API_KEY` — live AI advisories (without it: static fallback advisory)
  - `DATA_GOV_IN_API_KEY` — live Agmarknet fetches (without it: seed/fallback data)

### Setup

```bash
npm install
echo 'DATABASE_URL="file:./dev.db"' > .env   # plus optional keys above
npx prisma db push
npx prisma db seed                            # 140 rows of demo prices
```

### Develop

```bash
npx next dev -p 3100
# UI:        http://localhost:3100/
# QR poster: http://localhost:3100/qr
```

### Field deployment at a mandi (LAN)

1. On the market computer, start the app connected to the yard Wi-Fi.
2. Note the **Network** address `next dev` prints (e.g. `http://192.168.1.10:3100`).
3. Open `http://192.168.1.10:3100/qr` in a browser — the QR encodes that LAN
   address. Print it or leave it on screen.
4. Farmers scan with any camera app → the PWA opens → "Add to Home Screen"
   makes it behave like an installed app.

### Refresh mandi prices (optional)

```bash
uv run --with requests scripts/scrape_prices.py
```

Fetches live Agmarknet data when `DATA_GOV_IN_API_KEY` works; otherwise
rebuilds the fallback JSON from the local DB. Either way the app keeps working.

### Checks

```bash
npx tsc --noEmit                  # type-check (project-wide)
npx tsx scripts/test-marketdata.ts # data-layer smoke test
curl -X POST http://localhost:3100/api/advisory \
  -H "Content-Type: application/json" \
  -d '{"query":"Tomato price","language":"Hindi"}'
```

---

## Notes & current limitations

- Voice recognition needs a Chromium browser (Chrome/Edge) and, outside
  `localhost`, HTTPS or a LAN context the browser trusts. On unsupported
  browsers the UI degrades to tap-only (crop grid) mode.
- Without `GEMINI_API_KEY` the advisory is a static "hold your crop" message
  in the requested language — the full UI flow still works end to end.
- Pinch-to-zoom is deliberately disabled (`userScalable: false`) for a
  native-app feel; all critical UI is already oversized.
- No offline service worker yet — the PWA is installable but needs network
  for prices/advisories. That's the natural next milestone.
