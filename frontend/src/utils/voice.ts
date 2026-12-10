import { useCallback, useEffect, useRef, useState } from "react";

export type VoiceLanguage = "en-US" | "te-IN";

export type VoiceStatus =
  | "idle"
  | "listening"
  | "recognized"
  | "error"
  | "unsupported";

export const DEFAULT_SILENCE_TIMEOUT_MS = 2800;
export const DEFAULT_INITIAL_SILENCE_TIMEOUT_MS = 16000;
const MAX_TRANSIENT_RESTARTS = 8;

export function joinTranscriptSegments(...segments: string[]): string {
  return segments
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 0)
    .join(" ")
    .trim();
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstance;

function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === "undefined") {
    return null;
  }
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof SpeechSynthesisUtterance !== "undefined"
  );
}

export function mapSpeechErrorToMessage(errorCode: string): string {
  switch (errorCode) {
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone permission was denied. Allow microphone access in browser settings or type your request.";
    case "no-speech":
      return "No speech was detected. Please click the microphone and try speaking again.";
    case "audio-capture":
      return "No microphone device was found on this device.";
    case "network":
      return "Speech recognition encountered a network issue. You can type your request instead.";
    case "aborted":
      return "Voice capture stopped.";
    default:
      return "Could not recognize speech. Please try again or type your query.";
  }
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synthesis cancel errors
  }
}

export function buildConciseSpokenSummary(
  reply: string,
  options?: {
    booksCount?: number;
    topBookTitle?: string;
  }
): string {
  const plain = reply
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();

  if (!plain) return "";

  if (options?.booksCount && options.booksCount > 3 && options.topBookTitle) {
    const firstSentence = plain.split(/[.!\n]/)[0]?.trim() ?? "";
    return `${firstSentence}. Top result is ${options.topBookTitle}. All ${options.booksCount} matching books are shown on screen.`;
  }

  if (plain.length <= 240) {
    return plain;
  }

  const sentences = plain.split(/(?<=[.!?])\s+/).slice(0, 2);
  const summary = sentences.join(" ").trim();
  return summary.length > 260 ? `${summary.slice(0, 257)}...` : summary;
}

export function speakText(
  text: string,
  language: "en" | "te",
  callbacks?: {
    onStart?: () => void;
    onEnd?: () => void;
    onError?: () => void;
  }
): boolean {
  if (!isSpeechSynthesisSupported() || !text.trim()) {
    return false;
  }

  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const targetLang = language === "te" ? "te-IN" : "en-US";
    utterance.lang = targetLang;
    utterance.rate = 1.0;

    const voices = window.speechSynthesis.getVoices();
    const preferredVoice =
      voices.find((v) => v.lang.toLowerCase().startsWith(language)) ??
      (language === "en"
        ? voices.find((v) => v.lang.toLowerCase().startsWith("en"))
        : undefined);
    if (preferredVoice) {
      utterance.voice = preferredVoice;
    }

    utterance.onstart = () => callbacks?.onStart?.();
    utterance.onend = () => callbacks?.onEnd?.();
    utterance.onerror = () => callbacks?.onError?.();

    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    callbacks?.onError?.();
    return false;
  }
}

export interface UseVoiceRecognitionOptions {
  language: VoiceLanguage;
  silenceTimeoutMs?: number;
  initialSilenceTimeoutMs?: number;
  onTranscript: (text: string, isFinal: boolean) => void;
  onAutoSubmit?: (finalText: string) => void;
  onCancel?: () => void;
}

export function useVoiceRecognition(options: UseVoiceRecognitionOptions) {
  const [supported] = useState<boolean>(() => isSpeechRecognitionSupported());
  const [status, setStatus] = useState<VoiceStatus>(() =>
    isSpeechRecognitionSupported() ? "idle" : "unsupported"
  );
  const [interimText, setInterimText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const isActiveSessionRef = useRef(false);
  const finishingRef = useRef(false);
  const cancelledRef = useRef(false);
  const submittedRef = useRef(false);

  const accumulatedBaseRef = useRef("");
  const instanceFinalRef = useRef("");
  const instanceInterimRef = useRef("");
  const transientRestartCountRef = useRef(0);

  const silenceTimerRef = useRef<number | null>(null);
  const initialTimerRef = useRef<number | null>(null);
  const flushTimerRef = useRef<number | null>(null);

  const languageRef = useRef(options.language);
  languageRef.current = options.language;
  const silenceMsRef = useRef(
    options.silenceTimeoutMs ?? DEFAULT_SILENCE_TIMEOUT_MS
  );
  silenceMsRef.current = options.silenceTimeoutMs ?? DEFAULT_SILENCE_TIMEOUT_MS;
  const initialSilenceMsRef = useRef(
    options.initialSilenceTimeoutMs ?? DEFAULT_INITIAL_SILENCE_TIMEOUT_MS
  );
  initialSilenceMsRef.current =
    options.initialSilenceTimeoutMs ?? DEFAULT_INITIAL_SILENCE_TIMEOUT_MS;

  const onTranscriptRef = useRef(options.onTranscript);
  onTranscriptRef.current = options.onTranscript;
  const onAutoSubmitRef = useRef(options.onAutoSubmit);
  onAutoSubmitRef.current = options.onAutoSubmit;
  const onCancelRef = useRef(options.onCancel);
  onCancelRef.current = options.onCancel;

  const clearTimers = useCallback(() => {
    if (typeof window === "undefined") return;
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (initialTimerRef.current !== null) {
      window.clearTimeout(initialTimerRef.current);
      initialTimerRef.current = null;
    }
    if (flushTimerRef.current !== null) {
      window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = null;
    }
  }, []);

  const finalizeAndSubmit = useCallback(() => {
    clearTimers();
    isActiveSessionRef.current = false;
    finishingRef.current = false;

    if (cancelledRef.current || submittedRef.current) {
      return;
    }

    const finalText = joinTranscriptSegments(
      accumulatedBaseRef.current,
      instanceFinalRef.current,
      instanceInterimRef.current
    );

    accumulatedBaseRef.current = finalText;
    instanceFinalRef.current = "";
    instanceInterimRef.current = "";
    setInterimText(finalText);

    if (!finalText) {
      setStatus("idle");
      return;
    }

    submittedRef.current = true;
    onTranscriptRef.current(finalText, true);
    setStatus("recognized");
    onAutoSubmitRef.current?.(finalText);
  }, [clearTimers]);

  const finishListening = useCallback(() => {
    if (!isActiveSessionRef.current && !recognitionRef.current) {
      return;
    }
    clearTimers();
    cancelledRef.current = false;
    isActiveSessionRef.current = false;
    finishingRef.current = true;

    const currentRec = recognitionRef.current;
    if (!currentRec) {
      finalizeAndSubmit();
      return;
    }

    try {
      currentRec.stop();
    } catch {
      finalizeAndSubmit();
      return;
    }

    if (typeof window !== "undefined") {
      flushTimerRef.current = window.setTimeout(() => {
        flushTimerRef.current = null;
        if (recognitionRef.current === currentRec) {
          recognitionRef.current = null;
        }
        finalizeAndSubmit();
      }, 380);
    }
  }, [clearTimers, finalizeAndSubmit]);

  const stopWithoutSubmit = useCallback(() => {
    clearTimers();
    isActiveSessionRef.current = false;
    finishingRef.current = false;
    cancelledRef.current = true;
    submittedRef.current = true;
    setInterimText("");
    setStatus("idle");
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore abort errors
    }
    recognitionRef.current = null;
  }, [clearTimers]);

  const cancelListening = useCallback(() => {
    clearTimers();
    isActiveSessionRef.current = false;
    finishingRef.current = false;
    cancelledRef.current = true;
    submittedRef.current = true;
    accumulatedBaseRef.current = "";
    instanceFinalRef.current = "";
    instanceInterimRef.current = "";
    setInterimText("");
    setErrorMessage(null);
    setStatus("idle");
    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore abort error
    }
    recognitionRef.current = null;
    onCancelRef.current?.();
  }, [clearTimers]);

  const scheduleSilenceFinish = useCallback(() => {
    if (typeof window === "undefined") return;
    if (silenceTimerRef.current !== null) {
      window.clearTimeout(silenceTimerRef.current);
    }
    silenceTimerRef.current = window.setTimeout(() => {
      silenceTimerRef.current = null;
      if (isActiveSessionRef.current && !cancelledRef.current) {
        finishListening();
      }
    }, silenceMsRef.current);
  }, [finishListening]);

  const launchRecognitionInstance = useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      isActiveSessionRef.current = false;
      setStatus("unsupported");
      setErrorMessage(
        "Voice recognition is not supported in this browser. Please type your query instead."
      );
      return;
    }

    const recognition = new RecognitionCtor();
    recognition.lang = languageRef.current;
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      if (cancelledRef.current) return;
      setStatus("listening");
    };

    recognition.onresult = (event) => {
      if (cancelledRef.current || submittedRef.current) return;

      if (initialTimerRef.current !== null && typeof window !== "undefined") {
        window.clearTimeout(initialTimerRef.current);
        initialTimerRef.current = null;
      }

      let instanceFinal = "";
      let instanceInterim = "";
      for (let i = 0; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript ?? "";
        if (!piece) continue;
        if (res.isFinal) {
          instanceFinal = joinTranscriptSegments(instanceFinal, piece);
        } else {
          instanceInterim = joinTranscriptSegments(instanceInterim, piece);
        }
      }

      instanceFinalRef.current = instanceFinal;
      instanceInterimRef.current = instanceInterim;

      const combined = joinTranscriptSegments(
        accumulatedBaseRef.current,
        instanceFinal,
        instanceInterim
      );
      setInterimText(combined);

      if (combined.length > 0) {
        onTranscriptRef.current(combined, instanceInterim.length === 0);
        if (isActiveSessionRef.current) {
          scheduleSilenceFinish();
        }
      }
    };

    recognition.onerror = (event) => {
      if (cancelledRef.current || event.error === "aborted") {
        return;
      }

      // Tolerate brief browser no-speech timeouts while continuous session is active
      if (event.error === "no-speech" && isActiveSessionRef.current) {
        return;
      }

      clearTimers();
      isActiveSessionRef.current = false;
      finishingRef.current = false;
      submittedRef.current = true;
      setStatus("error");
      setErrorMessage(mapSpeechErrorToMessage(event.error));
    };

    recognition.onend = () => {
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }

      if (cancelledRef.current) {
        clearTimers();
        isActiveSessionRef.current = false;
        setStatus("idle");
        return;
      }

      // Preserve every recognized word from this instance before next transition
      const merged = joinTranscriptSegments(
        accumulatedBaseRef.current,
        instanceFinalRef.current,
        instanceInterimRef.current
      );
      accumulatedBaseRef.current = merged;
      instanceFinalRef.current = "";
      instanceInterimRef.current = "";

      if (finishingRef.current) {
        finalizeAndSubmit();
        return;
      }

      // Browser stopped unexpectedly before user finished speaking or silence threshold expired -> restart seamlessly
      if (
        isActiveSessionRef.current &&
        transientRestartCountRef.current < MAX_TRANSIENT_RESTARTS
      ) {
        transientRestartCountRef.current += 1;
        launchRecognitionInstance();
        return;
      }

      isActiveSessionRef.current = false;
      clearTimers();
      if (merged) {
        finalizeAndSubmit();
      } else {
        setStatus("error");
        setErrorMessage(mapSpeechErrorToMessage("no-speech"));
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      clearTimers();
      isActiveSessionRef.current = false;
      setStatus("error");
      setErrorMessage("Could not start microphone capture. Please try again.");
    }
  }, [clearTimers, finalizeAndSubmit, scheduleSilenceFinish]);

  const startListening = useCallback(() => {
    const RecognitionCtor = getSpeechRecognitionConstructor();
    if (!RecognitionCtor) {
      setStatus("unsupported");
      setErrorMessage(
        "Voice recognition is not supported in this browser. Please type your query instead."
      );
      return;
    }

    // Never allow active audio playback to talk over user's microphone
    stopSpeaking();
    clearTimers();

    try {
      recognitionRef.current?.abort();
    } catch {
      // Ignore previous instance cleanup
    }
    recognitionRef.current = null;

    setErrorMessage(null);
    setInterimText("");
    accumulatedBaseRef.current = "";
    instanceFinalRef.current = "";
    instanceInterimRef.current = "";
    transientRestartCountRef.current = 0;
    cancelledRef.current = false;
    finishingRef.current = false;
    submittedRef.current = false;
    isActiveSessionRef.current = true;
    setStatus("listening");

    if (typeof window !== "undefined") {
      initialTimerRef.current = window.setTimeout(() => {
        initialTimerRef.current = null;
        const hasAnyText =
          joinTranscriptSegments(
            accumulatedBaseRef.current,
            instanceFinalRef.current,
            instanceInterimRef.current
          ).length > 0;
        if (isActiveSessionRef.current && !hasAnyText) {
          isActiveSessionRef.current = false;
          cancelledRef.current = true;
          try {
            recognitionRef.current?.abort();
          } catch {
            // Ignore abort
          }
          setStatus("error");
          setErrorMessage(mapSpeechErrorToMessage("no-speech"));
        }
      }, initialSilenceMsRef.current);
    }

    launchRecognitionInstance();
  }, [clearTimers, launchRecognitionInstance]);

  useEffect(() => {
    return () => {
      clearTimers();
      isActiveSessionRef.current = false;
      cancelledRef.current = true;
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [clearTimers]);

  return {
    supported,
    status,
    interimText,
    errorMessage,
    clearError: () => setErrorMessage(null),
    startListening,
    finishListening,
    stopListening: finishListening,
    stopWithoutSubmit,
    cancelListening,
  };
}
