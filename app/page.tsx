'use client';

/**
 * AgriChart AI — main farmer-facing UI.
 *
 * Full conversational chat, replacing the old one-shot "ask once, get one
 * ticket" flow. Two entry points into the same conversation:
 *   1. Tap the mic and speak — the final transcript becomes a chat message.
 *   2. Type into the always-visible text box and hit Send.
 * A row of crop shortcuts above the input bar just inserts a canned
 * question, so a farmer never strictly has to type or speak at all.
 *
 * Every assistant reply: (a) types on screen character-by-character,
 * (b) plays automatically through text-to-speech the moment it arrives —
 * matching how the old single-card flow read advice aloud, just per
 * message now instead of per single result.
 *
 * Data source: POST /api/chat (always HTTP 200 with a valid reply — same
 * never-throws contract as every other route in this app). Voice I/O:
 * hooks/useVoice.ts.
 *
 * Note: /api/advisory and /api/predictions still exist and still work —
 * this page just no longer calls them. See docs/ARCHITECTURE_AND_QA.md.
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
    noVoice: string;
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
    tapToSpeak: 'Tap & speak',
    listening: 'Listening…',
    noVoice: 'Voice not supported on this browser — type below instead.',
    chatPlaceholder: 'Type your question…',
    send: 'Send',
    thinking: 'Typing…',
    greeting: "Hi! I'm AgriChart AI. Ask me about crop prices, mandis, weather, or farming schemes.",
    checkPrice: 'Quick questions',
    poweredBy: 'Powered by Groq AI',
    errorReply: "Sorry, I couldn't reach the server just now. Please try again in a moment.",
    replay: 'Play this message aloud',
  },
  hi: {
    tapToSpeak: 'दबाएँ और बोलें',
    listening: 'सुन रहे हैं…',
    noVoice: 'इस ब्राउज़र में आवाज़ काम नहीं करती — नीचे टाइप करें।',
    chatPlaceholder: 'अपना सवाल लिखें…',
    send: 'भेजें',
    thinking: 'लिख रहे हैं…',
    greeting: 'नमस्ते! मैं AgriChart AI हूँ। फसल के भाव, मंडी, मौसम या सरकारी योजनाओं के बारे में पूछें।',
    checkPrice: 'तेज़ सवाल',
    poweredBy: 'Groq AI से संचालित',
    errorReply: 'माफ़ करें, सर्वर से जुड़ नहीं पाए। कृपया थोड़ी देर बाद फिर कोशिश करें।',
    replay: 'यह संदेश सुनें',
  },
  te: {
    tapToSpeak: 'నొక్కి మాట్లాడండి',
    listening: 'వింటున్నాం…',
    noVoice: 'ఈ బ్రౌజర్‌లో వాయిస్ పనిచేయదు — కింద టైప్ చేయండి.',
    chatPlaceholder: 'మీ ప్రశ్న టైప్ చేయండి…',
    send: 'పంపండి',
    thinking: 'టైప్ చేస్తున్నాం…',
    greeting: 'నమస్కారం! నేను AgriChart AI. పంట ధరలు, మార్కెట్లు, వాతావరణం లేదా ప్రభుత్వ పథకాల గురించి అడగండి.',
    checkPrice: 'త్వరిత ప్రశ్నలు',
    poweredBy: 'Groq AI ద్వారా నడిపే అవకాశం',
    errorReply: 'క్షమించండి, సర్వర్‌ను చేరుకోలేకపోయాం. దయచేసి కొద్ది సేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    replay: 'ఈ సందేశం వినండి',
  },
  ta: {
    tapToSpeak: 'தட்டி பேசுங்கள்',
    listening: 'கேட்கிறது…',
    noVoice: 'இந்த உலாவியில் குரல் வேலை செய்யாது — கீழே தட்டச்சு செய்யுங்கள்.',
    chatPlaceholder: 'உங்கள் கேள்வியை தட்டச்சு செய்யுங்கள்…',
    send: 'அனுப்பு',
    thinking: 'தட்டச்சு செய்கிறது…',
    greeting: 'வணக்கம்! நான் AgriChart AI. பயிர் விலைகள், சந்தைகள், வானிலை அல்லது அரசு திட்டங்களைப் பற்றி கேளுங்கள்.',
    checkPrice: 'விரைவு கேள்விகள்',
    poweredBy: 'Groq AI மூலம் செயல்படுகிறது',
    errorReply: 'மன்னிக்கவும், சர்வரை அடைய முடியவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.',
    replay: 'இந்த செய்தியைக் கேளுங்கள்',
  },
};

// ---------------------------------------------------------------------------
// Crops — quick-insert shortcuts above the input bar. No typing/speaking
// required to ask about one of these; tapping just sends the question.
// ---------------------------------------------------------------------------

const CROPS: Array<{ key: string; icon: string; query: string; names: Record<UiLanguage, string> }> = [
  { key: 'tomato', icon: '🍅', query: 'Tomato', names: { en: 'Tomato', hi: 'टमाटर', te: 'టమోటా', ta: 'தக்காளி' } },
  { key: 'onion', icon: '🧅', query: 'Onion', names: { en: 'Onion', hi: 'प्याज़', te: 'ఉల్లిపాయ', ta: 'வெங்காயம்' } },
  { key: 'potato', icon: '🥔', query: 'Potato', names: { en: 'Potato', hi: 'आलू', te: 'బంగాళాదుంప', ta: 'உருளைக்கிழங்கு' } },
  { key: 'paddy', icon: '🌾', query: 'Paddy (Rice)', names: { en: 'Paddy', hi: 'धान', te: 'వరి', ta: 'நெல்' } },
  { key: 'cotton', icon: '🌸', query: 'Cotton', names: { en: 'Cotton', hi: 'कपास', te: 'పత్తి', ta: 'பருத்தி' } },
];

// ---------------------------------------------------------------------------
// Chat message model
// ---------------------------------------------------------------------------

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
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

  // Seed a greeting whenever the thread is empty — fresh load, or right
  // after a language switch clears it. Reads STRINGS directly rather than
  // through `t` so it's correct even if this ever runs before the render
  // that recomputes `lang`/`t` for the new language.
  useEffect(() => {
    setMessages((prev) =>
      prev.length === 0 ? [{ id: 'greeting', sender: 'assistant', text: STRINGS[langId].greeting }] : prev,
    );
  }, [langId]);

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
    (text: string) => {
      const id = makeId();
      setMessages((prev) => [...prev, { id, sender: 'assistant', text }]);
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
        const data = (await res.json()) as Partial<{ reply: string }>;
        if (typeof data.reply !== 'string' || !data.reply.trim()) {
          throw new Error('malformed chat payload');
        }
        appendAssistantMessage(data.reply.trim());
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

  // ---- Handlers -------------------------------------------------------------
  const onMicPress = () => {
    if (!supported) return;
    if (isListening) stopListening();
    else startListening(lang.voiceCode);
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

  // ---- Render ---------------------------------------------------------------
  return (
    <div className="app-shell">
      <main className="app-main chat-app-main">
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

        {/* Chat thread */}
        <div className="chat-scroll" ref={scrollRef} aria-live="polite">
          {messages.map((m) => {
            const isTypingThis = m.id === typingId;
            const shown = isTypingThis ? m.text.slice(0, typedChars) : m.text;
            return (
              <div key={m.id} className={`chat-row chat-row-${m.sender}`}>
                {m.sender === 'assistant' && <span className="chat-avatar">🌾</span>}
                <div className={`chat-bubble chat-bubble-${m.sender}`}>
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

        {/* Crop quick-insert shortcuts */}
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

        {/* Live "you said" preview while listening — becomes a real chat
            bubble once recognition ends, so it only shows during capture. */}
        {isListening && (
          <div aria-live="polite" className="listening-preview">
            <span className="listening-preview-dot" />
            {transcript || t.listening}
          </div>
        )}
        {!supported && <div className="no-voice-note">{t.noVoice}</div>}

        {/* Input bar — always visible, both entry points side by side. */}
        <form className="chat-inputbar" onSubmit={onTypedSubmit}>
          <button
            type="button"
            onClick={onMicPress}
            disabled={!supported}
            aria-label={isListening ? t.listening : t.tapToSpeak}
            className={`chat-mic-btn${isListening ? ' is-listening' : ''}`}
          >
            🎤
          </button>
          <input
            type="text"
            value={typedInput}
            onChange={(e) => setTypedInput(e.target.value)}
            placeholder={t.chatPlaceholder}
            className="chat-text-input"
            disabled={isThinking}
          />
          <button type="submit" className="chat-send-btn" disabled={isThinking || !typedInput.trim()}>
            {t.send}
          </button>
        </form>
      </main>
    </div>
  );
}
