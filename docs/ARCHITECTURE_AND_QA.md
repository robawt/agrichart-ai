# AgriChart AI — How It Works

*A reference for explaining the project to a hackathon judge — the whole
system, why it's built this way, and how to answer hard questions about it.*

---

## 1. The one-sentence pitch

A farmer walks up to a screen at the market gate, taps one giant microphone
button, asks "टमाटर का भाव क्या है?" (what's the tomato price?) in their own
language, and gets a spoken, traffic-light answer — **sell now / hold /
take it to another mandi** — with zero typing and zero reading required.

## 2. The problem this solves

Smallholder Indian farmers selling at a local mandi (market) often don't
know that a nearby mandi is paying more for the same crop that day. They're
frequently not comfortable with English or with typing on a smartphone. So
the design constraint that shaped *every* decision below was:

> **The interface has to work for someone who can't read and can't type,
> using a browser and a phone they can't install anything special on.**

That single constraint explains the voice-first UI, the giant touch targets,
the traffic-light color coding (instead of numbers), and the QR-code
onboarding (instead of an app-store install).

---

## 3. The 30-second architecture tour

```
┌─────────────────────────────┐        ┌───────────────────────────────┐
│   Browser (farmer's phone)  │        │      Server (Next.js 16)      │
│                              │        │                                │
│  app/page.tsx  ── voice in ─▶│  POST  │ app/api/advisory/route.ts     │
│  (React, client component)  │───────▶│   ├─ lib/marketData.ts        │
│                              │        │   │   (Prisma → SQLite,      │
│  hooks/useVoice.ts           │        │   │    or JSON fallback)     │
│   Web Speech API wrapper     │        │   └─ lib/groq.ts             │
│                              │◀───────│       (Groq LLM call)         │
│  Traffic-light result card   │  JSON  │                                │
└─────────────────────────────┘        └───────────────────────────────┘
```

Everything is one Next.js 16 app (App Router). There's no separate backend
service — "server" here just means the API route handlers that run inside
the same Next.js process, whether that's `next dev` locally or a serverless
function on Vercel.

**The three layers, and why each exists:**

| Layer | What it is | Why it's shaped this way |
|---|---|---|
| **UI** | `app/page.tsx` + `hooks/useVoice.ts` + `app/globals.css` | Voice-first, one screen, no navigation — because the user can't read menus |
| **Reasoning** | `app/api/advisory/route.ts`, `app/api/predictions/route.ts`, `lib/groq.ts` | Turns "raw prices + a question" into a plain-language recommendation |
| **Data** | `lib/marketData.ts`, `prisma/schema.prisma`, `data/mandi_prices_fallback.json` | Gets today's prices — from a real database if there is one, from a snapshot file if there isn't |

---

## 4. Walking through one real request, end to end

This is the section to actually rehearse — if a judge asks "walk me through
what happens when I tap the mic," this is the answer.

**Step 1 — Farmer taps the mic and speaks.**
`hooks/useVoice.ts` wraps the browser's built-in `SpeechRecognition` API
(no external speech service, no API cost, works offline-to-the-network-edge
since it's the phone's own OS doing the recognition on most Android
browsers). It's a hook, not a component, so any part of the UI can start
listening without owning the microphone logic itself:

```ts
recognition.onresult = (event) => {
  let text = '';
  for (let i = 0; i < event.results.length; i += 1) {
    text += event.results[i][0].transcript;
  }
  setTranscript(text);          // updates live, word by word
};
recognition.onend = () => setIsListening(false);
```

**Step 2 — The UI shows what it heard, live.**
As `transcript` updates, `app/page.tsx` renders it immediately under the mic
in a "You said…" box — this exists specifically so the farmer can catch a
misheard word *before* waiting for an answer, rather than trusting a black
box.

**Step 3 — Recognition ends, the UI decides what to send.**
A `useEffect` watches for `isListening` flipping back to `false` with a
non-empty transcript, and does two things with it:

```ts
useEffect(() => {
  if (isListening) return;
  const said = transcript.trim();
  if (said && sentTranscriptRef.current !== said) {
    sentTranscriptRef.current = said;
    void fetchAdvisory(said, detectCropFromText(said));
  }
}, [isListening, transcript, fetchAdvisory]);
```

`detectCropFromText` does simple substring matching against each crop's
name in all four languages plus a few romanized-Hindi aliases (`aloo`,
`pyaz`, `rice`…). Its only job is cosmetic: highlighting the matching card
in the crop grid below, so tapping a crop and *saying* a crop produce the
same visual feedback. It is **not** what the AI uses to reason about price —
that's the LLM's job, from the raw sentence.

**Step 4 — The request hits the API route.**
`fetchAdvisory` POSTs to `/api/advisory` with `{ query, language }`. The
route handler:

1. Validates the body (400 if `query`/`language` are missing — the one
   place in this app that *isn't* forgiving, because a malformed request is
   a client bug, not a "farmer's mic had a bad day" situation).
2. Calls `getLatestMarketPrices()` to get today's prices — this call is
   guaranteed to succeed with *some* array, explained in §6.
3. If a Groq key is configured, sends the prices + question to the LLM and
   asks for structured JSON back.
4. Validates that JSON against a strict shape guard before trusting it.
5. Returns **HTTP 200 no matter what** — even total failure returns a
   canned, still-useful fallback answer, never an error page.

**Step 5 — The answer renders.**
The traffic-light card (`.ticket` in the CSS) shows the verdict as a
rotated ink-stamp ("SELL NOW" / "HOLD" / "OTHER MANDI"), colored
green/amber/red, plus a "Play advice" button that routes the same text
through `useVoice().speak()` — text-to-speech, so a non-reading farmer gets
the answer read aloud in their language.

---

## 5. The two other flows (briefly)

**Tap-a-crop shortcut.** Same `fetchAdvisory` call, just triggered by a
button tap with a canned query like `"Tomato mandi price today"` instead of
a transcript. This exists because voice recognition isn't perfect in a
noisy market yard — tapping is the guaranteed-to-work fallback input method.

**Advanced Mode.** A toggle that calls `/api/predictions` once, which asks
the LLM for a 5-crop forecast (`RISING`/`FALLING`/`STABLE` + confidence +
plain-language reasoning) in one shot, rendered as a grid of cards. Built
as a second route rather than folded into `/api/advisory` because it has a
genuinely different shape (batch of 5 crops vs. one specific question) and
a different fallback dataset — keeping them separate keeps each route's
fallback logic simple enough to read in one screen.

---

## 6. The fallback design — the part most worth understanding deeply

This is the single idea a judge is most likely to probe, because it's the
difference between a demo that's one flaky wifi connection away from
looking broken, and one that visibly keeps working.

**The rule, stated once:** *every* function that can fail — the database
query, the LLM call, the file read — degrades to something simpler instead
of throwing. Failures are caught at the lowest possible layer, and the
layer above never has to know whether it got real data or a fallback.

```
getLatestMarketPrices()
   │
   ├─ 1. Try Prisma → SQLite.
   │     Fails or returns 0 rows?
   ▼
   ├─ 2. Try the committed JSON snapshot (data/mandi_prices_fallback.json).
   │     Fails to parse/read?
   ▼
   └─ 3. Return [] (empty array — never throws, never returns undefined).
```

Same shape one level up, in the advisory route:

```
POST /api/advisory
   │
   ├─ No GROQ_API_KEY configured?
   │     → return a static, still-in-the-right-language fallback answer.
   ▼
   ├─ Groq call throws, times out, or returns malformed JSON?
   │     → same static fallback.
   ▼
   └─ Otherwise → real AI answer, tagged "source": "groq".
```

**Why this matters for a demo specifically:** if the wifi at the judging
venue is bad, or a Groq key isn't set up in time, or the SQLite file wasn't
seeded — the app doesn't show an error. It shows a slightly generic but
completely coherent "hold your crop" message, spoken in the right language,
with the right UI. A judge testing edge cases (killing your wifi, removing
your API key) sees graceful behavior instead of a crash — that's a
deliberate, demonstrable design choice, not an accident.

**The bug this almost hid (worth knowing if asked "what was hard"):**
`new PrismaClient()` throws *synchronously*, at import time, if the Prisma
query engine wasn't generated on that machine — and that throw happens
*outside* any function body, so no try/catch inside `getLatestMarketPrices`
could ever catch it. It would silently defeat this entire fallback chain.
The fix was constructing the client defensively at module load:

```ts
function createPrismaClient(): PrismaClient | null {
  try {
    return new PrismaClient();
  } catch (err) {
    console.error(`PrismaClient failed to initialize (...) — using fallback JSON.`);
    return null;
  }
}
const prisma = createPrismaClient();   // null, not a throw, on failure
```

Every function below just checks `if (!prisma) throw new Error(...)`, which
*is* inside a function body — so it's caught by the normal fallback path
like any other query failure. This is a good example to have ready if asked
"what's a bug you found and how did you think about fixing it" — it's not
about the specific bug, it's about *where* a guard has to live to actually
work.

---

## 7. The AI layer: what the LLM actually does

`lib/groq.ts` is a ~70-line fetch wrapper around Groq's OpenAI-compatible
endpoint. There's no SDK dependency — it's a plain `fetch` call, which keeps
the surface area small enough to fully understand and fully control.

```ts
const res = await fetch(GROQ_URL, {
  method: 'POST',
  headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    model: 'openai/gpt-oss-120b',
    messages,
    response_format: { type: 'json_object' },   // forces valid JSON back
    reasoning_effort: 'low',                     // this is formatting, not deep reasoning
    reasoning_format: 'hidden',                  // keep chain-of-thought out of the answer
    max_completion_tokens: maxTokens,
    temperature: 0.4,
  }),
  signal: AbortSignal.timeout(15_000),            // never hang the request forever
});
```

**What the LLM is asked to do, concretely:** given today's mandi prices (a
JSON array pulled straight from `getLatestMarketPrices`) and the farmer's
question, produce exactly this shape:

```json
{
  "recommendedMandi": "Kurnool",
  "priceDifference": "180",
  "action": "SELL_NOW",
  "spokenAdvice": "कुर्नूल मंडी में टमाटर का भाव ज़्यादा है। वहीं बेचें।"
}
```

The system prompt pins the schema, the allowed `action` values
(`SELL_NOW`/`HOLD`/`TRANSPORT`), a word limit on `spokenAdvice` (so
text-to-speech doesn't ramble), and instructs the model to write that field
*directly* in the requested language rather than in English-then-translated
— asking an LLM to write natively in Hindi/Telugu/Tamil gets more natural
phrasing than a translation pass would.

**Why validate the JSON again in code**, even though `response_format:
json_object` already guarantees *valid* JSON: valid JSON can still have the
wrong shape (a missing field, an `action` value outside the three allowed
ones). `isAdvisory()` is a small runtime type guard that checks every field
before the response is trusted — if it fails, that's treated exactly like
a network failure and falls through to the static fallback. The API
contract to the frontend is "you will always get a well-shaped object,"
never "you'll get whatever the model felt like returning."

**Why `openai/gpt-oss-120b` specifically:** Groq deprecated the more
commonly-referenced `llama-3.3-70b-versatile` model in mid-2026 and
recommends `gpt-oss-120b` as the replacement for general-purpose/reasoning
work — worth mentioning if a judge who's used Groq before asks "why not
Llama."

---

## 8. The data layer

**Two sources of truth, by design, not by accident:**

1. **`prisma/schema.prisma`** — a normal relational schema: `Mandi`,
   `Commodity`, `DailyPrice` (many-to-many via price rows), backed by
   SQLite for zero-ops local development.
2. **`data/mandi_prices_fallback.json`** — a flat, denormalized snapshot of
   the same data, committed to the repo. This is what actually runs the
   demo if there's no seeded database in front of a judge.

```prisma
model DailyPrice {
  id          Int      @id @default(autoincrement())
  mandiId     Int
  commodityId Int
  minPrice    Float
  maxPrice    Float
  modalPrice  Float
  date        DateTime
  mandi     Mandi     @relation(fields: [mandiId], references: [id])
  commodity Commodity @relation(fields: [commodityId], references: [id])
  @@unique([mandiId, commodityId, date])   // one row per mandi+crop+day
}
```

`scripts/scrape_prices.py` is the (offline, run-by-hand) pipeline that
would keep both in sync in a real deployment: it pulls from data.gov.in's
Agmarknet dataset, upserts into SQLite, and atomically rewrites the JSON
snapshot from whatever's now in the database. It's not wired into the live
request path at all — it's a batch job, run on a schedule (cron, GitHub
Action, whatever), because market prices change once a day, not once a
request.

**A subtle deployment detail worth knowing:** the fallback JSON lives under
`data/`, not `public/`. Vercel/Netlify serve `public/` from a separate
static CDN layer that isn't guaranteed to be inside the same filesystem as
the serverless function reading it — a file that resolves fine in
`next dev` can 404 in production. Keeping it as ordinary source under
`data/`, read via `process.cwd()`, sidesteps that entirely.

---

## 9. The two Next.js routes at a glance

| Route | Method | In | Out | Never fails because |
|---|---|---|---|---|
| `/api/advisory` | POST | `{ query, language, location? }` | one advisory object | static per-language fallback text |
| `/api/predictions` | POST | `{ language, location? }` | array of 5 crop forecasts | static per-language fallback array |
| `/qr` | GET | — | server-rendered QR code | falls back to a plain-text message if SVG generation fails |

The `/qr` page deserves a mention because of one nice detail: it reads the
**request's own host header** to build the URL it encodes, instead of a
hardcoded address —

```ts
const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost:3000';
const appUrl = `${proto}://${host}/`;
```

— so the same code prints a working QR code whether it's opened on
`localhost:3100` during a demo, a LAN IP at a real market gate, or the
final Vercel domain, with no config change between environments.

---

## 10. Frontend structure and design decisions

- **`app/page.tsx`** — one client component holding all UI state (language,
  transcript, advisory result, advanced-mode predictions). No routing
  library, no global state manager — the whole app is genuinely one
  screen, so `useState` is the right amount of complexity, not a
  simplification made under time pressure.
- **`hooks/useVoice.ts`** — isolates every browser-quirk (permission
  denial, missing API, Chrome's async voice list) behind a hook that
  *never throws*, matching the same contract as the data layer. The
  component using it never needs a try/catch.
- **`app/globals.css`** — plain CSS custom properties, no Tailwind/CSS
  framework. Deliberate: touch targets ≥ 64px, high local contrast (this
  runs on cheap screens in direct sunlight — not a cosmetic choice, an
  accessibility one), and a color language grounded in the actual subject
  (marigold/harvest-green/terracotta) instead of generic dashboard neon.
- **PWA manifest + icons** — `display: standalone` lets a farmer "Add to
  Home Screen" from the QR-code page and get an app-like icon with no app
  store involved.

---

## 11. Likely judge questions, answered

**"What happens if your API key runs out mid-demo?"**
Nothing visibly breaks. Every LLM call is wrapped so a failure returns the
same static fallback used when no key is configured at all — same UI, same
HTTP 200, just less personalized wording. Worth demonstrating live if asked.

**"Why not just use Google Translate / a translation API instead of asking
the LLM to write in the target language directly?"**
Two hops (reason in English, then translate) tends to produce stiffer,
more literal phrasing. Asking the model to write the advice sentence
natively in Hindi/Telugu/Tamil in the same call gets more natural, farmer-
appropriate language, and it's one API call instead of two.

**"How do you know the AI isn't hallucinating a mandi that doesn't exist?"**
The prices given to the model are the *only* prices it's shown — it's
asked to recommend based on the data in the prompt, not asked to recall
mandi names from its own training. The `isAdvisory()` guard checks shape,
not truthfulness, so this is an honest limitation: nothing currently
verifies the recommended mandi name is literally one of the ones in the
price list passed in. (Good, honest answer if pressed further: "that's the
next validation we'd add — cross-check `recommendedMandi` against the
mandi names actually in the prompt.")

**"Why SQLite instead of a hosted database?"**
Zero-ops for a hackathon timeline — no external service to provision, no
network dependency for local dev. The tradeoff, openly acknowledged: SQLite
files don't persist on serverless deployments, which is exactly why the
JSON-snapshot fallback exists as a first-class part of the architecture,
not an afterthought.

**"Does this work offline?"**
Partially, and worth being precise about which part: speech-to-text runs
through the phone's own OS/browser engine (no network round-trip for
recognition itself on most Android Chrome setups), but getting an actual
price advisory still needs a network call to the server. What *doesn't*
need network once the page is loaded: the static fallback advisories,
since they're bundled into the route code itself.

**"What was the hardest bug?"**
The Prisma module-load throw described in §6 — a failure that happens
*before* any of the carefully-written error handling gets a chance to run,
because it fires at import time, not call time. The lesson generalizes:
"never throws" isn't true just because you wrote a try/catch somewhere —
it's only true if you checked *every* place an exception could originate,
including ones outside function bodies.

**"How would you scale this to more crops / more languages?"**
`CROPS` in `app/page.tsx` and the crop list in the predictions system
prompt are both small, explicit arrays — adding a crop is a one-line
addition in two places, not a schema migration. Adding a language means
adding one more key to the `STRINGS` object and one more `VoiceLanguageCode`
— the type system (`Record<UiLanguage, string>`) forces every string to be
translated for every language, so it's impossible to ship a
partially-translated UI without a compile error.

---

## 12. Honest limitations (have these ready — judges respect this more than a claim of perfection)

- No authentication/rate-limiting on the API routes — fine for a demo,
  not fine for production traffic.
- The LLM's `recommendedMandi` isn't cross-checked against the actual
  mandi names supplied (§11).
- Crop detection from voice transcript is substring matching, not NLU — it
  won't catch a crop described indirectly.
- SQLite + Prisma is a local-dev convenience, not a production data store;
  a real deployment needs a hosted Postgres (or similar) behind the same
  `MarketPrice` interface, which the code is already shaped to swap in
  without touching the routes above it.
