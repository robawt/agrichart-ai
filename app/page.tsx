'use client';

/**
 * AgriChart AI — main farmer-facing UI.
 *
 * One scrolling log holds everything — chat replies AND rich mandi
 * comparison cards — rather than stacking separate always-visible panels
 * for each feature. That's a deliberate choice to keep the dashboard
 * "clean, bold, uncluttered": the page above the log never changes shape
 * (mic, unit toggle, crop carousel), and everything that varies by what
 * was asked lives in the one place already built to scroll.
 *
 * Entry points, all converging on the same two calls:
 *   - Tap the mic and speak, tap a crop, tap a quick-action chip, or type —
 *     any of these calls sendMessage(), which always posts to /api/chat.
 *   - Whenever the question names a specific crop (tapped, spoken, typed,
 *     or via a chip), a SEPARATE call to /api/compare also fires, and its
 *     real, calculated mandi-by-mandi comparison is inserted into the same
 *     chat log as its own card — never left to the LLM to narrate or
 *     approximate, since "which mandi actually nets more money" has one
 *     correct numeric answer.
 *
 * Psychology notes on the comparison card specifically:
 *   - The best option is rendered roughly 3x the visual weight of the
 *     alternatives (bigger card, bigger numbers) — visual hierarchy doing
 *     the "read this first" job instead of a paragraph explaining it.
 *   - Colour is paired with an icon on every card (👍😊 best, ✋😟 a
 *     genuine loss after transport, plain 📍 for an OK-but-not-best
 *     option) — never colour alone, so it still reads for colourblind
 *     users and reinforces the meaning for everyone else.
 *   - No fabricated "N farmers sold here today" style social-proof number
 *     appears anywhere. This app has no real activity data to back a
 *     claim like that, and stating a specific invented statistic to a
 *     real farmer as if it were fact would be actively deceptive, not
 *     just a decorative nudge — so the trust signal here is the honestly
 *     computable "best of N mandis compared" instead.
 *
 * Data source: POST /api/chat and POST /api/compare (both always HTTP 200
 * — same never-throws contract as every other route in this app). Voice
 * I/O: hooks/useVoice.ts.
 */

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useVoice, type VoiceLanguageCode } from '../hooks/useVoice';
import type { ContainerUnit, MandiComparison } from '../lib/calculators';

// ---------------------------------------------------------------------------
// Languages + strings
// ---------------------------------------------------------------------------

type UiLanguage = 'en' | 'hi' | 'te' | 'ta' | 'mr';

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
  { id: 'mr', label: 'मराठी', voiceCode: 'mr-IN', apiName: 'Marathi' },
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
    unitQuintal: string;
    unitCrate: string;
    unitBag: string;
    bestChoice: string;
    otherMandis: string;
    youKeep: string;
    transportCost: string;
    lossNote: string;
    comparedAcross: string;
    noCompareData: string;
    kmAway: string;
    quickChip1: string;
    quickChip2: string;
    quickChip3: string;
  }
> = {
  en: {
    tapToSpeak: 'Tap & speak',
    listening: 'Listening…',
    noVoice: 'Voice not supported on this browser — type below instead.',
    chatPlaceholder: 'Type your question…',
    send: 'Send',
    thinking: 'Typing…',
    greeting: "Hi! I'm AgriChart AI. Ask me about crop prices, mandis, weather, fertilizers, or farming schemes.",
    checkPrice: 'Or tap a crop',
    poweredBy: 'Powered by Groq AI',
    errorReply: "Sorry, I couldn't reach the server just now. Please try again in a moment.",
    replay: 'Play this message aloud',
    unitQuintal: 'Quintal (100kg)',
    unitCrate: 'Crate (25kg)',
    unitBag: 'Bag (50kg)',
    bestChoice: 'BEST CHOICE',
    otherMandis: 'Other mandis',
    youKeep: 'You keep',
    transportCost: 'Transport',
    lossNote: 'Costs more to get there than you\u2019d gain',
    comparedAcross: 'Best of {n} mandis compared',
    noCompareData: 'No price data for this crop yet.',
    kmAway: 'km away',
    quickChip1: '\uD83C\uDF45 Tomato \u2014 best mandi?',
    quickChip2: '\uD83E\uDDC5 Should I sell onions today?',
    quickChip3: '\uD83D\uDE9A Is a long trip worth it?',
  },
  hi: {
    tapToSpeak: 'दबाएँ और बोलें',
    listening: 'सुन रहे हैं…',
    noVoice: 'इस ब्राउज़र में आवाज़ काम नहीं करती — नीचे टाइप करें।',
    chatPlaceholder: 'अपना सवाल लिखें…',
    send: 'भेजें',
    thinking: 'लिख रहे हैं…',
    greeting: 'नमस्ते! मैं AgriChart AI हूँ। फसल के भाव, मंडी, मौसम, खाद या सरकारी योजनाओं के बारे में पूछें।',
    checkPrice: 'या किसी फसल पर दबाएँ',
    poweredBy: 'Groq AI से संचालित',
    errorReply: 'माफ़ करें, सर्वर से जुड़ नहीं पाए। कृपया थोड़ी देर बाद फिर कोशिश करें।',
    replay: 'यह संदेश सुनें',
    unitQuintal: 'क्विंटल (100kg)',
    unitCrate: 'क्रेट (25kg)',
    unitBag: 'बोरी (50kg)',
    bestChoice: 'सबसे अच्छा विकल्प',
    otherMandis: 'अन्य मंडियाँ',
    youKeep: 'आपके पास बचेगा',
    transportCost: 'आने-जाने का खर्च',
    lossNote: 'यहाँ जाने का खर्च फायदे से ज़्यादा है',
    comparedAcross: '{n} मंडियों में से सबसे अच्छा',
    noCompareData: 'इस फसल का भाव अभी उपलब्ध नहीं है।',
    kmAway: 'किमी दूर',
    quickChip1: '\uD83C\uDF45 टमाटर — सबसे अच्छी मंडी?',
    quickChip2: '\uD83E\uDDC5 आज प्याज़ बेचें क्या?',
    quickChip3: '\uD83D\uDE9A दूर जाना फायदेमंद है?',
  },
  te: {
    tapToSpeak: 'నొక్కి మాట్లాడండి',
    listening: 'వింటున్నాం…',
    noVoice: 'ఈ బ్రౌజర్‌లో వాయిస్ పనిచేయదు — కింద టైప్ చేయండి.',
    chatPlaceholder: 'మీ ప్రశ్న టైప్ చేయండి…',
    send: 'పంపండి',
    thinking: 'టైప్ చేస్తున్నాం…',
    greeting: 'నమస్కారం! నేను AgriChart AI. పంట ధరలు, మార్కెట్లు, వాతావరణం, ఎరువులు లేదా ప్రభుత్వ పథకాల గురించి అడగండి.',
    checkPrice: 'లేదా ఒక పంటను నొక్కండి',
    poweredBy: 'Groq AI ద్వారా నడిపే అవకాశం',
    errorReply: 'క్షమించండి, సర్వర్‌ను చేరుకోలేకపోయాం. దయచేసి కొద్ది సేపటి తర్వాత మళ్లీ ప్రయత్నించండి.',
    replay: 'ఈ సందేశం వినండి',
    unitQuintal: 'క్వింటల్ (100kg)',
    unitCrate: 'క్రేట్ (25kg)',
    unitBag: 'బస్తా (50kg)',
    bestChoice: 'ఉత్తమ ఎంపిక',
    otherMandis: 'ఇతర మార్కెట్లు',
    youKeep: 'మీకు మిగిలేది',
    transportCost: 'రవాణా ఖర్చు',
    lossNote: 'ఇక్కడికి వెళ్లే ఖర్చు లాభం కంటే ఎక్కువ',
    comparedAcross: '{n} మార్కెట్లలో ఉత్తమమైనది',
    noCompareData: 'ఈ పంటకు ధర సమాచారం ఇంకా లేదు.',
    kmAway: 'కి.మీ దూరం',
    quickChip1: '\uD83C\uDF45 టమోటా — ఉత్తమ మార్కెట్?',
    quickChip2: '\uD83E\uDDC5 ఈరోజు ఉల్లిపాయలు అమ్మాలా?',
    quickChip3: '\uD83D\uDE9A దూరం వెళ్లడం లాభమా?',
  },
  ta: {
    tapToSpeak: 'தட்டி பேசுங்கள்',
    listening: 'கேட்கிறது…',
    noVoice: 'இந்த உலாவியில் குரல் வேலை செய்யாது — கீழே தட்டச்சு செய்யுங்கள்.',
    chatPlaceholder: 'உங்கள் கேள்வியை தட்டச்சு செய்யுங்கள்…',
    send: 'அனுப்பு',
    thinking: 'தட்டச்சு செய்கிறது…',
    greeting: 'வணக்கம்! நான் AgriChart AI. பயிர் விலைகள், சந்தைகள், வானிலை, உரங்கள் அல்லது அரசு திட்டங்களைப் பற்றி கேளுங்கள்.',
    checkPrice: 'அல்லது ஒரு பயிரை தட்டுங்கள்',
    poweredBy: 'Groq AI மூலம் செயல்படுகிறது',
    errorReply: 'மன்னிக்கவும், சர்வரை அடைய முடியவில்லை. சிறிது நேரம் கழித்து முயற்சிக்கவும்.',
    replay: 'இந்த செய்தியைக் கேளுங்கள்',
    unitQuintal: 'குவிண்டல் (100kg)',
    unitCrate: 'கிரேட் (25kg)',
    unitBag: 'சாக்கு (50kg)',
    bestChoice: 'சிறந்த தேர்வு',
    otherMandis: 'மற்ற சந்தைகள்',
    youKeep: 'உங்களுக்கு மிச்சம்',
    transportCost: 'போக்குவரத்து செலவு',
    lossNote: 'இங்கு செல்ல செலவு லாபத்தை விட அதிகம்',
    comparedAcross: '{n} சந்தைகளில் சிறந்தது',
    noCompareData: 'இந்த பயிருக்கு விலை தகவல் இன்னும் இல்லை.',
    kmAway: 'கிமீ தொலைவில்',
    quickChip1: '\uD83C\uDF45 தக்காளி — சிறந்த சந்தை?',
    quickChip2: '\uD83E\uDDC5 இன்று வெங்காயம் விற்கலாமா?',
    quickChip3: '\uD83D\uDE9A தூரம் செல்வது லாபமா?',
  },
  mr: {
    tapToSpeak: 'दाबा आणि बोला',
    listening: 'ऐकत आहे…',
    noVoice: 'या ब्राउझरमध्ये आवाज काम करत नाही — खाली टाइप करा.',
    chatPlaceholder: 'तुमचा प्रश्न लिहा…',
    send: 'पाठवा',
    thinking: 'लिहित आहे…',
    greeting: 'नमस्कार! मी AgriChart AI आहे. पिकांचे भाव, बाजार, हवामान, खते किंवा सरकारी योजनांबद्दल विचारा.',
    checkPrice: 'किंवा एखादे पीक दाबा',
    poweredBy: 'Groq AI द्वारे चालवले जाते',
    errorReply: 'माफ करा, सर्व्हरशी जोडता आले नाही. कृपया थोड्या वेळाने पुन्हा प्रयत्न करा.',
    replay: 'हा संदेश ऐका',
    unitQuintal: 'क्विंटल (100kg)',
    unitCrate: 'क्रेट (25kg)',
    unitBag: 'पोते (50kg)',
    bestChoice: 'सर्वोत्तम पर्याय',
    otherMandis: 'इतर बाजार',
    youKeep: 'तुमच्याकडे राहील',
    transportCost: 'वाहतूक खर्च',
    lossNote: 'तिथे जाण्याचा खर्च फायद्यापेक्षा जास्त आहे',
    comparedAcross: '{n} बाजारांमधून सर्वोत्तम',
    noCompareData: 'या पिकाचा भाव अजून उपलब्ध नाही.',
    kmAway: 'किमी अंतरावर',
    quickChip1: '\uD83C\uDF45 टोमॅटो — सर्वोत्तम बाजार?',
    quickChip2: '\uD83E\uDDC5 आज कांदा विकावा का?',
    quickChip3: '\uD83D\uDE9A लांब जाणे फायद्याचे आहे का?',
  },
};

// ---------------------------------------------------------------------------
// Crops — 16 across vegetables, fruits, cash crops and cereals. `query`
// matches the `commodity` field in the price data exactly; `aliases` are
// extra spoken forms (romanized Hindi, English synonyms) so a spoken or
// typed question can be matched to a crop without the farmer ever tapping
// the carousel at all.
// ---------------------------------------------------------------------------

interface Crop {
  key: string;
  icon: string;
  query: string;
  names: Record<UiLanguage, string>;
  aliases?: string[];
}

const CROPS: Crop[] = [
  { key: 'tomato', icon: '🍅', query: 'Tomato', names: { en: 'Tomato', hi: 'टमाटर', te: 'టమోటా', ta: 'தக்காளி', mr: 'टोमॅटो' }, aliases: ['tamatar'] },
  { key: 'onion', icon: '🧅', query: 'Onion', names: { en: 'Onion', hi: 'प्याज़', te: 'ఉల్లిపాయ', ta: 'வெங்காயம்', mr: 'कांदा' }, aliases: ['pyaz', 'pyaaz'] },
  { key: 'potato', icon: '🥔', query: 'Potato', names: { en: 'Potato', hi: 'आलू', te: 'బంగాళాదుంప', ta: 'உருளைக்கிழங்கு', mr: 'बटाटा' }, aliases: ['aloo', 'alu'] },
  { key: 'green-chilli', icon: '🌶️', query: 'Green Chilli', names: { en: 'Green Chilli', hi: 'हरी मिर्च', te: 'పచ్చి మిర్చి', ta: 'பச்சை மிளகாய்', mr: 'हिरवी मिरची' }, aliases: ['mirchi', 'hari mirch'] },
  { key: 'okra', icon: '🫛', query: 'Okra', names: { en: 'Okra (Bhindi)', hi: 'भिंडी', te: 'బెండకాయ', ta: 'வெண்டைக்காய்', mr: 'भेंडी' }, aliases: ['bhindi'] },
  { key: 'brinjal', icon: '🍆', query: 'Brinjal', names: { en: 'Brinjal', hi: 'बैंगन', te: 'వంకాయ', ta: 'கத்தரிக்காய்', mr: 'वांगे' }, aliases: ['baingan', 'vankaya'] },
  { key: 'cauliflower', icon: '🥦', query: 'Cauliflower', names: { en: 'Cauliflower', hi: 'फूलगोभी', te: 'కాలీఫ్లవర్', ta: 'காலிஃபிளவர்', mr: 'फ्लॉवर' }, aliases: ['phool gobi', 'gobi'] },
  { key: 'cabbage', icon: '🥬', query: 'Cabbage', names: { en: 'Cabbage', hi: 'पत्ता गोभी', te: 'క్యాబేజీ', ta: 'முட்டைக்கோஸ்', mr: 'कोबी' }, aliases: ['patta gobi'] },
  { key: 'banana', icon: '🍌', query: 'Banana', names: { en: 'Banana', hi: 'केला', te: 'అరటికాయ', ta: 'வாழைப்பழம்', mr: 'केळी' }, aliases: ['kela'] },
  { key: 'mango', icon: '🥭', query: 'Mango', names: { en: 'Mango', hi: 'आम', te: 'మామిడి', ta: 'மாம்பழம்', mr: 'आंबा' }, aliases: ['aam'] },
  { key: 'papaya', icon: '🍈', query: 'Papaya', names: { en: 'Papaya', hi: 'पपीता', te: 'బొప్పాయి', ta: 'பப்பாளி', mr: 'पपई' }, aliases: ['papita'] },
  { key: 'guava', icon: '🍐', query: 'Guava', names: { en: 'Guava', hi: 'अमरूद', te: 'జామకాయ', ta: 'கொய்யா', mr: 'पेरू' }, aliases: ['amrud'] },
  { key: 'cotton', icon: '🌸', query: 'Cotton', names: { en: 'Cotton', hi: 'कपास', te: 'పత్తి', ta: 'பருத்தி', mr: 'कापूस' }, aliases: ['kapas'] },
  { key: 'rice', icon: '🌾', query: 'Rice', names: { en: 'Rice (Paddy)', hi: 'धान', te: 'వరి', ta: 'நெல்', mr: 'भात' }, aliases: ['paddy', 'dhan', 'chawal'] },
  { key: 'wheat', icon: '🌿', query: 'Wheat', names: { en: 'Wheat', hi: 'गेहूं', te: 'గోధుమ', ta: 'கோதுமை', mr: 'गहू' }, aliases: ['gehu'] },
  { key: 'maize', icon: '🌽', query: 'Maize', names: { en: 'Maize', hi: 'मक्का', te: 'మొక్కజొన్న', ta: 'மக்காச்சோளம்', mr: 'मका' }, aliases: ['makka', 'corn'] },
];

/**
 * Best-effort crop detection from a free-form voice/typed message — checks
 * the English query, every localized name, and common spoken aliases.
 * Used only to decide whether to also fetch a comparison card; the chat
 * reply itself always goes through regardless of whether this matches.
 */
function detectCropFromText(text: string): Crop | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;
  for (const crop of CROPS) {
    const candidates = [crop.query, ...Object.values(crop.names), ...(crop.aliases ?? [])];
    if (candidates.some((c) => normalized.includes(c.toLowerCase()))) return crop;
  }
  return null;
}

const UNITS: ContainerUnit[] = ['quintal', 'crate', 'bag'];

// ---------------------------------------------------------------------------
// Chat message model
// ---------------------------------------------------------------------------

interface ComparisonData {
  crop: string;
  unit: ContainerUnit;
  quantityQuintals: number;
  mandis: MandiComparison[];
}

interface ChatMessage {
  id: string;
  sender: 'user' | 'assistant' | 'comparison';
  text: string;
  comparison?: ComparisonData;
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
  const [unit, setUnit] = useState<ContainerUnit>('quintal');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [typedInput, setTypedInput] = useState('');
  const [isThinking, setIsThinking] = useState(false);
  const [typingId, setTypingId] = useState<string | null>(null);
  const [typedChars, setTypedChars] = useState(0);
  const [hasInteracted, setHasInteracted] = useState(false);

  const { isListening, transcript, supported, error: voiceError, startListening, stopListening, speak } =
    useVoice();

  const lang = LANGUAGES.find((l) => l.id === langId) ?? LANGUAGES[0];
  const t = STRINGS[lang.id];

  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  const sendingRef = useRef(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Maps each top-level chat entry's id to its rendered DOM node, so a
  // freshly-appended entry can be scrolled into view from its own top —
  // see the scroll effect below for why that matters for tall cards.
  const rowNodesRef = useRef<Map<string, HTMLElement>>(new Map());
  const prevMessageCountRef = useRef(0);

  // Tracks the most recent comparison card shown, so switching the unit
  // toggle can refresh *that one* in place rather than either updating
  // every card in history (surprising) or none of them (useless toggle).
  const lastComparisonRef = useRef<{ id: string; cropQuery: string } | null>(null);

  const lastSpokenGreetingRef = useRef<string | null>(null);
  useEffect(() => {
    const greetingText = STRINGS[langId].greeting;
    setMessages((prev) =>
      prev.length === 0 ? [{ id: 'greeting', sender: 'assistant', text: greetingText }] : prev,
    );
    if (lastSpokenGreetingRef.current !== greetingText) {
      lastSpokenGreetingRef.current = greetingText;
      const voiceCode = LANGUAGES.find((l) => l.id === langId)?.voiceCode ?? 'hi-IN';
      speak(greetingText, voiceCode);
    }
  }, [langId, speak]);

  // Scrolling policy: when a NEW entry appears (message count grew), bring
  // its own TOP into view — a tall comparison card that just arrived should
  // be readable from the badge down, not have its top shoved off-screen by
  // an aggressive scroll-to-bottom. While the SAME entry is still being
  // typed out (count unchanged, only typedChars growing), keep following
  // the growing text by pinning to the bottom instead, same as before.
  useEffect(() => {
    const grew = messages.length > prevMessageCountRef.current;
    prevMessageCountRef.current = messages.length;
    const container = scrollRef.current;
    if (!container) return;
    if (grew) {
      const lastId = messages[messages.length - 1]?.id;
      const node = lastId ? rowNodesRef.current.get(lastId) : undefined;
      if (node) {
        node.scrollIntoView({ block: 'start', behavior: 'auto' });
        return;
      }
    }
    container.scrollTo({ top: container.scrollHeight, behavior: 'auto' });
  }, [messages, typedChars]);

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
      speak(text, lang.voiceCode);
    },
    [lang.voiceCode, speak],
  );

  // ---- Deterministic mandi comparison (never an LLM call) ------------------
  const fetchComparison = useCallback(
    async (cropQuery: string, forUnit: ContainerUnit, existingMessageId?: string) => {
      try {
        const res = await fetch('/api/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ crop: cropQuery, unit: forUnit }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as Partial<ComparisonData>;
        if (!Array.isArray(data.mandis)) throw new Error('malformed compare payload');
        const comparison: ComparisonData = {
          crop: cropQuery,
          unit: forUnit,
          quantityQuintals: data.quantityQuintals ?? 1,
          mandis: data.mandis,
        };
        if (existingMessageId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === existingMessageId ? { ...m, comparison } : m)),
          );
        } else {
          const id = makeId();
          setMessages((prev) => [...prev, { id, sender: 'comparison', text: '', comparison }]);
          lastComparisonRef.current = { id, cropQuery };
        }
      } catch (err) {
        console.warn('[page] /api/compare request failed:', err);
      }
    },
    [],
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

      // A comparison card is independent of the chat reply and usually
      // resolves first (no LLM round-trip) — fired without waiting.
      const matchedCrop = detectCropFromText(text);
      if (matchedCrop) void fetchComparison(matchedCrop.query, unit);

      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messages: historyForApi.map((m) => ({ sender: m.sender === 'comparison' ? 'assistant' : m.sender, text: m.text || '[comparison card shown]' })),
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
    [lang.apiName, t.errorReply, appendAssistantMessage, fetchComparison, unit],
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
    setHasInteracted(true);
    if (isListening) stopListening();
    else startListening(lang.voiceCode);
  };

  const onCropPress = (crop: Crop) => {
    void sendMessage(`${crop.query} mandi price today`);
  };

  const onQuickChip = (text: string) => {
    void sendMessage(text);
  };

  const onTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = typedInput.trim();
    if (!text) return;
    setTypedInput('');
    void sendMessage(text);
  };

  const onUnitChange = (next: ContainerUnit) => {
    setUnit(next);
    const last = lastComparisonRef.current;
    if (last) void fetchComparison(last.cropQuery, next, last.id);
  };

  const onLanguageSwitch = (id: UiLanguage) => {
    setLangId(id);
    setMessages([]);
    setTypingId(null);
    setTypedChars(0);
    sentTranscriptRef.current = '';
    lastComparisonRef.current = null;
  };

  const micCaption = !supported ? t.noVoice : isListening ? transcript || t.listening : t.tapToSpeak;
  const unitLabel = (u: ContainerUnit) => (u === 'quintal' ? t.unitQuintal : u === 'crate' ? t.unitCrate : t.unitBag);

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

          {/* Unit toggle — translates the government per-quintal price into
              the containers a farmer actually trades in. */}
          <div role="group" aria-label="Unit" className="unit-toggle-row">
            {UNITS.map((u) => (
              <button
                key={u}
                onClick={() => onUnitChange(u)}
                aria-pressed={unit === u}
                className={`unit-pill${unit === u ? ' is-active' : ''}`}
              >
                {unitLabel(u)}
              </button>
            ))}
          </div>

          <div className="crop-carousel-wrap">
            <div className="section-label">{t.checkPrice}</div>
            <div className="crop-carousel">
              {CROPS.map((crop) => (
                <button key={crop.key} onClick={() => onCropPress(crop)} className="crop-chip">
                  <span className="crop-chip-icon">{crop.icon}</span>
                  <span className="crop-chip-name">{crop.names[lang.id]}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* SECONDARY — the one scrolling log: chat replies and comparison
            cards together, in the order they actually happened. */}
        <section className="card chat-panel">
          <div className="quick-chips-row">
            <button className="quick-chip" onClick={() => onQuickChip(t.quickChip1)}>{t.quickChip1}</button>
            <button className="quick-chip" onClick={() => onQuickChip(t.quickChip2)}>{t.quickChip2}</button>
            <button className="quick-chip" onClick={() => onQuickChip(t.quickChip3)}>{t.quickChip3}</button>
          </div>

          <div className="chat-scroll" ref={scrollRef} aria-live="polite">
            {messages.map((m) => {
              const registerRow = (node: HTMLDivElement | null) => {
                if (node) rowNodesRef.current.set(m.id, node);
                else rowNodesRef.current.delete(m.id);
              };
              if (m.sender === 'comparison' && m.comparison) {
                return (
                  <div key={m.id} ref={registerRow} style={{ scrollMarginTop: 10 }}>
                    <ComparisonCard data={m.comparison} t={t} />
                  </div>
                );
              }
              const isTypingThis = m.id === typingId;
              const shown = isTypingThis ? m.text.slice(0, typedChars) : m.text;
              return (
                <div key={m.id} ref={registerRow} className={`chat-row chat-row-${m.sender}`}>
                  {m.sender === 'assistant' && <span className="chat-avatar">🌾</span>}
                  <div className={`chat-bubble chat-bubble-${m.sender}`}>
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

// ---------------------------------------------------------------------------
// Comparison card — the "3x hierarchy, dual-encoded" moment. Rendered
// directly in the chat log as its own entry (see ChatMessage.sender ===
// 'comparison' above), not wrapped in the normal bubble styling.
// ---------------------------------------------------------------------------

function ComparisonCard({ data, t }: { data: ComparisonData; t: (typeof STRINGS)[UiLanguage] }) {
  if (data.mandis.length === 0) {
    return <div className="compare-empty">{t.noCompareData}</div>;
  }

  const [best, ...rest] = data.mandis;
  const bestStyle: CSSProperties = { borderColor: 'var(--harvest)' };

  return (
    <div className="compare-card-wrap">
      <div className="compare-best" style={bestStyle}>
        <div className="compare-best-badge">
          <span aria-hidden="true">👍😊</span> {t.bestChoice}
        </div>
        <div className="compare-best-mandi">{best.mandi}</div>
        <div className="compare-best-profit">
          {best.netProfit < 0 ? '\u2212' : ''}₹{Math.abs(best.netProfit).toLocaleString('en-IN')}
        </div>
        <div className="compare-best-sub">{t.youKeep}</div>
        <div className="compare-best-meta">
          {best.distanceKm > 0 ? `${best.distanceKm} ${t.kmAway} · ` : ''}
          {t.transportCost}: ₹{best.transportCost.toLocaleString('en-IN')}
        </div>
      </div>

      {rest.length > 0 && (
        <>
          <div className="compare-alt-label">{t.otherMandis}</div>
          <div className="compare-alt-row">
            {rest.map((m) => (
              <div
                key={m.mandi}
                className={`compare-alt-card${m.isLoss ? ' is-loss' : ''}`}
              >
                <div className="compare-alt-icon" aria-hidden="true">{m.isLoss ? '✋😟' : '📍'}</div>
                <div className="compare-alt-mandi">{m.mandi}</div>
                <div className="compare-alt-profit">
                  {m.netProfit < 0 ? '\u2212' : ''}₹{Math.abs(m.netProfit).toLocaleString('en-IN')}
                </div>
                {m.isLoss && <div className="compare-alt-warning">{t.lossNote}</div>}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="compare-footer">{t.comparedAcross.replace('{n}', String(data.mandis.length))}</div>
    </div>
  );
}
