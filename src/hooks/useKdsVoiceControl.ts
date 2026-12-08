import { useCallback, useEffect, useRef, useState } from 'react';
import type { Order } from '../domain/types';
import {
  appendKdsVoiceTranscript,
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
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type KdsVoiceFeedbackStatus = 'recognized' | 'processing' | 'success' | 'error';
type KdsVoiceUpdateResult = { success: true } | { success: false; error: string };

const VOICE_LANG_STORAGE_KEY = 'serveqr_kds_voice_lang';
const RECOGNITION_START_TIMEOUT_MS = 10000;

const TAMIL_STATUS_SPOKEN: Record<KdsVoiceTargetStatus, string> = {
  Accepted: 'அக்செப்ட்',
  Preparing: 'தயாராகிறது',
  Ready: 'ரெடி',
  Served: 'பரிமாறப்பட்டது',
  Cancelled: 'நிராகரிக்கப்பட்டது',
};

function getActionLabel(status: KdsVoiceTargetStatus): string {
  const labels: Record<KdsVoiceTargetStatus, string> = {
    Accepted: 'accept',
    Preparing: 'start preparing',
    Ready: 'mark ready',
    Served: 'mark served',
    Cancelled: 'reject',
  };
  return labels[status];
}

function getSuccessConfirmation(target: { displayId: string; nextStatus: KdsVoiceTargetStatus }): string {
  const messages: Record<KdsVoiceTargetStatus, string> = {
    Accepted: `${target.displayId} accepted.`,
    Preparing: `${target.displayId} moved to Preparing.`,
    Ready: `${target.displayId} marked ready.`,
    Served: `${target.displayId} marked served.`,
    Cancelled: `${target.displayId} rejected.`,
  };
  return messages[target.nextStatus];
}

function getBatchSuccessConfirmation(
  targets: ReadonlyArray<{ nextStatus: KdsVoiceTargetStatus }>
): string {
  const statuses = new Set(targets.map((target) => target.nextStatus));
  const status = targets[0]?.nextStatus;
  if (statuses.size !== 1 || !status) return `${targets.length} orders advanced successfully.`;
  const actions: Record<KdsVoiceTargetStatus, string> = {
    Accepted: 'accepted',
    Preparing: 'moved to Preparing',
    Ready: 'marked ready',
    Served: 'marked served',
    Cancelled: 'rejected',
  };
  return `${targets.length} orders ${actions[status]} successfully.`;
}

function getTargetReference(transcript: string): string | null {
  const normalized = normalizeVoiceTranscript(transcript);
  const orderMatch = normalized.match(/\b(?:order|sq)\s*(?:number|#|-)?\s*(\d{1,6})\b/);
  if (orderMatch) return `order:${orderMatch[1]}`;
  const tableMatch = normalized.match(/\btable\s*(?:number\s*)?(t?\s*-?\s*\d{1,2}[a-z]?)\b/i);
  return tableMatch ? `table:${tableMatch[1].replace(/\s+/g, '').toUpperCase()}` : null;
}

function getSpeechRecognitionCtor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

function speakConfirmation(text: string, lang: KdsVoiceLanguage, onDone: () => void): boolean {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    return false;
  }
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 1.05;
    utterance.pitch = 1;
    utterance.onend = onDone;
    utterance.onerror = onDone;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    onDone();
    return false;
  }
}

interface UseKdsVoiceControlOptions {
  orders: ReadonlyArray<Order>;
  getDisplayId: (order: Order) => string;
  onUpdateStatus: (
    orderId: string,
    nextStatus: KdsVoiceTargetStatus
  ) => Promise<KdsVoiceUpdateResult>;
}

export function useKdsVoiceControl({
  orders,
  getDisplayId,
  onUpdateStatus,
}: UseKdsVoiceControlOptions) {
  const isSupported = Boolean(getSpeechRecognitionCtor());
  const [isStarting, setIsStarting] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastHeard, setLastHeard] = useState<{
    status: KdsVoiceFeedbackStatus;
    text: string;
  } | null>(null);
  const heardTimerRef = useRef<number | null>(null);
  const voiceActiveTimerRef = useRef<number | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const commandTimerRef = useRef<number | null>(null);
  const startTimerRef = useRef<number | null>(null);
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
  const commandBufferRef = useRef<{ text: string; expiresAt: number } | null>(null);
  const inFlightRef = useRef(new Set<string>());
  const recentExecutionsRef = useRef(new Map<string, number>());
  const muteUntilRef = useRef<number>(0);
  const ordersRef = useRef(orders);
  const getDisplayIdRef = useRef(getDisplayId);
  const onUpdateStatusRef = useRef(onUpdateStatus);

  languageRef.current = language;
  ordersRef.current = orders;
  getDisplayIdRef.current = getDisplayId;
  onUpdateStatusRef.current = onUpdateStatus;

  const showFeedback = useCallback((status: KdsVoiceFeedbackStatus, text: string) => {
    setLastHeard({ status, text });
    if (heardTimerRef.current !== null) {
      window.clearTimeout(heardTimerRef.current);
      heardTimerRef.current = null;
    }
    if (status === 'recognized' || status === 'processing') return;
    heardTimerRef.current = window.setTimeout(() => {
      setLastHeard(null);
      heardTimerRef.current = null;
    }, 5000);
  }, []);

  const clearCommandBuffer = useCallback(() => {
    commandBufferRef.current = null;
    if (commandTimerRef.current !== null) {
      window.clearTimeout(commandTimerRef.current);
      commandTimerRef.current = null;
    }
  }, []);

  const clearStartTimer = useCallback(() => {
    if (startTimerRef.current !== null) {
      window.clearTimeout(startTimerRef.current);
      startTimerRef.current = null;
    }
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
    clearCommandBuffer();
    clearStartTimer();
    setIsStarting(false);
    setIsListening(false);
    setIsVoiceActive(false);
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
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
  }, [clearCommandBuffer, clearStartTimer]);

  const speak = useCallback((text: string, lang: KdsVoiceLanguage) => {
    muteUntilRef.current = Date.now() + Math.min(8000, Math.max(1800, text.length * 120));
    const started = speakConfirmation(text, lang, () => {
      muteUntilRef.current = 0;
    });
    if (!started) muteUntilRef.current = 0;
    return started;
  }, []);

  const executeParsedCommand = useCallback(
    async (
      parsed: Extract<ReturnType<typeof parseKdsVoiceCommand>, { matched: true }>,
      transcript: string
    ) => {
      const now = Date.now();
      for (const [recentKey, executedAt] of recentExecutionsRef.current) {
        if (now - executedAt > 10000) recentExecutionsRef.current.delete(recentKey);
      }

      if (
        parsed.targets.some((target) =>
          inFlightRef.current.has(`${target.order.id}:${target.nextStatus}`)
        )
      ) {
        showFeedback('processing', transcript);
        return;
      }

      const targets = parsed.targets.filter(
        (target) => !recentExecutionsRef.current.has(`${target.order.id}:${target.nextStatus}`)
      );
      if (targets.length === 0) {
        showFeedback('recognized', transcript);
        return;
      }

      const keys = targets.map((target) => `${target.order.id}:${target.nextStatus}`);
      keys.forEach((key) => inFlightRef.current.add(key));
      setIsProcessing(true);
      showFeedback('processing', transcript);
      try {
        const successful: typeof targets = [];
        const failures: Array<{ displayId: string; error: string; nextStatus: KdsVoiceTargetStatus }> = [];
        for (const target of targets) {
          try {
            const result = await onUpdateStatusRef.current(target.order.id, target.nextStatus);
            if (!result.success) {
              failures.push({ displayId: target.displayId, error: result.error, nextStatus: target.nextStatus });
              continue;
            }
            successful.push(target);
            recentExecutionsRef.current.set(
              `${target.order.id}:${target.nextStatus}`,
              Date.now()
            );
          } catch (error) {
            failures.push({
              displayId: target.displayId,
              error:
                error instanceof Error ? error.message : 'The order update failed. Please try again.',
              nextStatus: target.nextStatus,
            });
          }
        }

        if (failures.length > 0) {
          const failureSummary =
            failures.length === 1
              ? `Unable to ${getActionLabel(failures[0].nextStatus)} ${failures[0].displayId}. Please try again. ${failures[0].error}`
              : `Unable to update ${failures.map((failure) => failure.displayId).join(', ')}. Please check the KDS.`;
          const feedbackMessage =
            successful.length > 0
              ? `${successful.length} of ${targets.length} orders updated. ${failureSummary}`
              : failureSummary;
          const spokenMessage =
            successful.length > 0
              ? `${successful.length} orders updated. Some orders could not be updated. Please check the KDS.`
              : `Unable to update ${failures.map((failure) => failure.displayId).join(', ')}. Please try again.`;
          showFeedback('error', feedbackMessage);
          speak(spokenMessage, languageRef.current);
          return;
        }

        const confirmation =
          successful.length === 1
            ? getSuccessConfirmation(successful[0])
            : getBatchSuccessConfirmation(successful);
        showFeedback('success', confirmation);
        const spoken =
          languageRef.current === 'ta-IN' && successful.length === 1
            ? `${successful[0].displayId} ${TAMIL_STATUS_SPOKEN[successful[0].nextStatus]}`
            : confirmation;
        speak(spoken, languageRef.current);
      } finally {
        keys.forEach((key) => inFlightRef.current.delete(key));
        setIsProcessing(false);
      }
    },
    [showFeedback, speak]
  );

  const startListeningWithLang = useCallback(
    (langToUse: KdsVoiceLanguage) => {
      const Ctor = getSpeechRecognitionCtor();
      if (!Ctor) {
        shouldListenRef.current = false;
        setIsStarting(false);
        setIsListening(false);
        showFeedback('error', 'Microphone unavailable.');
        return;
      }
      if (recognitionRef.current) return;

      const isMobileDevice =
        typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
      let recognition: SpeechRecognitionLike;
      try {
        recognition = new Ctor();
      } catch {
        shouldListenRef.current = false;
        setIsStarting(false);
        setIsListening(false);
        clearCommandBuffer();
        showFeedback('error', 'Microphone unavailable.');
        return;
      }
      recognition.continuous = !isMobileDevice;
      recognition.interimResults = true;
      recognition.maxAlternatives = 3;
      recognition.lang = langToUse;

      recognition.onstart = () => {
        if (recognitionRef.current !== recognition) return;
        clearStartTimer();
        setIsStarting(false);
        setIsListening(true);
      };

      recognition.onresult = (event) => {
        if (recognitionRef.current !== recognition || !shouldListenRef.current) return;
        if (Date.now() < muteUntilRef.current) return;
        triggerVoiceActive();
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (!result || !result.isFinal) continue;

          const alternatives = Array.from({ length: result.length }, (_, index) =>
            result[index]?.transcript?.trim() ?? ''
          ).filter(Boolean);
          if (alternatives.length === 0) continue;

          const now = Date.now();
          const previous =
            commandBufferRef.current && commandBufferRef.current.expiresAt > now
              ? commandBufferRef.current.text
              : '';
          const transcripts = alternatives.map((text) => appendKdsVoiceTranscript(previous, text));
          const parsedVariants = transcripts.map((transcript) =>
            parseKdsVoiceCommand(transcript, ordersRef.current, getDisplayIdRef.current)
          );
          console.debug('[KDS Voice]', {
            lang: languageRef.current,
            alternatives,
            results: parsedVariants.map((p) => (p.matched ? { matched: true, nextStatus: p.nextStatus } : p)),
          });
          const matchedVariants = parsedVariants.filter(
            (parsed): parsed is Extract<typeof parsed, { matched: true }> => parsed.matched
          );
          const matchedByTargets = new Map(
            matchedVariants.map((parsed) => [
              parsed.targets
                .map((target) => `${target.order.id}:${target.nextStatus}`)
                .sort()
                .join('|'),
              parsed,
            ])
          );
          if (matchedByTargets.size > 1) {
            clearCommandBuffer();
            showFeedback('error', 'Command unclear — please repeat.');
            continue;
          }
          const matched = matchedByTargets.values().next().value as
            | (typeof matchedVariants)[number]
            | undefined;
          if (matched) {
            clearCommandBuffer();
            void executeParsedCommand(matched, transcripts[0]);
            continue;
          }

          const transcript = transcripts[0];
          const parsed = parsedVariants[0];
          if (
            parsed &&
            !parsed.matched &&
            (parsed.reason === 'no_action' || parsed.reason === 'no_target')
          ) {
            const normalized = normalizeVoiceTranscript(transcript);
            const isCommandFragment =
              detectKdsVoiceAction(normalized) !== null ||
              /\b(order|sq|table)\b|\d/.test(normalized);
            if (isCommandFragment) {
              commandBufferRef.current = { text: transcript, expiresAt: now + 2800 };
              showFeedback('recognized', transcript);
              if (commandTimerRef.current !== null) {
                window.clearTimeout(commandTimerRef.current);
              }
              commandTimerRef.current = window.setTimeout(() => {
                commandTimerRef.current = null;
                commandBufferRef.current = null;
                showFeedback('error', 'Command unclear — please repeat.');
              }, 2800);
              continue;
            }
          }

          clearCommandBuffer();
          const errorMessage =
            parsedVariants.find((variant) => !variant.matched)?.message ??
            'Command unclear — please repeat.';
          showFeedback('error', errorMessage);
        }
      };

      recognition.onerror = (event) => {
        if (recognitionRef.current !== recognition) return;
        if (event.error === 'aborted' && !shouldListenRef.current) return;
        clearStartTimer();
        if (event.error === 'no-speech') {
          return;
        }

        shouldListenRef.current = false;
        setIsStarting(false);
        setIsListening(false);
        clearCommandBuffer();
        const messages: Record<string, string> = {
          'not-allowed': 'Microphone permission denied.',
          'service-not-allowed': 'Microphone permission denied.',
          'audio-capture': 'Microphone unavailable.',
          network: 'Microphone unavailable. Check your connection.',
        };
        const message = messages[event.error] ?? 'Microphone unavailable.';
        showFeedback('error', message);
      };

      recognition.onend = () => {
        if (recognitionRef.current !== recognition) return;
        clearStartTimer();
        recognitionRef.current = null;
        if (!shouldListenRef.current) {
          setIsStarting(false);
          setIsListening(false);
          return;
        }

        setIsStarting(true);
        setIsListening(false);
        restartTimerRef.current = window.setTimeout(() => {
          restartTimerRef.current = null;
          if (!shouldListenRef.current) return;
          startListeningWithLang(languageRef.current);
        }, 250);
      };

      try {
        setIsStarting(true);
        setIsListening(false);
        shouldListenRef.current = true;
        recognitionRef.current = recognition;
        startTimerRef.current = window.setTimeout(() => {
          if (recognitionRef.current !== recognition || !shouldListenRef.current) return;
          shouldListenRef.current = false;
          recognitionRef.current = null;
          setIsStarting(false);
          setIsListening(false);
          clearCommandBuffer();
          const message = 'Microphone unavailable. Check permission and try again.';
          showFeedback('error', message);
          try {
            recognition.stop();
          } catch {
            // The browser may already have stopped the recognition session.
          }
        }, RECOGNITION_START_TIMEOUT_MS);
        recognition.start();
      } catch {
        shouldListenRef.current = false;
        clearStartTimer();
        setIsStarting(false);
        setIsListening(false);
        recognitionRef.current = null;
        showFeedback(
          'error',
          'Could not start voice recognition. Check microphone permission and use HTTPS or localhost.'
        );
      }
    },
    [
      clearCommandBuffer,
      clearStartTimer,
      executeParsedCommand,
      showFeedback,
      speak,
      triggerVoiceActive,
    ]
  );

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
    if (shouldListenRef.current) {
      stopListening();
    } else {
      startListeningWithLang(languageRef.current);
    }
  }, [startListeningWithLang, stopListening]);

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
      if (heardTimerRef.current !== null) {
        window.clearTimeout(heardTimerRef.current);
      }
      if (restartTimerRef.current !== null) {
        window.clearTimeout(restartTimerRef.current);
      }
      if (commandTimerRef.current !== null) {
        window.clearTimeout(commandTimerRef.current);
      }
      clearStartTimer();
    };
  }, [clearStartTimer]);

  return {
    isSupported,
    isStarting,
    isListening,
    isVoiceActive,
    isProcessing,
    lastHeard,
    language,
    setLanguage,
    toggleListening,
  };
}
