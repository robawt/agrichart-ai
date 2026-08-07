'use client';

/**
 * AgriChart AI — main farmer-facing UI.
 *
 * Voice-first, high-contrast, single-screen flow for semi-literate users:
 *   1. Pick a language (big toggle, always visible).
 *   2. Tap the giant mic and ask, OR tap a crop card (no typing needed).
 *   3. Read/hear the advisory: traffic-light stamp + spoken advice.
 *
 * Advanced mode adds per-crop price predictions (RISING/FALLING/STABLE)
 * fetched from /api/predictions.
 *
 * Data source: POST /api/advisory (always HTTP 200 with a valid advisory).
 * Voice I/O: hooks/useVoice.ts.
 *
 * Styling lives in app/globals.css as named classes (see .ticket,
 * .verdict-stamp, .crop-card, etc.) — only genuinely per-item dynamic
 * values (an action's colour, a confidence bar's width) are set inline.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useVoice, type VoiceLanguageCode } from '../hooks/useVoice';

// ---------------------------------------------------------------------------
// Languages + strings
// ---------------------------------------------------------------------------

type UiLanguage = 'en' | 'hi' | 'te' | 'ta';

const LANGUAGES: Array<{
  id: UiLanguage;
  label: string;
  voiceCode: VoiceLanguageCode;
  apiName: string;
}> = [
  { id: 'en', label: 'English', voiceCode: 'en-IN', apiName: 'English' },
  { id: 'hi', label: 'हिंदी', voiceCode: 'hi-IN', apiName: 'Hindi' },
  { id: 'te', label: 'తెలుగు', voiceCode: 'te-IN', apiName: 'Telugu' },
  { id: 'ta', label: 'தமிழ்', voiceCode: 'ta-IN', apiName: 'Tamil' },
];

const STRINGS: Record<
  UiLanguage,
  {
    tapToSpeak: string;
    listening: string;
    askAbout: string;
    checkPrice: string;
    loading: string;
    play: string;
    playing: string;
    bestMandi: string;
    priceGap: string;
    noVoice: string;
    youSaid: string;
    typeInstead: string;
    typePlaceholder: string;
    send: string;
    retry: string;
    advanced: string;
    simple: string;
    predictionsTitle: string;
    trendRising: string;
    trendFalling: string;
    trendStable: string;
    confidence: string;
    predictedRange: string;
    why: string;
    poweredBy: string;
  }
> = {
  en: {
    tapToSpeak: 'Tap & speak',
    listening: 'Listening…',
    askAbout: 'Ask about any crop price',
    checkPrice: 'Quick price check',
    loading: 'Thinking…',
    play: 'Play advice',
    playing: 'Playing…',
    bestMandi: 'Best mandi',
    priceGap: 'Extra you earn',
    noVoice: 'Voice not supported — tap a crop below.',
    youSaid: 'You said',
    typeInstead: "Voice isn't working right now — you can type instead:",
    typePlaceholder: 'e.g. Tomato price today',
    send: 'Ask',
    retry: 'Something went wrong. Please try again.',
    advanced: 'Advanced',
    simple: 'Simple',
    predictionsTitle: 'AI market outlook',
    trendRising: 'RISING',
    trendFalling: 'FALLING',
    trendStable: 'STABLE',
    confidence: 'Confidence',
    predictedRange: 'Expected price',
    why: 'Why',
    poweredBy: 'Powered by Groq AI',
  },
  hi: {
    tapToSpeak: 'दबाएँ और बोलें',
    listening: 'सुन रहे हैं…',
    askAbout: 'किसी भी फसल का भाव पूछें',
    checkPrice: 'तेज़ भाव ज़ानें',
    loading: 'सोच रहे हैं…',
    play: 'सुनें',
    playing: 'सुना रहा है…',
    bestMandi: 'सबसे अच्छी मंडी',
    priceGap: 'ज़्यादा कमाई',
    noVoice: 'आवाज़ नहीं — नीचे फसल दबाएँ।',
    youSaid: 'आपने कहा',
    typeInstead: 'आवाज़ अभी काम नहीं कर रही — आप टाइप कर सकते हैं:',
    typePlaceholder: 'जैसे: आज टमाटर का भाव',
    send: 'पूछें',
    retry: 'कुछ गड़बड़ हुई। फिर कोशिश करें।',
    advanced: 'विस्तृत',
    simple: 'सादा',
    predictionsTitle: 'AI बाज़ार अनुमान',
    trendRising: 'बढ़ेगा',
    trendFalling: 'घटेगा',
    trendStable: 'थिराव',
    confidence: 'विश्वास',
    predictedRange: 'अनुमानित दाम',
    why: 'क्यों',
    poweredBy: 'Groq AI से संचालित',
  },
  te: {
    tapToSpeak: 'నొక్కి మాట్లాడండి',
    listening: 'వింటున్నాం…',
    askAbout: 'ఏ పంట ధరైనా అడగండి',
    checkPrice: 'త్వరిత ధర చూడండి',
    loading: 'ఆలోచిస్తున్నాం…',
    play: 'వినండి',
    playing: 'వినిపిస్తున్నాం…',
    bestMandi: 'ఉత్తమ మార్కెట్',
    priceGap: 'అదనపు లాభం',
    noVoice: 'వాయిస్ పనిచేయదు — కింద పంట నొక్కండి.',
    youSaid: 'మీరు చెప్పింది',
    typeInstead: 'వాయిస్ ఇప్పుడు పనిచేయడం లేదు — మీరు టైప్ చేయవచ్చు:',
    typePlaceholder: 'ఉదా: ఈరోజు టమోటా ధర',
    send: 'అడగండి',
    retry: 'ఏదో తప్పు జరిగింది. మళ్లీ ప్రయత్నించండి.',
    advanced: 'అడ్వాంస్డ్',
    simple: 'సింపిల్',
    predictionsTitle: 'AI మార్కెట్ ఆవకాశం',
    trendRising: 'పెరుగుతుంది',
    trendFalling: 'తగ్గుతుంది',
    trendStable: 'మార్పు లేదు',
    confidence: 'నమ్మకం',
    predictedRange: 'అనుమానిత ధర',
    why: 'ఎందుకు',
    poweredBy: 'Groq AI ద్వారా నడిపే అవకాశం',
  },
  ta: {
    tapToSpeak: 'தட்டி பேசுங்கள்',
    listening: 'கேட்கிறது…',
    askAbout: 'எந்த பயிர் விலையும் கேளுங்கள்',
    checkPrice: 'சீக்கிர விலை',
    loading: 'யோசிக்கிறது…',
    play: 'கேளுங்கள்',
    playing: 'ஒலிக்கிறது…',
    bestMandi: 'சிறந்த சந்தை',
    priceGap: 'கூடுதல் வருமானம்',
    noVoice: 'குரல் இல்லை — கீழே பயிரை தட்டுங்கள்.',
    youSaid: 'நீங்கள் சொன்னது',
    typeInstead: 'குரல் இப்போது வேலை செய்யவில்லை — நீங்கள் தட்டச்சு செய்யலாம்:',
    typePlaceholder: 'எ.கா: இன்று தக்காளி விலை',
    send: 'கேளுங்கள்',
    retry: 'ஏதோ தவறு. மீண்டும் முயற்சிக்கவும்.',
    advanced: 'மேம்பட்ட',
    simple: 'இருந்த',
    predictionsTitle: 'AI சந்தேக கண்டுப்பு',
    trendRising: 'எழுந்துகொண்டு',
    trendFalling: 'குறையும்',
    trendStable: 'ஒரே மாதிரி',
    confidence: 'ஹேர்வை',
    predictedRange: 'கணிக்கை விலை',
    why: 'என்ன',
    poweredBy: 'Groq AI மூலம் செயல்படுகிறது',
  },
};

// ---------------------------------------------------------------------------
// Crops (icons do the talking; labels are a bonus)
// ---------------------------------------------------------------------------

const CROPS: Array<{
  key: string;
  icon: string;
  query: string;
  names: Record<UiLanguage, string>;
  /** Extra spoken forms (romanized Hindi, English synonyms) for transcript matching. */
  aliases?: string[];
}> = [
  {
    key: 'tomato',
    icon: '🍅',
    query: 'Tomato',
    names: { en: 'Tomato', hi: 'टमाटर', te: 'టమోటా', ta: 'தக்காளி' },
    aliases: ['tamatar'],
  },
  {
    key: 'onion',
    icon: '🧅',
    query: 'Onion',
    names: { en: 'Onion', hi: 'प्याज़', te: 'ఉల్లిపాయ', ta: 'வெங்காயம்' },
    aliases: ['pyaz', 'pyaaz'],
  },
  {
    key: 'potato',
    icon: '🥔',
    query: 'Potato',
    names: { en: 'Potato', hi: 'आलू', te: 'బంగాళాదుంప', ta: 'உருளைக்கிழங்கு' },
    aliases: ['aloo', 'alu'],
  },
  {
    key: 'paddy',
    icon: '🌾',
    query: 'Paddy (Rice)',
    names: { en: 'Paddy', hi: 'धान', te: 'వరి', ta: 'நெல்' },
    aliases: ['rice', 'dhan', 'chawal'],
  },
  {
    key: 'cotton',
    icon: '🌸',
    query: 'Cotton',
    names: { en: 'Cotton', hi: 'कपास', te: 'పత్తి', ta: 'பருத்தி' },
    aliases: ['kapas'],
  },
];

/**
 * Best-effort crop detection from a free-form voice transcript. Checks the
 * English query, every localized name, and a short list of common spoken
 * aliases (romanized Hindi is frequent even in non-Hindi UI/voice modes).
 * Plain substring matching — good enough for "टमाटर का भाव क्या है" /
 * "tomato price" style utterances, which is all this needs to handle.
 */
function detectCropFromText(text: string): string | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;
  for (const crop of CROPS) {
    const candidates = [crop.query, ...Object.values(crop.names), ...(crop.aliases ?? [])];
    if (candidates.some((candidate) => normalized.includes(candidate.toLowerCase()))) {
      return crop.key;
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Advisory traffic light
// ---------------------------------------------------------------------------

type AdvisoryAction = 'SELL_NOW' | 'HOLD' | 'TRANSPORT';
type Trend = 'RISING' | 'FALLING' | 'STABLE';

interface AdvisoryResult {
  recommendedMandi: string;
  priceDifference: string;
  action: AdvisoryAction;
  spokenAdvice: string;
}

interface CropPrediction {
  crop: string;
  trend: Trend;
  confidence: number;
  predictedPriceRange: string;
  reasoning: string;
  action: AdvisoryAction;
}

const ACTION_META: Record<AdvisoryAction, { color: string; labels: Record<UiLanguage, string> }> = {
  SELL_NOW: {
    color: 'var(--harvest)',
    labels: { en: 'SELL NOW', hi: 'अभी बेचें', te: 'ఇప్పుడే అమ్మండి', ta: 'இப்போது விற்கவும்' },
  },
  HOLD: {
    color: 'var(--marigold)',
    labels: { en: 'HOLD', hi: 'रुकें', te: 'ఆపండి', ta: 'காத்திருங்கள்' },
  },
  TRANSPORT: {
    color: 'var(--vermilion)',
    labels: { en: 'OTHER MANDI', hi: 'दूसरी मंडी', te: 'మరో మార్కెట్', ta: 'வேறு சந்தை' },
  },
};

const TREND_LABEL_KEY: Record<Trend, 'trendRising' | 'trendFalling' | 'trendStable'> = {
  RISING: 'trendRising',
  FALLING: 'trendFalling',
  STABLE: 'trendStable',
};

const TREND_META: Record<Trend, { color: string; icon: string }> = {
  RISING: { color: 'var(--harvest)', icon: '↗️' },
  FALLING: { color: 'var(--vermilion)', icon: '↘️' },
  STABLE: { color: 'var(--marigold)', icon: '→' },
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function HomePage() {
  const [langId, setLangId] = useState<UiLanguage>('hi');
  const [advancedMode, setAdvancedMode] = useState(false);
  const [advisory, setAdvisory] = useState<AdvisoryResult | null>(null);
  const [predictions, setPredictions] = useState<CropPrediction[] | null>(null);
  const [loadingAdvisory, setLoadingAdvisory] = useState(false);
  const [loadingPredictions, setLoadingPredictions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCrop, setActiveCrop] = useState<string | null>(null);
  const [typedQuery, setTypedQuery] = useState('');

  const {
    isListening,
    transcript,
    isSpeaking,
    supported,
    error: voiceError,
    startListening,
    stopListening,
    speak,
  } = useVoice();

  const lang = LANGUAGES.find((l) => l.id === langId) ?? LANGUAGES[0];
  const t = STRINGS[lang.id];

  // ---- Advisory fetch -----------------------------------------------------
  const sentTranscriptRef = useRef('');
  const inFlightRef = useRef(false);
  const fetchAdvisory = useCallback(
    async (query: string, cropKey: string | null) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setLoadingAdvisory(true);
      setError(null);
      setActiveCrop(cropKey);
      try {
        const res = await fetch('/api/advisory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query, language: lang.apiName }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<AdvisoryResult>;
        if (
          typeof data.recommendedMandi !== 'string' ||
          typeof data.priceDifference !== 'string' ||
          typeof data.spokenAdvice !== 'string' ||
          typeof data.action !== 'string' ||
          !(data.action in ACTION_META)
        ) {
          throw new Error('malformed advisory payload');
        }
        setAdvisory(data as AdvisoryResult);
      } catch {
        setAdvisory(null);
        setError(t.retry);
        sentTranscriptRef.current = '';
      } finally {
        inFlightRef.current = false;
        setLoadingAdvisory(false);
      }
    },
    [lang.apiName, t.retry],
  );

  // ---- Predictions fetch (advanced mode) ----------------------------------
  const fetchPredictions = useCallback(async () => {
    setLoadingPredictions(true);
    try {
      const res = await fetch('/api/predictions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language: lang.apiName }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as { predictions?: CropPrediction[] };
      if (!Array.isArray(data.predictions)) throw new Error('malformed predictions payload');
      setPredictions(data.predictions);
    } catch {
      setPredictions(null);
    } finally {
      setLoadingPredictions(false);
    }
  }, [lang.apiName]);

  // Auto-fetch predictions when entering advanced mode.
  useEffect(() => {
    if (advancedMode && predictions === null) {
      void fetchPredictions();
    }
  }, [advancedMode, predictions, fetchPredictions]);

  // ---- Auto-send voice transcript -----------------------------------------
  // Detects which crop was named in the transcript so the same button that
  // lights up on a tap also lights up when the farmer just asks by voice —
  // one consistent "this is what we heard" signal either way.
  useEffect(() => {
    if (isListening) return;
    const said = transcript.trim();
    if (said && sentTranscriptRef.current !== said) {
      sentTranscriptRef.current = said;
      void fetchAdvisory(said, detectCropFromText(said));
    }
  }, [isListening, transcript, fetchAdvisory]);

  // ---- Handlers -----------------------------------------------------------

  // Voice errors are already logged inside the hook itself, but surfacing a
  // second log here too means anyone watching the console doesn't need to
  // know to look inside hooks/useVoice.ts specifically.
  useEffect(() => {
    if (voiceError) console.warn('[page] voice error surfaced from useVoice:', voiceError);
  }, [voiceError]);

  const onMicPress = () => {
    if (!supported) return;
    if (isListening) stopListening();
    else startListening(lang.voiceCode);
  };

  const onCropPress = (cropKey: string, query: string) => {
    void fetchAdvisory(`${query} mandi price today`, cropKey);
  };

  const onTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = typedQuery.trim();
    if (!q) return;
    void fetchAdvisory(q, detectCropFromText(q));
    setTypedQuery('');
  };

  const onPlayPress = () => {
    if (advisory) speak(advisory.spokenAdvice, lang.voiceCode);
  };

  const onLanguageSwitch = (id: UiLanguage) => {
    setLangId(id);
    setAdvisory(null);
    setPredictions(null);
    setError(null);
  };

  const actionMeta = advisory ? ACTION_META[advisory.action] : null;

  // ---- Render -------------------------------------------------------------
  return (
    <div className="app-shell">
      <main className="app-main">
        {/* Header */}
        <header className="card header-card">
          <div className="header-row">
            <div>
              <h1 className="wordmark font-display">
                <span className="wordmark-crop">🌾 AgriChart</span>{' '}
                <span className="wordmark-ai">AI</span>
              </h1>
              <div className="powered-by">{t.poweredBy}</div>
            </div>
            <button
              onClick={() => setAdvancedMode((v) => !v)}
              className={`mode-toggle${advancedMode ? ' is-active' : ''}`}
            >
              {advancedMode ? t.simple : t.advanced}
            </button>
          </div>

          <div role="group" aria-label="Language" className="lang-row">
            {LANGUAGES.map((l) => {
              const active = l.id === langId;
              return (
                <button
                  key={l.id}
                  onClick={() => onLanguageSwitch(l.id)}
                  aria-pressed={active}
                  className={`lang-btn${active ? ' is-active' : ''}`}
                >
                  {l.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Hero */}
        <section className="card hero-card">
          <h2 className="hero-question">{t.askAbout}</h2>

          <div className={`mic-wrap${isListening ? ' mic-listening-ring' : ''}`}>
            <button
              onClick={onMicPress}
              disabled={!supported}
              aria-label={isListening ? t.listening : t.tapToSpeak}
              className={`mic-btn${isListening ? ' is-listening' : ''}`}
            >
              🎤
            </button>
          </div>

          <div className={`mic-status${isListening ? ' is-listening' : ''}`}>
            {!supported ? t.noVoice : isListening ? t.listening : t.tapToSpeak}
          </div>

          {/* Echo back what was heard so the farmer can confirm it before
              the advisory arrives — live while listening, held afterward. */}
          {(isListening || transcript) && (
            <div aria-live="polite" className="transcript-block">
              <div className="transcript-label">{t.youSaid}</div>
              <div className={`transcript-text${transcript ? ' has-text' : ''}`}>{transcript || '…'}</div>
            </div>
          )}

          {/* Typed fallback — shown only when voice genuinely isn't working
              (unsupported browser, or the last recognition attempt errored),
              so it doesn't clutter the primary voice-first flow when voice
              is working fine. Submits through the exact same fetchAdvisory
              path a spoken query or a crop tap would. */}
          {(!supported || voiceError) && (
            <form className="type-fallback" onSubmit={onTypedSubmit}>
              <label className="type-fallback-label" htmlFor="typed-query">
                {t.typeInstead}
              </label>
              <div className="type-fallback-row">
                <input
                  id="typed-query"
                  type="text"
                  value={typedQuery}
                  onChange={(e) => setTypedQuery(e.target.value)}
                  placeholder={t.typePlaceholder}
                  className="type-fallback-input"
                />
                <button type="submit" className="type-fallback-submit">
                  {t.send}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Crop quick-check grid */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="section-label">{t.checkPrice}</div>
          <div className="crop-grid">
            {CROPS.map((crop) => {
              const active = activeCrop === crop.key && (loadingAdvisory || advisory !== null);
              return (
                <button
                  key={crop.key}
                  onClick={() => onCropPress(crop.key, crop.query)}
                  className={`crop-card${active ? ' is-active' : ''}`}
                >
                  <span className="crop-icon">{crop.icon}</span>
                  <span className="crop-name">{crop.names[lang.id]}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Loading state */}
        {loadingAdvisory && (
          <div className="card status-card is-loading animate-enter shimmer">{t.loading}</div>
        )}
        {error && !loadingAdvisory && (
          <div className="card status-card is-error animate-enter">{error}</div>
        )}

        {/* Advisory ticket */}
        {advisory && actionMeta && !loadingAdvisory && (
          <section
            className="card ticket animate-enter"
            aria-live="polite"
            style={{ borderColor: actionMeta.color }}
          >
            <div className="verdict-stamp" style={{ color: actionMeta.color }}>
              {actionMeta.labels[lang.id]}
            </div>

            <p className="ticket-advice">{advisory.spokenAdvice}</p>

            <div className="ticket-stats">
              <div className="ticket-stat">
                <div className="ticket-stat-label">{t.bestMandi}</div>
                <div className="ticket-stat-value">{advisory.recommendedMandi}</div>
              </div>
              <div className="ticket-stat">
                <div className="ticket-stat-label">{t.priceGap}</div>
                <div className="ticket-stat-value is-accent">₹{advisory.priceDifference}</div>
              </div>
            </div>

            <button
              onClick={onPlayPress}
              className={`play-btn${isSpeaking ? ' is-playing' : ''}`}
            >
              <span style={{ fontSize: 24 }}>{isSpeaking ? '🔊' : '▶️'}</span>
              {isSpeaking ? t.playing : t.play}
            </button>
          </section>
        )}

        {/* Advanced mode: predictions */}
        {advancedMode && (
          <section className="animate-enter" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="predictions-title">{t.predictionsTitle}</div>

            {loadingPredictions && (
              <div className="card status-card shimmer" style={{ color: 'var(--muted)' }}>
                {t.loading}
              </div>
            )}

            {!loadingPredictions && predictions && (
              <div className="predictions-grid">
                {predictions.map((p) => {
                  const trend = TREND_META[p.trend] ?? TREND_META.STABLE;
                  const actionColor = ACTION_META[p.action]?.color ?? 'var(--ink)';
                  return (
                    <div key={p.crop} className="card prediction-card" style={{ borderLeftColor: trend.color }}>
                      <div className="prediction-head">
                        <span className="prediction-crop">{p.crop}</span>
                        <span className="prediction-trend" style={{ color: trend.color }}>
                          {trend.icon} {t[TREND_LABEL_KEY[p.trend]]}
                        </span>
                      </div>

                      <div className="prediction-row">
                        {t.predictedRange}: <strong>{p.predictedPriceRange}</strong>
                      </div>

                      <div className="prediction-row">
                        {t.confidence}:
                        <span className="confidence-track">
                          <span
                            className="confidence-fill"
                            style={{ width: `${p.confidence}%`, background: trend.color }}
                          />
                        </span>
                        <strong style={{ marginLeft: 8 }}>{p.confidence}%</strong>
                      </div>

                      <div className="prediction-row">
                        {t.why}: <span style={{ color: 'var(--ink)' }}>{p.reasoning}</span>
                      </div>

                      <div className="prediction-action" style={{ color: actionColor }}>
                        {ACTION_META[p.action]?.labels[lang.id] ?? p.action}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
