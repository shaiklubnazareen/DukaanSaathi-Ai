import { VoiceLanguage } from '../types';

export interface VoiceAvailability {
  supported: boolean;
  matchedVoiceName: string | null;
  matchedLang: string | null;
  isExactLanguageMatch: boolean;
  notice: string | null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
}

export function getAvailableVoices(): SpeechSynthesisVoice[] {
  if (!isSpeechSynthesisSupported()) return [];
  try {
    return window.speechSynthesis.getVoices() || [];
  } catch {
    return [];
  }
}

export function selectVoiceForLanguage(
  language: VoiceLanguage,
  voices: SpeechSynthesisVoice[]
): VoiceAvailability {
  if (!isSpeechSynthesisSupported()) {
    return {
      supported: false,
      matchedVoiceName: null,
      matchedLang: null,
      isExactLanguageMatch: false,
      notice: 'Speech output (speechSynthesis) is not supported in this browser. Responses are shown as text.',
    };
  }

  if (voices.length === 0) {
    return {
      supported: true,
      matchedVoiceName: null,
      matchedLang: language,
      isExactLanguageMatch: false,
      notice: 'Device voices are still loading or limited; using default browser voice.',
    };
  }

  const baseLang = language.split('-')[0].toLowerCase(); // 'en', 'hi', 'te'

  // 1. Exact locale match (e.g. hi-IN, te-IN, en-IN)
  const exact = voices.find((v) => v.lang.toLowerCase() === language.toLowerCase());
  if (exact) {
    return {
      supported: true,
      matchedVoiceName: exact.name,
      matchedLang: exact.lang,
      isExactLanguageMatch: true,
      notice: null,
    };
  }

  // 2. Same language prefix match (e.g. en-US, hi, te)
  const prefixMatch = voices.find((v) => v.lang.toLowerCase().startsWith(baseLang));
  if (prefixMatch) {
    return {
      supported: true,
      matchedVoiceName: prefixMatch.name,
      matchedLang: prefixMatch.lang,
      isExactLanguageMatch: true,
      notice: null,
    };
  }

  // 3. Fallback to Indian English or any English or default voice
  const fallback =
    voices.find((v) => v.lang.toLowerCase() === 'en-in') ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices.find((v) => v.default) ||
    voices[0];

  const langLabel = language === 'hi-IN' ? 'Hindi' : language === 'te-IN' ? 'Telugu' : 'English';

  return {
    supported: true,
    matchedVoiceName: fallback?.name || null,
    matchedLang: fallback?.lang || null,
    isExactLanguageMatch: false,
    notice: `${langLabel} TTS voice is not installed on this device; speaking with ${fallback?.name || 'default voice'} and displaying text.`,
  };
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export interface SpeakOptions {
  language: VoiceLanguage;
  muted: boolean;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (reason: string) => void;
}

export function speakAloud(text: string, options: SpeakOptions): void {
  const cleanText = text.trim();
  if (!cleanText || options.muted) {
    options.onEnd?.();
    return;
  }

  if (!isSpeechSynthesisSupported()) {
    options.onError?.('Speech output is unavailable in this browser.');
    options.onEnd?.();
    return;
  }

  try {
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(cleanText);
    const voices = getAvailableVoices();
    const selection = selectVoiceForLanguage(options.language, voices);

    if (selection.matchedVoiceName) {
      const voiceObj = voices.find((v) => v.name === selection.matchedVoiceName);
      if (voiceObj) {
        utterance.voice = voiceObj;
        utterance.lang = voiceObj.lang;
      }
    } else {
      utterance.lang = options.language;
    }

    utterance.rate = 0.98;
    utterance.pitch = 1.0;

    let finished = false;
    let safetyTimer: number | undefined;

    const finalize = () => {
      if (finished) return;
      finished = true;
      if (safetyTimer !== undefined) {
        window.clearTimeout(safetyTimer);
      }
      options.onEnd?.();
    };

    utterance.onstart = () => {
      options.onStart?.();
    };

    utterance.onend = () => {
      finalize();
    };

    utterance.onerror = (event) => {
      if (event.error !== 'interrupted' && event.error !== 'canceled') {
        options.onError?.(`Voice output error (${event.error || 'playback failed'}).`);
      }
      finalize();
    };

    // Safety timer in case a mobile browser drops the onend event
    const estimatedMs = Math.min(25000, Math.max(4000, cleanText.length * 95));
    safetyTimer = window.setTimeout(() => {
      finalize();
    }, estimatedMs);

    window.speechSynthesis.speak(utterance);
  } catch {
    options.onError?.('Could not play spoken response.');
    options.onEnd?.();
  }
}
