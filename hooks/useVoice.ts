'use client';

/**
 * AgriChart AI — voice I/O hook.
 * Zero-dependency React hook wrapping the Web Speech API:
 *   - Speech input  : window.SpeechRecognition / webkitSpeechRecognition
 *   - Speech output : window.speechSynthesis
 * Targeted at regional Indian languages for the advisory layer
 * (types/agri.ts -> MarketAdvisory.spokenAdvice is the intended TTS input).
 *
 * Hard contract (mirrors lib/marketData.ts): this hook NEVER throws.
 * Permission denials, missing browser support, and mid-call failures are
 * swallowed into state resets so UI components can render unconditionally.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

// ---------------------------------------------------------------------------
// Supported languages
// ---------------------------------------------------------------------------

export const VOICE_LANGUAGES = ['hi-IN', 'te-IN', 'ta-IN', 'mr-IN', 'en-IN'] as const;

export type VoiceLanguageCode = (typeof VOICE_LANGUAGES)[number];

// ---------------------------------------------------------------------------
// Minimal Web Speech API typings (TS lib.dom ships SpeechSynthesis but not
// the webkit-prefixed SpeechRecognition family, so we declare what we use).
// ---------------------------------------------------------------------------

interface SpeechRecognitionResultItem {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionResultItem;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string; // e.g. 'not-allowed', 'no-speech', 'network'
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as SpeechRecognitionCtor) : null;
}

function isLanguageCode(code: string): code is VoiceLanguageCode {
  return (VOICE_LANGUAGES as readonly string[]).includes(code);
}

// ---------------------------------------------------------------------------
// Debug logging — prefixed and consistent so it's easy to filter/grep in
// devtools when diagnosing "voice isn't working" reports.
// ---------------------------------------------------------------------------

const LOG_PREFIX = '[useVoice]';

function log(...args: unknown[]) {
  // eslint-disable-next-line no-console
  console.log(LOG_PREFIX, ...args);
}

function logWarn(...args: unknown[]) {
  // eslint-disable-next-line no-console
  console.warn(LOG_PREFIX, ...args);
}

function logError(...args: unknown[]) {
  // eslint-disable-next-line no-console
  console.error(LOG_PREFIX, ...args);
}

/**
 * Every SpeechRecognition error code we've actually seen fire, mapped to a
 * message worth showing a developer (and, trimmed down, a user). Chrome's
 * recognizer sends audio to Google's servers for processing — it is NOT
 * on-device — so 'network' specifically means "the browser couldn't reach
 * that speech backend," not "your app's server is down."
 */
const ERROR_MESSAGES: Record<string, string> = {
  'no-speech': 'No speech detected — the mic was open but heard nothing before timing out.',
  'audio-capture': 'No microphone found, or the OS/browser blocked access to it.',
  'not-allowed': 'Microphone permission was denied. Check the site permission icon in the address bar.',
  'service-not-allowed': "The browser's speech recognition service refused this request.",
  network:
    "Network error from the browser's speech backend. Chrome's SpeechRecognition sends audio to " +
    'Google servers for processing — it needs real internet access, not just a reachable localhost.',
  aborted: 'Recognition was aborted (e.g. a new session started before this one finished).',
};

function describeSpeechError(code: string): string {
  return ERROR_MESSAGES[code] ?? `Unrecognized speech error code: "${code}".`;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export interface UseVoice {
  /** True while the microphone is actively capturing speech. */
  isListening: boolean;
  /** Latest recognized text (interim results included, replaced each session). */
  transcript: string;
  /** True while an utterance is playing through speechSynthesis. */
  isSpeaking: boolean;
  /** False on SSR, unsupported browsers, and non-secure contexts. */
  supported: boolean;
  /**
   * Human-readable description of the most recent recognition error, or
   * null if the last session ended cleanly. Cleared at the start of each
   * new `startListening` call. See ERROR_MESSAGES for the full code list
   * this can describe (no-speech / audio-capture / not-allowed /
   * service-not-allowed / network / aborted).
   */
  error: string | null;
  /** Begin capturing speech. No-op (never throws) when unsupported/denied. */
  startListening: (languageCode: VoiceLanguageCode) => void;
  /** Stop the current capture session early (recognition still fires onend). */
  stopListening: () => void;
  /** Speak text aloud; any ongoing utterance is cancelled first. */
  speak: (text: string, languageCode: VoiceLanguageCode) => void;
  /** Cancel any in-flight speech playback. */
  stopSpeaking: () => void;
}

export function useVoice(): UseVoice {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [supported, setSupported] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Detect support client-side only, warm up the voice list (Chrome populates
  // getVoices() asynchronously), and release mic/speech on unmount.
  //
  // Explicit `typeof window !== 'undefined'` guard: this effect body never
  // runs during SSR/build (effects don't run on the server at all), but the
  // guard is kept anyway so this function reads correctly in isolation and
  // survives being copy-pasted somewhere that isn't as safe.
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const recognitionAvailable = getRecognitionCtor() !== null;
    const synthesisAvailable = 'speechSynthesis' in window;
    setSupported(recognitionAvailable && synthesisAvailable);
    log('support check —', {
      recognitionAvailable,
      synthesisAvailable,
      ctor: recognitionAvailable
        ? (window as unknown as Record<string, unknown>).SpeechRecognition
          ? 'window.SpeechRecognition'
          : 'window.webkitSpeechRecognition'
        : 'none',
    });
    if (!recognitionAvailable) {
      logWarn(
        'SpeechRecognition is not available in this browser — voice input will stay disabled. ' +
          'Chrome/Edge on desktop and Android support it; Firefox and Safari historically do not.',
      );
    }

    const warmVoices = () => window.speechSynthesis.getVoices();
    if (synthesisAvailable) {
      warmVoices();
      window.speechSynthesis.addEventListener('voiceschanged', warmVoices);
    }

    return () => {
      if (synthesisAvailable) {
        window.speechSynthesis.removeEventListener('voiceschanged', warmVoices);
        window.speechSynthesis.cancel();
      }
      try {
        recognitionRef.current?.abort();
      } catch {
        // abort() on a stopped recognizer can throw in some engines — ignore.
      }
      recognitionRef.current = null;
    };
  }, []);

  const startListening = useCallback((languageCode: VoiceLanguageCode) => {
    if (typeof window === 'undefined') return; // guard, mirrors the effect above
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      logWarn('startListening called but no SpeechRecognition constructor is available — ignoring.');
      return;
    }
    const lang = isLanguageCode(languageCode) ? languageCode : 'en-IN';
    log('startListening —', { requested: languageCode, resolved: lang });

    try {
      // Abort any stale session before starting a new one.
      recognitionRef.current?.abort();

      const recognition = new Ctor();
      recognitionRef.current = recognition;
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        log('onstart — mic is open, listening in', lang);
        setTranscript('');
        setError(null);
        setIsListening(true);
      };
      recognition.onresult = (event) => {
        let text = '';
        let finalCount = 0;
        for (let i = 0; i < event.results.length; i += 1) {
          text += event.results[i][0].transcript;
          if (event.results[i].isFinal) finalCount += 1;
        }
        log('onresult —', { text, resultCount: event.results.length, finalCount });
        setTranscript(text);
      };
      // Fires for mic-permission denial ('not-allowed'), silence
      // ('no-speech'), offline engines ('network'), etc. Never rethrow —
      // this hook's hard contract is that it never throws upward — but do
      // log every field of the event and surface a description via `error`
      // so a caller (or a developer with devtools open) can actually tell
      // what happened instead of just seeing listening silently stop.
      recognition.onerror = (event) => {
        const description = describeSpeechError(event.error);
        if (event.error === 'network') {
          logWarn(
            `onerror("network") — ${description}`,
          );
        } else if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          logError(`onerror("${event.error}") — ${description}`, event);
        } else {
          log(`onerror("${event.error}") —`, description, event);
        }
        setError(description);
        setIsListening(false);
      };
      recognition.onend = () => {
        log('onend — recognition session closed');
        setIsListening(false);
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
      };

      recognition.start();
      log('recognition.start() called successfully');
    } catch (err) {
      // start() throws if called twice synchronously on some engines.
      logError('recognition.start() threw synchronously —', err);
      setError(err instanceof Error ? err.message : 'Failed to start speech recognition.');
      setIsListening(false);
    }
  }, []);

  const stopListening = useCallback(() => {
    log('stopListening — user requested early stop');
    try {
      recognitionRef.current?.stop();
    } catch (err) {
      // ignore — stop() on an idle recognizer is engine-dependent
      log('stopListening — stop() threw on an already-idle recognizer (harmless):', err);
    }
  }, []);

  const speak = useCallback((text: string, languageCode: VoiceLanguageCode) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    const lang = isLanguageCode(languageCode) ? languageCode : 'en-IN';

    try {
      // Auto-cancel ongoing speech before starting a new utterance.
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(trimmed);
      utterance.lang = lang;
      utterance.rate = 0.95; // slightly slower reads better for rural listeners
      utterance.pitch = 1;
      utterance.volume = 1;

      // Prefer an exact regional voice, then any voice sharing the base
      // language (e.g. 'hi'), else let the engine pick its default.
      const voices = window.speechSynthesis.getVoices();
      const base = lang.split('-')[0];
      const voice =
        voices.find((v) => v.lang === lang) ??
        voices.find((v) => v.lang.replace('_', '-').startsWith(base));
      if (voice) utterance.voice = voice;

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
    setIsSpeaking(false);
  }, []);

  return {
    isListening,
    transcript,
    isSpeaking,
    supported,
    error,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
