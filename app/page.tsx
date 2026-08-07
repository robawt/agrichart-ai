'use client';

/**
 * AgriChart AI — main farmer-facing UI.
 *
 * Designed around one idea: an illiterate or low-literacy first-time user
 * should never have to choose between several unfamiliar buttons. So there
 * is exactly one dominant, centered, always-obvious action — the green
 * mic — and everything else (typing, crop shortcuts) is visibly present
 * but deliberately secondary, both in position (below/around the mic, not
 * competing with it) and in visual weight (smaller, less saturated).
 *
 * A handful of small "psychology tricks" reinforce that hierarchy without
 * adding any reading requirement:
 *   - A spoken introduction plays automatically on load/language switch —
 *     the app explains itself out loud before anyone has to read anything.
 *   - The mic gently pulses until the very first interaction, an
 *     attention cue that needs no caption.
 *   - Two short tones (not words) confirm "I'm listening" / "I heard you"
 *     — a non-visual, non-literacy-dependent feedback channel.
 *   - The red/amber/green traffic-light verdict from the old single-card
 *     flow is back, now as a colored tag on whichever chat bubble is
 *     actually a sell-or-not answer — colour still means one specific
 *     thing, not decoration, so it stays trustworthy.
 *   - Every spoken message — the farmer's own words, not just the
 *     assistant's — is echoed as real text in the chat log, so voice and
 *     text are always two views of the same one conversation.
 *
 * Data source: POST /api/chat (always HTTP 200 — same never-throws
 * contract as every other route in this app). Voice I/O: hooks/useVoice.ts.
 *
 * Note: /api/advisory and /api/predictions still exist and still work —
 * this page just no longer calls them. See docs/ARCHITECTURE_AND_QA.md.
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
    noVoice: string;
    chatPanelLabel: string;
    chatPlaceholder: string;
    send: string;
    thinking: string;
    greeting: string;
    checkPrice: string;
    poweredBy: string;
    errorReply: string;
    replay: string;
  }
> = {
  en: {
    tapToSpeak: 'Tap the green button & speak',
    listening: 'Listening…',
    noVoice: 'Voice not supported on this browser — type below instead.',
    chatPanelLabel: 'Or type your question',
    chatPlaceholder: 'Type your question…',
    send: 'Send',
    thinking: 'Typing…',
    greeting:
      "Hello! I'm AgriChart AI. Tap the green button and ask me about crop prices, mandis, weather, or farming schemes.",
    checkPrice: 'Or just tap a crop',
    poweredBy: 'Powered by Groq AI',
    errorReply: "Sorry, I couldn't reach the server just now. Please try again in a moment.",
    replay: 'Play this message aloud',
  },
  hi: {
    tapToSpeak: 'हरे बटन को दबाएँ और बोलें',
    listening: 'सुन रहे हैं…',
    noVoice: 'इस ब्राउज़र में आवाज़ काम नहीं करती — नीचे टाइप करें।',
    chatPanelLabel: 'या अपना सवाल लिखें',
    chatPlaceholder: 'अपना सवाल लिखें…',
    send: 'भेजें',
    thinking: 'लिख रहे हैं…',
    greeting:
      'नमस्ते! मैं AgriChart AI हूँ। हरे बटन को दबाकर फसल के भाव, मंडी, मौसम या सरकारी योजनाओं के बारे में पूछें।',
    checkPrice: 'या किसी फसल पर दबाएँ',
    poweredBy: 'Groq AI से संचालित',
    errorReply: 'माफ़ करें, सर्वर से जुड़ नहीं पाए। कृपया थोड़ी देर बाद फिर कोशिश करें।',
    replay: 'यह संदेश सुनें',
  },
  te: {
    tapToSpeak: 'ఆకుపచ్చ బటన్ నొక్కి మాట్లాడండి',
    listening: 'వింటున్నాం…',
    noVoice: 'ఈ బ్రౌజర్‌లో వాయిస్ పనిచేయదు — కింద టైప్ చేయండి.',
    chatPanelLabel: 'లేదా మీ ప్రశ్న టైప్ చేయండి',
    chatPlaceholder: 'మీ ప్రశ్న టైప్ చేయండి…',
    send: 'పంపండి',
    thinking: 'టైప్ చేస్తున్నాం…',
    greeting:
      'నమస్కారం! నేను AgriChart AI. ఆకుపచ్చ బటన్ నొక్కి పంట ధరలు, మార్కెట్లు, వాతావరణం లేదా ప్రభుత్వ పథకాల గురించి అడగండి.',
    checkPrice: 'లేదా ఒక పంటను నొక్కండి',
    poweredBy: 'Groq AI ద్వారా నడిపే అవకాశం',
    errorReply: 'క్షమించండి, సర్వర్‌ను చేరుకోలేకపోయాం. దయచేసి కొద్ది సేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    replay: 'ఈ సందేశం వినండి',
  },
  ta: {
    tapToSpeak: 'பச்சை பொத்தானை அழுத்தி பேசுங்கள்',
    listening: 'கேட்கிறது…',
    noVoice: 'இந்த உலாவியில் குரல் வேலை செய்யாது — கீழே தட்டச்சு செய்யுங்கள்.',
    chatPanelLabel: 'அல்லது உங்கள் கேள்வியை தட்டச்சு செய்யுங்கள்',
    chatPlaceholder: 'உங்கள் கேள்வியை தட்டச்சு செய்யுங்கள்…',
    send: 'அனுப்பு',
    thinking: 'தட்டச்சு செய்கிறது…',
    greeting:
      'வணக்கம்! நான் AgriChart AI. பச்சை பொத்தானை அழுத்தி பயிர் விலைகள், சந்தைகள், வானிலை அல்லது அரசு திட்டங்களைப் பற்றி கேளுங்கள்.',
    checkPrice: 'அல்லது ஒரு பயிரை தட்டுங்கள்',
    poweredBy: 'Groq AI மூலம் செயல்படுகிறது',
    errorReply: 'மன்னிக்கவும், சர்வரை அடைய முடியவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.',
    replay: 'இந்த செய்தியைக் கேளுங்கள்',
  },
};

// ---------------------------------------------------------------------------
// Crops — quick-insert shortcuts. No typing/speaking required; tapping
// just sends the question, grouped with the mic since it's the same
// "one tap, no reading" affordance.
// ---------------------------------------------------------------------------

const CROPS: Array<{ key: string; icon: string; query: string; names: Record<UiLanguage, string> }> = [
  { key: 'tomato', icon: '🍅', query: 'Tomato', names: { en: 'Tomato', hi: 'टमाटर', te: 'టమోటా', ta: 'தக்காளி' } },
  { key: 'onion', icon: '🧅', query: 'Onion', names: { en: 'Onion', hi: 'प्याज़', te: 'ఉల్లిపాయ', ta: 'வெங்காயம்' } },
  { key: 'potato', icon: '🥔', query: 'Potato', names: { en: 'Potato', hi: 'आलू', te: 'బంగాళాదుంప', ta: 'உருளைக்கிழங்கு' } },
  { key: 'paddy', icon: '🌾', query: 'Paddy (Rice)', names: { en: 'Paddy', hi: 'धान', te: 'వరి', ta: 'நெல்' } },
  { key: 'cotton', icon: '🌸', query: 'Cotton', names: { en: 'Cotton', hi: 'कपास', te: 'పత్తి', ta: 'பருத்தி' } },
];

// ---------------------------------------------------------------------------
// Traffic-light verdict — brought back from the old single-card flow, now
// as an optional tag on one chat bubble instead of the whole screen's state.
// ---------------------------------------------------------------------------

type Action = 'SELL_NOW' | 'HOLD' | 'TRANSPORT';

const ACTION_META: Record<Action, { color: string; labels: Record<UiLanguage, string> }> = {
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

function isAction(value: unknown): value is Action {
  return value === 'SELL_NOW' || value === 'HOLD' || value === 'TRANSPORT';
}

// ---------------------------------------------------------------------------
// Chat message model
// ---------------------------------------------------------------------------

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  /** Only ever set on assistant messages that are genuinely a sell-or-not answer. */
  action?: Action;
}

function makeId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/** How fast the typewriter effect reveals an assistant reply, in ms/char. */
const TYPE_SPEED_MS = 20;

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function HomePage() {
  const [langId, setLangId] = useState<UiLanguage>('hi');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typedInput, setTypedInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [typingId, setTypingId] = useState<string | null>(null);
  const [typedChars, setTypedChars] = useState(0);
  // Gates the mic's idle "breathing" pulse — a wordless invitation to tap
  // it, which only makes sense before the first interaction has happened.
  const [hasInteracted, setHasInteracted] = useState(false);

  const { isListening, transcript, supported, error: voiceError, startListening, stopListening, speak } =
    useVoice();

  const lang = LANGUAGES.find((l) => l.id === langId) ?? LANGUAGES[0];
  const t = STRINGS[lang.id];

  // Mirrors `messages` so sendMessage (a stable useCallback) can always read
  // the latest history without needing `messages` in its own dependency
  // array — avoids both a stale closure and recreating the callback (and
  // therefore re-running effects that depend on it) on every new message.
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const sendingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Seed a greeting whenever the thread is empty (fresh load, or right
  // after a language switch clears it) AND speak it aloud. The ref guard
  // stops React 18 dev StrictMode's double-effect-invoke from speaking it
  // twice, while still correctly re-speaking on a genuine language switch
  // (a shared kiosk device likely has a different farmer picking it up
  // each time, so "already heard it" shouldn't carry across a language
  // change). Reads STRINGS/LANGUAGES directly rather than through `t`/
  // `lang` so it's correct even if this ever ran before the render that
  // recomputes those for the new language.
  const lastSpokenGreetingRef = useRef<string | null>(null);
  useEffect(() => {
    const voiceCode = LANGUAGES.find((l) => l.id === langId)?.voiceCode ?? 'hi-IN';
    const greetingText = STRINGS[langId].greeting;
    setMessages((prev) =>
      prev.length === 0 ? [{ id: 'greeting', sender: 'assistant', text: greetingText }] : prev,
    );
    if (lastSpokenGreetingRef.current !== greetingText) {
      lastSpokenGreetingRef.current = greetingText;
      // Best-effort: some browsers suppress the very first automatic
      // utterance until after a user gesture. If it's silently dropped,
      // the greeting is still right there as text, and tapping the mic
      // unlocks audio for every message after this one regardless.
      speak(greetingText, voiceCode);
    }
  }, [langId, speak]);

  // Auto-scroll to the newest content, including as the typewriter reveals
  // more of it — 'auto' (not 'smooth') so per-character ticks don't queue
  // up a stack of competing scroll animations.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'auto' });
  }, [messages, typedChars]);

  // Typewriter effect for whichever message is currently `typingId`. Only
  // the newest assistant message ever animates; everything else renders in
  // full immediately (nobody wants old messages replaying on scroll-back).
  useEffect(() => {
    if (!typingId) return;
    const msg = messages.find((m) => m.id === typingId);
    if (!msg || typedChars >= msg.text.length) {
      setTypingId(null);
      return;
    }
    const timer = setTimeout(() => setTypedChars((c) => c + 1), TYPE_SPEED_MS);
    return () => clearTimeout(timer);
  }, [typingId, typedChars, messages]);

  const appendAssistantMessage = useCallback(
    (text: string, action?: Action) => {
      const id = makeId();
      setMessages((prev) => [...prev, { id, sender: 'assistant', text, action }]);
      setTypingId(id);
      setTypedChars(0);
      // Automatic voice-over: fires the moment the reply arrives, not
      // gated on the typing animation finishing — the two are independent.
      speak(text, lang.voiceCode);
    },
    [lang.voiceCode, speak],
  );

  const sendMessage = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || sendingRef.current) return;
      sendingRef.current = true;
      setHasInteracted(true);

      const userMsg: ChatMessage = { id: makeId(), sender: 'user', text };
      const historyForApi = [...messagesRef.current, userMsg];
      setMessages((prev) => [...prev, userMsg]);
      setIsThinking(true);

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: historyForApi.map((m) => ({ sender: m.sender, text: m.text })),
            language: lang.apiName,
          }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<{ reply: string; action: unknown }>;
        if (typeof data.reply !== 'string' || !data.reply.trim()) {
          throw new Error('malformed chat payload');
        }
        appendAssistantMessage(data.reply.trim(), isAction(data.action) ? data.action : undefined);
      } catch (err) {
        console.warn('[page] /api/chat request failed:', err);
        appendAssistantMessage(t.errorReply);
      } finally {
        setIsThinking(false);
        sendingRef.current = false;
      }
    },
    [lang.apiName, t.errorReply, appendAssistantMessage],
  );

  // ---- Voice: final transcript becomes a chat message ---------------------
  // This is the whole mechanism behind "every spoken message shows as text"
  // — there's no separate voice-only path, sendMessage is the one and only
  // way anything (typed, tapped, or spoken) reaches the chat log.
  const sentTranscriptRef = useRef('');
  useEffect(() => {
    if (isListening) return;
    const said = transcript.trim();
    if (said && sentTranscriptRef.current !== said) {
      sentTranscriptRef.current = said;
      void sendMessage(said);
    }
  }, [isListening, transcript, sendMessage]);

  useEffect(() => {
    if (voiceError) console.warn('[page] voice error surfaced from useVoice:', voiceError);
  }, [voiceError]);

  // ---- Short confirmation tones ---------------------------------------------
  // Two tones, not words: a quick non-literacy-dependent "I'm listening" /
  // "got it" cue. Lazily creates the AudioContext on the first real mic
  // press (a genuine user gesture) rather than on page load, since some
  // browsers require a gesture before audio contexts are allowed to run.
  const audioCtxRef = useRef<AudioContext | null>(null);
  const playTone = useCallback((freq: number, durationMs: number) => {
    if (typeof window === 'undefined') return;
    try {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctor();
      const ctx = audioCtxRef.current;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.16, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + durationMs / 1000);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + durationMs / 1000);
    } catch (err) {
      // A missed beep should never take the mic down with it.
      console.warn('[page] tone playback failed (non-fatal):', err);
    }
  }, []);

  // ---- Handlers -------------------------------------------------------------
  const onMicPress = () => {
    if (!supported) return;
    setHasInteracted(true);
    if (isListening) {
      playTone(360, 110);
      stopListening();
    } else {
      playTone(720, 110);
      startListening(lang.voiceCode);
    }
  };

  const onCropPress = (query: string) => {
    void sendMessage(`${query} mandi price today`);
  };

  const onTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;
    setTypedInput('');
    void sendMessage(text);
  };

  const onLanguageSwitch = (id: UiLanguage) => {
    setLangId(id);
    setMessages([]);
    setTypingId(null);
    setTypedChars(0);
    sentTranscriptRef.current = '';
  };

  const micCaption = !supported ? t.noVoice : isListening ? transcript || t.listening : t.tapToSpeak;

  // ---- Render ---------------------------------------------------------------
  return (
    <div className="app-shell">
      <main className="app-main voice-first-main">
        {/* Header */}
        <header className="card header-card">
          <div className="header-row">
            <div>
              <h1 className="wordmark font-display">
                <span className="wordmark-crop">🌾 AgriChart</span> <span className="wordmark-ai">AI</span>
              </h1>
              <div className="powered-by">{t.poweredBy}</div>
            </div>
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

        {/* HERO — the one dominant, unmistakable action. */}
        <section className="hero-mic-section">
          <div className={`hero-mic-wrap${isListening ? ' is-listening-ring' : ''}`}>
            <button
              onClick={onMicPress}
              disabled={!supported}
              aria-label={isListening ? t.listening : t.tapToSpeak}
              className={`hero-mic-btn${isListening ? ' is-listening' : ''}${
                !hasInteracted && !isListening ? ' is-idle-pulse' : ''
              }`}
            >
              🎤
            </button>
          </div>
          <div aria-live="polite" className={`hero-mic-caption${isListening ? ' is-listening' : ''}`}>
            {micCaption}
          </div>

          <div className="crop-shortcuts-wrap">
            <div className="section-label">{t.checkPrice}</div>
            <div className="crop-shortcuts">
              {CROPS.map((crop) => (
                <button key={crop.key} onClick={() => onCropPress(crop.query)} className="crop-chip">
                  <span className="crop-chip-icon">{crop.icon}</span>
                  <span className="crop-chip-name">{crop.names[lang.id]}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SECONDARY — the chat log. Visibly present, deliberately quieter
            than the hero above: contained in its own card, smaller label,
            no saturated color competing with the mic. */}
        <section className="card chat-panel">
          <div className="chat-panel-label">{t.chatPanelLabel}</div>

          <div className="chat-scroll" ref={scrollRef} aria-live="polite">
            {messages.map((m) => {
              const isTypingThis = m.id === typingId;
              const shown = isTypingThis ? m.text.slice(0, typedChars) : m.text;
              const meta = m.action ? ACTION_META[m.action] : null;
              const bubbleStyle: CSSProperties | undefined = meta
                ? { borderLeftColor: meta.color }
                : undefined;
              return (
                <div key={m.id} className={`chat-row chat-row-${m.sender}`}>
                  {m.sender === 'assistant' && <span className="chat-avatar">🌾</span>}
                  <div
                    className={`chat-bubble chat-bubble-${m.sender}${meta ? ' chat-bubble-verdict' : ''}`}
                    style={bubbleStyle}
                  >
                    {meta && (
                      <span className="verdict-chip" style={{ color: meta.color, borderColor: meta.color }}>
                        {meta.labels[lang.id]}
                      </span>
                    )}
                    <div className="chat-bubble-content-row">
                      <p className="chat-bubble-text">
                        {shown}
                        {isTypingThis && <span className="typing-cursor" aria-hidden="true" />}
                      </p>
                      {m.sender === 'assistant' && !isTypingThis && (
                        <button
                          type="button"
                          className="chat-replay-btn"
                          aria-label={t.replay}
                          onClick={() => speak(m.text, lang.voiceCode)}
                        >
                          🔊
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {isThinking && (
              <div className="chat-row chat-row-assistant">
                <span className="chat-avatar">🌾</span>
                <div className="chat-bubble chat-bubble-assistant chat-bubble-thinking">
                  <span className="thinking-dot" />
                  <span className="thinking-dot" />
                  <span className="thinking-dot" />
                </div>
              </div>
            )}
          </div>

          <form className="chat-inputbar-compact" onSubmit={onTypedSubmit}>
            <input
              type="text"
              value={typedInput}
              onChange={(e) => setTypedInput(e.target.value)}
              placeholder={t.chatPlaceholder}
              className="chat-text-input"
              disabled={isThinking}
            />
            <button type="submit" className="chat-send-btn" disabled={isThinking || !typedInput.trim()}>
              <span aria-hidden="true">➤</span> {t.send}
            </button>
          </form>
        </section>
      </main>
    </div>
  );
}
