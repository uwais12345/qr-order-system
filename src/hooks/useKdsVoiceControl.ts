import { useCallback, useEffect, useRef, useState } from 'react';
import type { Order } from '../domain/types';
import {
  detectKdsVoiceAction,
  normalizeVoiceTranscript,
  parseKdsVoiceCommand,
  type KdsVoiceLanguage,
  type KdsVoiceTargetStatus,
} from '../domain/kdsVoiceCommands';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

const VOICE_LANG_STORAGE_KEY = 'serveqr_kds_voice_lang';

const TAMIL_STATUS_SPOKEN: Record<KdsVoiceTargetStatus, string> = {
  Accepted: 'அக்செப்ட்',
  Preparing: 'தயாராகிறது',
  Ready: 'ரெடி',
  Served: 'பரிமாறப்பட்டது',
};

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function speakConfirmation(text: string, lang: KdsVoiceLanguage): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.05;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors
  }
}

interface UseKdsVoiceControlOptions {
  orders: ReadonlyArray<Order>;
  getDisplayId: (order: Order) => string;
  onUpdateStatus: (orderId: string, nextStatus: KdsVoiceTargetStatus) => void;
}

export function useKdsVoiceControl({
  orders,
  getDisplayId,
  onUpdateStatus,
}: UseKdsVoiceControlOptions) {
  const isSupported = Boolean(getSpeechRecognitionCtor());
  const [isListening, setIsListening] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [lastHeard, setLastHeard] = useState<{ ok: boolean; text: string } | null>(null);
  const heardTimerRef = useRef<number | null>(null);
  const voiceActiveTimerRef = useRef<number | null>(null);
  const [language, setLanguageState] = useState<KdsVoiceLanguage>(() => {
    try {
      const saved = localStorage.getItem(VOICE_LANG_STORAGE_KEY);
      return saved === 'ta-IN' ? 'ta-IN' : 'en-IN';
    } catch {
      return 'en-IN';
    }
  });

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldListenRef = useRef(false);
  const languageRef = useRef<KdsVoiceLanguage>(language);
  const pendingActionRef = useRef<{ action: string; expiresAt: number } | null>(null);
  const lastExecutedRef = useRef<{ key: string; at: number } | null>(null);
  const muteUntilRef = useRef<number>(0);
  const ordersRef = useRef(orders);
  const getDisplayIdRef = useRef(getDisplayId);
  const onUpdateStatusRef = useRef(onUpdateStatus);

  languageRef.current = language;
  ordersRef.current = orders;
  getDisplayIdRef.current = getDisplayId;
  onUpdateStatusRef.current = onUpdateStatus;

  const showHeard = useCallback((ok: boolean, text: string) => {
    setLastHeard({ ok, text });
    if (heardTimerRef.current !== null) {
      window.clearTimeout(heardTimerRef.current);
    }
    heardTimerRef.current = window.setTimeout(() => {
      setLastHeard(null);
      heardTimerRef.current = null;
    }, 2800);
  }, []);

  const triggerVoiceActive = useCallback(() => {
    setIsVoiceActive(true);
    if (voiceActiveTimerRef.current !== null) {
      window.clearTimeout(voiceActiveTimerRef.current);
    }
    voiceActiveTimerRef.current = window.setTimeout(() => {
      setIsVoiceActive(false);
      voiceActiveTimerRef.current = null;
    }, 2200);
  }, []);

  const stopListening = useCallback(() => {
    shouldListenRef.current = false;
    pendingActionRef.current = null;
    setIsListening(false);
    setIsVoiceActive(false);
    if (voiceActiveTimerRef.current !== null) {
      window.clearTimeout(voiceActiveTimerRef.current);
      voiceActiveTimerRef.current = null;
    }
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    recognitionRef.current = null;
  }, []);

  const startListeningWithLang = useCallback((langToUse: KdsVoiceLanguage) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) return;
    if (shouldListenRef.current && recognitionRef.current) return;

    const recognition = new Ctor();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 3;
    recognition.lang = langToUse;

    recognition.onresult = (event) => {
      if (Date.now() < muteUntilRef.current) return;
      triggerVoiceActive();
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        if (!result) continue;

        let executed = false;
        const now = Date.now();
        const pending =
          pendingActionRef.current && pendingActionRef.current.expiresAt > now
            ? pendingActionRef.current.action
            : null;

        for (let altIdx = 0; altIdx < result.length; altIdx += 1) {
          const rawTranscript = result[altIdx]?.transcript?.trim() ?? '';
          if (!rawTranscript) continue;

          const candidate = pending ? `${pending} ${rawTranscript}` : rawTranscript;
          const parsed = parseKdsVoiceCommand(
            candidate,
            ordersRef.current,
            getDisplayIdRef.current
          );

          if (parsed.matched) {
            const execKey = `${parsed.order.id}:${parsed.nextStatus}`;
            if (
              lastExecutedRef.current &&
              lastExecutedRef.current.key === execKey &&
              now - lastExecutedRef.current.at < 1800
            ) {
              executed = true;
              break;
            }
            lastExecutedRef.current = { key: execKey, at: now };
            pendingActionRef.current = null;
            onUpdateStatusRef.current(parsed.order.id, parsed.nextStatus);
            showHeard(true, `${parsed.displayId} → ${parsed.nextStatus}`);
            const activeLang = languageRef.current;
            const spoken =
              activeLang === 'ta-IN'
                ? `${parsed.displayId} ${TAMIL_STATUS_SPOKEN[parsed.nextStatus]}`
                : `${parsed.displayId} ${parsed.nextStatus}`;
            muteUntilRef.current = Date.now() + 900;
            speakConfirmation(spoken, activeLang);
            executed = true;
            break;
          }
        }

        if (!executed && result.isFinal) {
          const rawPrimary = result[0]?.transcript?.trim() ?? '';
          const primary = normalizeVoiceTranscript(rawPrimary);
          const soloAction = detectKdsVoiceAction(primary);
          if (soloAction) {
            pendingActionRef.current = {
              action: soloAction === 'NEXT' ? 'next' : soloAction.toLowerCase(),
              expiresAt: now + 3500,
            };
          } else if (rawPrimary) {
            showHeard(false, `"${rawPrimary}"`);
          }
        }
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        shouldListenRef.current = false;
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      recognitionRef.current = null;
      if (!shouldListenRef.current) return;
      // Create a fresh SpeechRecognition instance on restart so Chrome never stalls silently
      window.setTimeout(() => {
        if (!shouldListenRef.current) return;
        startListeningWithLang(languageRef.current);
      }, 60);
    };

    try {
      shouldListenRef.current = true;
      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch {
      shouldListenRef.current = false;
      setIsListening(false);
    }
  }, []);

  const setLanguage = useCallback(
    (nextLang: KdsVoiceLanguage) => {
      setLanguageState(nextLang);
      languageRef.current = nextLang;
      try {
        localStorage.setItem(VOICE_LANG_STORAGE_KEY, nextLang);
      } catch {
        // Ignore storage errors
      }
      if (shouldListenRef.current) {
        stopListening();
        window.setTimeout(() => {
          startListeningWithLang(nextLang);
        }, 180);
      }
    },
    [startListeningWithLang, stopListening]
  );

  const toggleListening = useCallback(() => {
    if (isListening) {
      stopListening();
    } else {
      startListeningWithLang(languageRef.current);
    }
  }, [isListening, startListeningWithLang, stopListening]);

  useEffect(() => {
    return () => {
      shouldListenRef.current = false;
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
      if (voiceActiveTimerRef.current !== null) {
        window.clearTimeout(voiceActiveTimerRef.current);
      }
    };
  }, []);

  return {
    isSupported,
    isListening,
    isVoiceActive,
    lastHeard,
    language,
    setLanguage,
    toggleListening,
  };
}
