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
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Detect support client-side only, warm up the voice list (Chrome populates
  // getVoices() asynchronously), and release mic/speech on unmount.
  useEffect(() => {
    const recognitionAvailable = getRecognitionCtor() !== null;
    const synthesisAvailable =
      typeof window !== 'undefined' && 'speechSynthesis' in window;
    setSupported(recognitionAvailable && synthesisAvailable);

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
    const Ctor = getRecognitionCtor();
    if (!Ctor) return;
    const lang = isLanguageCode(languageCode) ? languageCode : 'en-IN';

    try {
      // Abort any stale session before starting a new one.
      recognitionRef.current?.abort();

      const recognition = new Ctor();
      recognitionRef.current = recognition;
      recognition.lang = lang;
      recognition.continuous = false;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setTranscript('');
        setIsListening(true);
      };
      recognition.onresult = (event) => {
        let text = '';
        for (let i = 0; i < event.results.length; i += 1) {
          text += event.results[i][0].transcript;
        }
        setTranscript(text);
      };
      // Fires for mic-permission denial ('not-allowed'), silence
      // ('no-speech'), offline engines ('network'), etc. Never rethrow.
      recognition.onerror = () => {
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
        if (recognitionRef.current === recognition) {
          recognitionRef.current = null;
        }
      };

      recognition.start();
    } catch {
      // start() throws if called twice synchronously on some engines.
      setIsListening(false);
    }
  }, []);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore — stop() on an idle recognizer is engine-dependent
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
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
