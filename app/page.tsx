'use client';

/**
 * AgriChart AI — main farmer-facing UI.
 *
 * Voice-first, high-contrast, single-screen flow for semi-literate users:
 *   1. Pick a language (big toggle, always visible).
 *   2. Tap the giant mic and ask, OR tap a crop card (no typing needed).
 *   3. Read/hear the advisory: traffic-light badge + spoken advice.
 *
 * Data source: POST /api/advisory (always HTTP 200 with a valid advisory;
 * see app/api/advisory/route.ts). Voice I/O: hooks/useVoice.ts.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useVoice, type VoiceLanguageCode } from '../hooks/useVoice';

// ---------------------------------------------------------------------------
// Languages + strings
// ---------------------------------------------------------------------------

type UiLanguage = 'en' | 'hi' | 'te' | 'ta';

const LANGUAGES: Array<{
  id: UiLanguage;
  label: string;
  voiceCode: VoiceLanguageCode;
  /** Matches the names app/api/advisory/route.ts expects. */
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
    retry: string;
  }
> = {
  en: {
    tapToSpeak: 'Tap & speak',
    listening: 'Listening…',
    askAbout: 'Ask about any crop price',
    checkPrice: 'Check price — tap a crop',
    loading: 'Thinking…',
    play: 'PLAY',
    playing: 'PLAYING…',
    bestMandi: 'Best mandi',
    priceGap: 'Extra you earn',
    noVoice: 'Voice not supported on this browser — tap a crop below instead.',
    retry: 'Something went wrong. Please try again.',
  },
  hi: {
    tapToSpeak: 'दबाएँ और बोलें',
    listening: 'सुन रहे हैं…',
    askAbout: 'किसी भी फसल का भाव पूछें',
    checkPrice: 'भाव देखें — फसल दबाएँ',
    loading: 'सोच रहे हैं…',
    play: 'सुनें',
    playing: 'सुनाया जा रहा है…',
    bestMandi: 'सबसे अच्छी मंडी',
    priceGap: 'ज़्यादा कमाई',
    noVoice: 'इस ब्राउज़र में आवाज़ नहीं चलती — नीचे फसल दबाएँ।',
    retry: 'कुछ गड़बड़ हुई। फिर कोशिश करें।',
  },
  te: {
    tapToSpeak: 'నొక్కి మాట్లాడండి',
    listening: 'వింటున్నాం…',
    askAbout: 'ఏ పంట ధరైనా అడగండి',
    checkPrice: 'ధర చూడండి — పంట నొక్కండి',
    loading: 'ఆలోచిస్తున్నాం…',
    play: 'వినండి',
    playing: 'వినిపిస్తున్నాం…',
    bestMandi: 'ఉత్తమ మార్కెట్',
    priceGap: 'అదనపు లాభం',
    noVoice: 'ఈ బ్రౌజర్‌లో వాయిస్ పనిచేయదు — కింద పంట నొక్కండి.',
    retry: 'ఏదో తప్పు జరిగింది. మళ్లీ ప్రయత్నించండి.',
  },
  ta: {
    tapToSpeak: 'தட்டி பேசுங்கள்',
    listening: 'கேட்கிறது…',
    askAbout: 'எந்த பயிர் விலையும் கேளுங்கள்',
    checkPrice: 'விலை பார்க்க — பயிரை தட்டுங்கள்',
    loading: 'யோசிக்கிறது…',
    play: 'கேளுங்கள்',
    playing: 'ஒலிக்கிறது…',
    bestMandi: 'சிறந்த சந்தை',
    priceGap: 'கூடுதல் வருவாய்',
    noVoice: 'இந்த உலாவியில் குரல் இல்லை — கீழே பயிரை தட்டுங்கள்.',
    retry: 'ஏதோ தவறு. மீண்டும் முயற்சிக்கவும்.',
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
}> = [
  { key: 'tomato', icon: '🍅', query: 'Tomato', names: { en: 'Tomato', hi: 'टमाटर', te: 'టమోటా', ta: 'தக்காளி' } },
  { key: 'onion', icon: '🧅', query: 'Onion', names: { en: 'Onion', hi: 'प्याज़', te: 'ఉల్లిపాయ', ta: 'வெங்காயம்' } },
  { key: 'potato', icon: '🥔', query: 'Potato', names: { en: 'Potato', hi: 'आलू', te: 'బంగాళాదుంప', ta: 'உருளைக்கிழங்கு' } },
  { key: 'paddy', icon: '🌾', query: 'Paddy (Rice)', names: { en: 'Paddy', hi: 'धान', te: 'వరి', ta: 'நெல்' } },
  { key: 'cotton', icon: '🌸', query: 'Cotton', names: { en: 'Cotton', hi: 'कपास', te: 'పత్తి', ta: 'பருத்தி' } },
];

// ---------------------------------------------------------------------------
// Advisory traffic light
// ---------------------------------------------------------------------------

type AdvisoryAction = 'SELL_NOW' | 'HOLD' | 'TRANSPORT';

interface AdvisoryResult {
  recommendedMandi: string;
  priceDifference: string;
  action: AdvisoryAction;
  spokenAdvice: string;
}

const ACTION_META: Record<
  AdvisoryAction,
  { color: string; textColor: string; labels: Record<UiLanguage, string> }
> = {
  SELL_NOW: {
    color: '#22c55e', // green — go
    textColor: '#062b14',
    labels: { en: 'SELL NOW', hi: 'अभी बेचें', te: 'ఇప్పుడే అమ్మండి', ta: 'இப்போது விற்கவும்' },
  },
  HOLD: {
    color: '#eab308', // yellow — wait
    textColor: '#3a2c00',
    labels: { en: 'HOLD', hi: 'रुकें', te: 'ఆపండి', ta: 'காத்திருங்கள்' },
  },
  TRANSPORT: {
    color: '#ef4444', // red — don't sell here / low price locally
    textColor: '#3d0a0a',
    labels: { en: 'OTHER MANDI', hi: 'दूसरी मंडी', te: 'మరో మార్కెట్', ta: 'வேறு சந்தை' },
  },
};

// ---------------------------------------------------------------------------
// Shared styles (all touch targets >= 64px tall)
// ---------------------------------------------------------------------------

const BIG_BUTTON: CSSProperties = {
  minHeight: 72,
  borderRadius: 18,
  fontSize: 22,
  fontWeight: 800,
  letterSpacing: 0.5,
};

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function HomePage() {
  const [langId, setLangId] = useState<UiLanguage>('hi');
  const [advisory, setAdvisory] = useState<AdvisoryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeCrop, setActiveCrop] = useState<string | null>(null);

  const {
    isListening,
    transcript,
    isSpeaking,
    supported,
    startListening,
    stopListening,
    speak,
  } = useVoice();

  const lang = LANGUAGES.find((l) => l.id === langId) ?? LANGUAGES[0];
  const t = STRINGS[lang.id];

  // ---- Advisory fetch (route never 500s; guard anyway) --------------------
  // Dedupe ref for the voice auto-send effect; reset on failure so the
  // farmer can retry by repeating the same phrase.
  const sentTranscriptRef = useRef('');
  // Serializes fetches: a second trigger while one is in flight is ignored
  // (prevents last-resolved-wins races between voice and crop taps).
  const inFlightRef = useRef(false);
  const fetchAdvisory = useCallback(
    async (query: string, cropKey: string | null) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setLoading(true);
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
        sentTranscriptRef.current = ''; // allow spoken retry of the same phrase
      } finally {
        inFlightRef.current = false;
        setLoading(false);
      }
    },
    [lang.apiName, t.retry],
  );

  // ---- Auto-send when a voice session ends with text ----------------------
  useEffect(() => {
    if (isListening) return;
    const said = transcript.trim();
    if (said && sentTranscriptRef.current !== said) {
      sentTranscriptRef.current = said;
      void fetchAdvisory(said, null);
    }
  }, [isListening, transcript, fetchAdvisory]);

  // ---- Handlers -----------------------------------------------------------
  const onMicPress = () => {
    if (!supported) return;
    if (isListening) {
      stopListening();
    } else {
      startListening(lang.voiceCode);
    }
  };

  const onCropPress = (cropKey: string, query: string) => {
    void fetchAdvisory(`${query} mandi price today`, cropKey);
  };

  const onPlayPress = () => {
    if (advisory) speak(advisory.spokenAdvice, lang.voiceCode);
  };

  const actionMeta = advisory ? ACTION_META[advisory.action] : null;

  // ---- Render -------------------------------------------------------------
  return (
    <main
      style={{
        maxWidth: 720,
        margin: '0 auto',
        padding: '16px 16px 48px',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
      }}
    >
      {/* Header: app name + language switcher */}
      <header style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h1 style={{ fontSize: 30, fontWeight: 900, color: '#facc15' }}>
          🌾 AgriChart AI
        </h1>
        <div role="group" aria-label="Language" style={{ display: 'flex', gap: 8 }}>
          {LANGUAGES.map((l) => {
            const active = l.id === langId;
            return (
              <button
                key={l.id}
                onClick={() => {
                  setLangId(l.id);
                  setAdvisory(null); // stale advisory is in the old language
                  setError(null);
                }}
                aria-pressed={active}
                style={{
                  ...BIG_BUTTON,
                  flex: 1,
                  minHeight: 64,
                  fontSize: 19,
                  background: active ? '#facc15' : '#1c2420',
                  color: active ? '#111' : '#f5f5f0',
                  border: active ? '3px solid #facc15' : '3px solid #3a4a42',
                }}
              >
                {l.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Hero: giant mic + live transcript */}
      <section
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 16,
          background: '#111814',
          border: '3px solid #2c3a33',
          borderRadius: 24,
          padding: '28px 16px',
        }}
      >
        <button
          onClick={onMicPress}
          disabled={!supported}
          aria-label={isListening ? t.listening : t.tapToSpeak}
          className={isListening ? 'mic-listening' : undefined}
          style={{
            width: 160,
            height: 160,
            borderRadius: '50%',
            fontSize: 72,
            lineHeight: 1,
            background: !supported ? '#3a4a42' : isListening ? '#ef4444' : '#22c55e',
            color: '#fff',
            boxShadow: '0 6px 24px rgba(0,0,0,0.5)',
          }}
        >
          🎤
        </button>
        <div style={{ fontSize: 24, fontWeight: 800, color: isListening ? '#ef4444' : '#facc15' }}>
          {!supported ? t.noVoice : isListening ? t.listening : t.tapToSpeak}
        </div>
        <div
          aria-live="polite"
          style={{
            minHeight: 40,
            fontSize: 26,
            fontWeight: 700,
            textAlign: 'center',
            color: '#f5f5f0',
          }}
        >
          {transcript || (supported ? t.askAbout : '')}
        </div>
      </section>

      {/* Crop quick-check grid */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ fontSize: 24, fontWeight: 900, color: '#facc15' }}>{t.checkPrice}</h2>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
            gap: 12,
          }}
        >
          {CROPS.map((crop) => {
            const active = activeCrop === crop.key && (loading || advisory !== null);
            return (
              <button
                key={crop.key}
                onClick={() => onCropPress(crop.key, crop.query)}
                style={{
                  ...BIG_BUTTON,
                  minHeight: 120,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  background: active ? '#274035' : '#1c2420',
                  color: '#f5f5f0',
                  border: active ? '3px solid #22c55e' : '3px solid #3a4a42',
                }}
              >
                <span style={{ fontSize: 48, lineHeight: 1 }}>{crop.icon}</span>
                <span style={{ fontSize: 20, fontWeight: 800 }}>{crop.names[lang.id]}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Status line */}
      {loading && (
        <div style={{ fontSize: 26, fontWeight: 800, color: '#facc15', textAlign: 'center' }}>
          {t.loading}
        </div>
      )}
      {error && (
        <div style={{ fontSize: 22, fontWeight: 700, color: '#ef4444', textAlign: 'center' }}>
          {error}
        </div>
      )}

      {/* Advisory card: traffic light + advice + play */}
      {advisory && actionMeta && !loading && (
        <section
          aria-live="polite"
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 18,
            background: '#111814',
            border: `4px solid ${actionMeta.color}`,
            borderRadius: 24,
            padding: '24px 16px',
          }}
        >
          <div
            className="badge-active"
            style={{
              width: 120,
              height: 120,
              borderRadius: '50%',
              background: actionMeta.color,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              padding: 8,
              color: actionMeta.textColor,
              fontSize: 20,
              fontWeight: 900,
              lineHeight: 1.15,
              boxShadow: `0 0 32px ${actionMeta.color}`,
            }}
          >
            {actionMeta.labels[lang.id]}
          </div>

          <p style={{ fontSize: 26, fontWeight: 700, textAlign: 'center', lineHeight: 1.4 }}>
            {advisory.spokenAdvice}
          </p>

          <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', justifyContent: 'center' }}>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 16, color: '#9fb3a8' }}>{t.bestMandi}</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{advisory.recommendedMandi}</div>
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 16, color: '#9fb3a8' }}>{t.priceGap}</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#22c55e' }}>
                ₹{advisory.priceDifference}
              </div>
            </div>
          </div>

          <button
            onClick={onPlayPress}
            style={{
              ...BIG_BUTTON,
              minWidth: 220,
              background: isSpeaking ? '#eab308' : '#facc15',
              color: '#111',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <span style={{ fontSize: 30 }}>{isSpeaking ? '🔊' : '▶️'}</span>
            {isSpeaking ? t.playing : t.play}
          </button>
        </section>
      )}
    </main>
  );
}
