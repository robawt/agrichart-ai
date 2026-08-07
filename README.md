# AgriChart AI

Voice-first mandi (agricultural market) price intelligence for smallholder
Indian farmers, powered by **Groq AI**. A farmer walks into an APMC yard,
scans a QR code, and talks to a chatbot in their own language — asking
about crop prices, mandis, weather impact, or farming schemes — either by
speaking or typing. Every reply is short, spoken aloud automatically, and
strictly limited to farming topics.

Languages: **Hindi, Telugu, Tamil, English** (voice + UI + chat).

---

## How it works

```
 Farmer's phone                    Server (Next.js 16)
 ──────────────                    ─────────────────────
 ┌──────────────┐   POST /api/chat        ┌────────────────────────────┐
 │ app/page.tsx │ ──────────────────────▶ │ app/api/chat/route.ts      │
 │  (chat UI)   │ { messages[], language }│                            │
 └─────┬────────┘                         │  1. getLatestMarketPrices()│
       │                                  │     → Prisma → SQLite      │
       │ Web Speech API                   │     → fallback JSON on any │
       │ (mic in / speech out)            │       failure              │
       ▼                                  │  2. Groq chat.completions  │
 hooks/useVoice.ts                        │     free-text reply, with  │
  ├ startListening('hi-IN')               │     domain guardrails +    │
  └ speak(reply, 'hi-IN')                 │     last 8 turns as context│
                                           │  3. Static fallback reply  │
                                           │     on any failure         │
                                           └────────────────────────────┘

 Data ingestion (offline/batch):
 scripts/scrape_prices.py ──▶ data.gov.in (Agmarknet) ──▶ upsert into
 prisma/dev.db ──▶ atomic dump of data/mandi_prices_fallback.json
```

`app/api/advisory/route.ts` and `app/api/predictions/route.ts` (structured
one-shot advisory + 5-crop forecast) still exist and still work — the chat
UI just doesn't call them anymore. Worth knowing if a judge asks "what's
this other route for."

### Pieces

| Path | Role |
|---|---|
| `app/page.tsx` | Chat UI: language switcher, scrolling message thread, always-visible mic + text input, crop quick-insert shortcuts, character-by-character typewriter effect on replies, automatic text-to-speech playback per message, manual 🔊 replay per bubble. All touch targets ≥ 44px. |
| `app/qr/page.tsx` | APMC poster page. Server-renders a QR code for the **URL the page was actually reached on** (host header), so a printed code always points at the right LAN/public address. Bilingual operator + farmer instructions. |
| `app/layout.tsx` / `app/globals.css` | PWA meta tags, no-pinch-zoom viewport, mandi-grounded design system (charcoal/marigold/harvest-green/terracotta), chat bubbles, typing cursor, reduced-motion support. |
| `public/manifest.json` + `public/icons/` | PWA manifest (`display: standalone`, `theme_color: #171310`, short name `AgriChart`) and wheat-stalk icons (192/512/maskable/apple-touch). |
| `hooks/useVoice.ts` | Zero-dependency React hook over the Web Speech API. `startListening(languageCode)` for `hi-IN/te-IN/ta-IN/mr-IN/en-IN`; `speak(text, languageCode)` auto-cancels ongoing speech; verbose console logging + an `error` field describing the last recognition failure (no-speech/audio-capture/not-allowed/service-not-allowed/network/aborted); never throws upward. |
| `app/api/chat/route.ts` | `POST { messages: {sender, text}[], language }` → Groq `openai/gpt-oss-120b` JSON reply `{ reply, action }`, with a system prompt enforcing farming-only topics, 2-3 sentence spoken-friendly answers, and the requested language (auto-matching the user's actual input language if it differs). `action` is `SELL_NOW`/`HOLD`/`TRANSPORT`/`null` — set only when the question is genuinely a sell-or-not decision, which the client uses to color that one bubble as a traffic-light verdict. Last 8 turns sent as context. Always HTTP 200; static localized fallback (`action: null`) on any failure. |
| `app/api/advisory/route.ts` | Legacy one-shot route, unused by the current UI. `POST { query, location?, language }` → structured `{ recommendedMandi, priceDifference, action, spokenAdvice }`. |
| `app/api/predictions/route.ts` | Legacy 5-crop forecast route, unused by the current UI. `POST { language, location? }` → `predictions` array with `trend`/`confidence`/`predictedPriceRange`/`reasoning`/`action`. |
| `lib/groq.ts` | Thin OpenAI-compatible client for Groq (`https://api.groq.com/openai/v1/chat/completions`, model `openai/gpt-oss-120b`). `responseFormat` defaults to `'json_object'` for the structured legacy routes; chat passes `'text'` for free-form replies. |
| `lib/marketData.ts` | `getLatestMarketPrices(commodity?, district?)`. Prisma-first, serves `data/mandi_prices_fallback.json` on throw or empty result. Never rejects. |
| `scripts/scrape_prices.py` | Fetches Agmarknet prices via data.gov.in, upserts into SQLite, atomically rewrites the fallback JSON. Degrades gracefully at every stage. |
| `prisma/schema.prisma` / `prisma/seed.ts` | Mandi, Commodity, DailyPrice models. Seed: 5 commodities × 4 mandis × 7 days = 140 rows, idempotent. |

### Design contracts (do not break)

1. **The data layer and chat API never throw.** Every failure path
   degrades to the fallback JSON / a static localized reply. Keep it that
   way. (`app/api/advisory` and `/predictions` still hold this contract
   too, even though the UI no longer calls them.)
2. **Prisma-on-SQLite dates are ms-epoch integers at local midnight.** Raw-SQL
   writers must match (`typeof(date)` = `integer`) or dedup/ordering breaks.
3. **The voice hook never throws.** Unsupported browsers and mic-permission
   denials degrade to `error` being set and `supported` being false — the
   text input in the chat bar is unaffected either way.
4. **The QR page trusts no header blindly:** `x-forwarded-proto` is accepted
   only as `http`/`https`; QR generation failure renders a message, not a 500.

---

## Run it

### Prereqs

- Node 22+ and npm
- `uv` (for the Python scraper — never `pip install` globally on this host)
- Optional API keys (the app runs without them, in fallback mode):
  - `GROQ_API_KEY` — live AI chat replies
  - `DATA_GOV_IN_API_KEY` — live Agmarknet fetches (without it: seed/fallback data)

### Setup

```bash
npm install
# Copy the example env and add your keys
cp .env.example .env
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
curl -X POST http://localhost:3100/api/chat \
  -H "Content-Type: application/json" \
  -d '{"messages":[{"sender":"user","text":"Tomato price today?"}],"language":"Hindi"}'
```

---

## Deploy remotely (Vercel / Netlify)

1. **Push the repo** to GitHub first (`git push`).
2. In Vercel/Netlify dashboard:
   - **Framework preset:** Next.js (auto-detected).
   - **Build command:** `npm run build` (default on Vercel).
   - **Install command:** `npm install` — the `postinstall` script in
     `package.json` will run `prisma generate` automatically.
3. **Set environment variables** in the dashboard:
   - `DATABASE_URL` — if you keep SQLite, see note below
   - `GROQ_API_KEY`
4. **Important — SQLite on serverless:** Vercel/Netlify functions have an
   ephemeral filesystem, so a writable SQLite file does not persist across
   requests. This app is already designed to degrade: when the DB is unreachable
   it serves the committed `data/mandi_prices_fallback.json`. For a quick demo
   deployment, that fallback is enough. For production with live prices, switch
   to a hosted DB such as **Turso** (SQLite), **Neon**, or **Vercel Postgres**.

For a quick hackathon demo, the fallback-JSON path is usually enough.

---

## Notes & current limitations

- Voice recognition needs a Chromium browser (Chrome/Edge) and, outside
  `localhost`, HTTPS or a LAN context the browser trusts. On unsupported
  browsers, or if the last recognition attempt errored, the UI shows a
  typed-input note — but the text box in the input bar is always visible
  regardless, so typing never actually depends on voice failing.
- Without `GROQ_API_KEY` chat replies are a static, still-localized
  "couldn't reach live data" message — the full UI flow (typing, voice,
  crop shortcuts, typewriter effect, auto-speak) still works end-to-end.
- The domain guardrail (farming topics only) is enforced entirely through
  the system prompt in `app/api/chat/route.ts` — there's no separate
  topic classifier. This is the standard starting point for this kind of
  guardrail and is usually enough for a demo, but it's a prompt asking the
  model to behave, not a hard filter — a determined adversarial prompt
  could in principle talk it off-topic.
- Pinch-to-zoom is deliberately disabled (`userScalable: false`) for a
  native-app feel; all critical UI is already oversized.
- No offline service worker yet — the PWA is installable but needs network
  for prices/replies. That's the natural next milestone.
