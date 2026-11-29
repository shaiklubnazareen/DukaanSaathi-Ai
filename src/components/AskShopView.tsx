import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  MessageSquareText,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { ShopState, VoiceLanguage } from '../types';
import { answerShopQuestion, ShopQueryAnswer } from '../utils/shopQuery';
import {
  getAvailableVoices,
  selectVoiceForLanguage,
  speakAloud,
  stopSpeaking,
} from '../utils/speechSynthesis';

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface AskShopViewProps {
  state: ShopState;
}

const EXAMPLE_QUESTIONS: { lang: VoiceLanguage; label: string; text: string }[] = [
  { lang: 'en-IN', label: 'Today’s Sales', text: 'How much did I sell today?' },
  { lang: 'hi-IN', label: 'Aaj kitna sale hua?', text: 'Aaj kitna sale hua?' },
  { lang: 'hi-IN', label: 'Kitna cash mila?', text: 'Kitna cash mila?' },
  { lang: 'hi-IN', label: 'Ramesh par udhaar?', text: 'Ramesh par kitna udhaar hai?' },
  { lang: 'hi-IN', label: 'Sabse zyada udhaar?', text: 'Kis customer ka sabse zyada udhaar hai?' },
  { lang: 'hi-IN', label: 'Kaunsa stock kam hai?', text: 'Kaunsa stock kam hai?' },
  { lang: 'hi-IN', label: 'Kitna rice stock hai?', text: 'Kitna rice stock hai?' },
  { lang: 'hi-IN', label: 'Aaj kitne expenses hue?', text: 'Aaj kitne expenses hue?' },
  { lang: 'hi-IN', label: 'Aaj kitna profit hua?', text: 'Aaj kitna profit hua?' },
  { lang: 'en-IN', label: 'Monthly Sales', text: 'Show monthly sales.' },
  { lang: 'en-IN', label: 'Customer History', text: 'Show Ramesh history.' },
  { lang: 'te-IN', label: 'Telugu: Sales', text: 'Ee roju entha sale ayindi?' },
];

export const AskShopView: React.FC<AskShopViewProps> = ({ state }) => {
  const [language, setLanguage] = useState<VoiceLanguage>('en-IN');
  const [questionInput, setQuestionInput] = useState('');
  const [recognizedPendingEdit, setRecognizedPendingEdit] = useState(false);
  const [autoAskAfterSpeech, setAutoAskAfterSpeech] = useState(false);

  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => getAvailableVoices());
  const [lastCustomerName, setLastCustomerName] = useState<string | null>(null);

  const [history, setHistory] = useState<ShopQueryAnswer[]>(() => [
    answerShopQuestion('How much did I sell today?', state, 'en-IN'),
  ]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const runCounterRef = useRef(0);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  const languageRef = useRef(language);
  const mutedRef = useRef(muted);
  const stateRef = useRef(state);
  const lastCustomerRef = useRef(lastCustomerName);
  const autoAskRef = useRef(autoAskAfterSpeech);

  languageRef.current = language;
  mutedRef.current = muted;
  stateRef.current = state;
  lastCustomerRef.current = lastCustomerName;
  autoAskRef.current = autoAskAfterSpeech;

  const speechSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as {
      SpeechRecognition?: unknown;
      webkitSpeechRecognition?: unknown;
    };
    return Boolean(win.SpeechRecognition || win.webkitSpeechRecognition);
  }, []);

  const voiceAvailability = useMemo(
    () => selectVoiceForLanguage(language, voices),
    [language, voices]
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const updateVoices = () => setVoices(getAvailableVoices());
    updateVoices();
    window.speechSynthesis.addEventListener?.('voiceschanged', updateVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', updateVoices);
    };
  }, []);

  const abortRecognition = useCallback(() => {
    runCounterRef.current += 1;
    const rec = recognitionRef.current;
    recognitionRef.current = null;
    if (rec) {
      try {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        if (rec.abort) {
          rec.abort();
        } else {
          rec.stop();
        }
      } catch {
        // ignore
      }
    }
    setIsListening(false);
  }, []);

  // Clean up mic and speaker when switching away from Ask My Shop
  useEffect(() => {
    return () => {
      abortRecognition();
      stopSpeaking();
    };
  }, [abortRecognition]);

  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [history]);

  const speakAnswer = useCallback(
    (text: string, lang: VoiceLanguage) => {
      abortRecognition();
      if (mutedRef.current || !text.trim()) {
        setIsSpeaking(false);
        return;
      }

      setIsSpeaking(true);
      speakAloud(text, {
        language: lang,
        muted: mutedRef.current,
        onStart: () => setIsSpeaking(true),
        onEnd: () => setIsSpeaking(false),
        onError: (reason) => {
          setIsSpeaking(false);
          setSpeechError(reason);
        },
      });
    },
    [abortRecognition]
  );

  const ask = useCallback(
    (qText: string, langOverride?: VoiceLanguage) => {
      const trimmed = qText.trim();
      if (!trimmed) return;
      const activeLang = langOverride || languageRef.current;
      setSpeechError(null);
      setRecognizedPendingEdit(false);

      const result = answerShopQuestion(
        trimmed,
        stateRef.current,
        activeLang,
        lastCustomerRef.current
      );
      if (result.rememberedCustomer) {
        setLastCustomerName(result.rememberedCustomer);
        lastCustomerRef.current = result.rememberedCustomer;
      }

      setHistory((prev) => [...prev, result]);
      setQuestionInput('');
      speakAnswer(result.spokenText, result.language || activeLang);
    },
    [speakAnswer]
  );

  const startListening = useCallback(() => {
    setSpeechError(null);
    stopSpeaking();
    setIsSpeaking(false);

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setIsListening(false);
      setSpeechError(
        'Browser speech recognition is unavailable on this browser. Please type your question below—spoken answers still play where supported.'
      );
      return;
    }

    abortRecognition();
    const runId = ++runCounterRef.current;
    let capturedForRun = '';
    let completed = false;

    try {
      const rec = new SpeechRec();
      rec.lang = languageRef.current;
      rec.continuous = false;
      rec.interimResults = true;

      const finishCapture = (transcript: string) => {
        if (completed || runId !== runCounterRef.current) return;
        completed = true;
        recognitionRef.current = null;
        setIsListening(false);
        const clean = transcript.trim();
        if (!clean) return;

        setQuestionInput(clean);
        if (autoAskRef.current) {
          ask(clean, languageRef.current);
        } else {
          setRecognizedPendingEdit(true);
        }
      };

      rec.onresult = (event) => {
        if (runId !== runCounterRef.current || completed) return;
        let interim = '';
        let finalStr = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const piece = res[0]?.transcript || '';
          if (res.isFinal) {
            finalStr += piece + ' ';
          } else {
            interim += piece + ' ';
          }
        }
        const combined = (finalStr || interim).trim();
        capturedForRun = combined;
        setQuestionInput(combined);

        if (finalStr.trim()) {
          try {
            rec.stop();
          } catch {
            // ignore
          }
          finishCapture(finalStr.trim());
        }
      };

      rec.onerror = (event) => {
        if (runId !== runCounterRef.current) return;
        const code = event.error || 'unknown';
        recognitionRef.current = null;
        setIsListening(false);

        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setSpeechError(
            'Microphone permission was denied. Allow microphone access in browser settings or type your question manually.'
          );
        } else if (code === 'no-speech') {
          setSpeechError('No speech detected. Tap the microphone again or type your question.');
        } else if (code !== 'aborted') {
          setSpeechError(
            `Speech recognition stopped (${code}). You can type your question manually below.`
          );
        }
      };

      rec.onend = () => {
        if (runId !== runCounterRef.current) return;
        recognitionRef.current = null;
        setIsListening(false);
        if (!completed && capturedForRun.trim()) {
          finishCapture(capturedForRun.trim());
        }
      };

      recognitionRef.current = rec;
      setIsListening(true);
      setRecognizedPendingEdit(false);
      rec.start();
    } catch {
      recognitionRef.current = null;
      setIsListening(false);
      setSpeechError('Could not start microphone. Please type your question manually.');
    }
  }, [abortRecognition, ask]);

  const handleMicToggle = () => {
    if (isListening) {
      abortRecognition();
    } else {
      startListening();
    }
  };

  const handleToggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    mutedRef.current = nextMuted;
    if (nextMuted) {
      stopSpeaking();
      setIsSpeaking(false);
    }
  };

  const handleClearChat = () => {
    abortRecognition();
    stopSpeaking();
    setIsSpeaking(false);
    setQuestionInput('');
    setRecognizedPendingEdit(false);
    setSpeechError(null);
    setLastCustomerName(null);
    setHistory([answerShopQuestion('How much did I sell today?', state, language)]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    ask(questionInput);
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Ask My Shop Voice & Language Header */}
      <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-900 flex items-center justify-center shrink-0">
              <MessageSquareText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                Ask My Shop (Voice &amp; Text)
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                Speak or type in Telugu, Hindi, or English. Answers are retrieved from confirmed
                records and spoken aloud.
              </p>
            </div>
          </div>

          {/* Language Selector */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start">
            {(
              [
                { code: 'en-IN', label: 'English' },
                { code: 'hi-IN', label: 'हिंदी / Hindi' },
                { code: 'te-IN', label: 'తెలుగు / Telugu' },
              ] as { code: VoiceLanguage; label: string }[]
            ).map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => setLanguage(opt.code)}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap ${
                  language === opt.code
                    ? 'bg-blue-900 text-white shadow-xs'
                    : 'text-slate-700 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Status Bar & Audio Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold">
            {isListening ? (
              <span className="inline-flex items-center gap-2 text-blue-900 bg-blue-100 px-3 py-1 rounded-xl">
                <Mic className="w-4 h-4 animate-bounce" />
                <span>Listening ({language})...</span>
              </span>
            ) : isSpeaking ? (
              <span className="inline-flex items-center gap-2 text-emerald-900 bg-emerald-100 px-3 py-1 rounded-xl">
                <Volume2 className="w-4 h-4" />
                <span>Speaking answer aloud...</span>
              </span>
            ) : (
              <span className="text-slate-600">
                Tap the microphone to ask aloud, or type your question below.
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isSpeaking && (
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setIsSpeaking(false);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-red-700 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Square className="w-3.5 h-3.5" />
                <span>Stop Voice</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleMute}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                muted
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              <span>{muted ? 'Muted' : 'Voice On'}</span>
            </button>

            <button
              type="button"
              onClick={handleClearChat}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Recognized Question Preview Banner (before processing) */}
        {recognizedPendingEdit && questionInput.trim() && (
          <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs sm:text-sm text-blue-950">
            <div>
              <strong>Recognized Question:</strong> &ldquo;{questionInput}&rdquo; — Edit below if
              needed, or tap <strong>Ask</strong>.
            </div>
          </div>
        )}

        {/* Query Bar with Prominent Microphone Button */}
        <form onSubmit={handleSubmit} className="flex items-stretch gap-2.5">
          <button
            type="button"
            onClick={handleMicToggle}
            aria-label={isListening ? 'Stop voice listening' : 'Ask with microphone'}
            className={`min-w-[54px] min-h-[52px] px-3.5 rounded-2xl flex items-center justify-center gap-1.5 font-semibold text-sm transition-all shrink-0 ${
              isListening
                ? 'bg-red-600 hover:bg-red-700 text-white ring-4 ring-red-200'
                : 'bg-blue-900 hover:bg-blue-800 text-white'
            }`}
          >
            {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            <span className="hidden sm:inline">{isListening ? 'Stop' : 'Speak'}</span>
          </button>

          <input
            type="text"
            value={questionInput}
            onChange={(e) => {
              setQuestionInput(e.target.value);
              if (!e.target.value.trim()) setRecognizedPendingEdit(false);
            }}
            placeholder="Ask e.g. 'Aaj kitna sale hua?' or 'Ramesh par kitna udhaar hai?'"
            className="flex-1 min-w-0 min-h-[52px] rounded-2xl border border-slate-300 bg-white px-4 text-sm sm:text-base focus:border-blue-800 focus:outline-none"
          />

          <button
            type="submit"
            disabled={!questionInput.trim()}
            className="min-h-[52px] px-5 py-2.5 rounded-2xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-sm font-semibold flex items-center justify-center gap-2 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Ask</span>
          </button>
        </form>

        {/* Auto-ask toggle + Capabilities Notices */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-600">
          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoAskAfterSpeech}
              onChange={(e) => setAutoAskAfterSpeech(e.target.checked)}
              className="w-4 h-4 accent-blue-900"
            />
            <span>Auto-ask immediately after speaking (uncheck to review/edit question first)</span>
          </label>
        </div>

        {(!speechSupported || voiceAvailability.notice || speechError) && (
          <div className="space-y-1.5 text-xs">
            {!speechSupported && (
              <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>
                  Speech recognition is unavailable in this browser. Type your question manually
                  above.
                </span>
              </div>
            )}
            {voiceAvailability.notice && (
              <div className="px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700">
                {voiceAvailability.notice}
              </div>
            )}
            {speechError && (
              <div className="px-3.5 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{speechError}</span>
              </div>
            )}
          </div>
        )}

        {/* Quick Questions */}
        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="text-xs font-semibold text-slate-500">
            Quick Spoken / Tap Questions:
          </div>
          <div className="flex flex-wrap gap-2">
            {EXAMPLE_QUESTIONS.map((q) => (
              <button
                key={q.label}
                type="button"
                onClick={() => {
                  setLanguage(q.lang);
                  languageRef.current = q.lang;
                  ask(q.text, q.lang);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-blue-900 text-xs sm:text-sm font-medium text-slate-700 transition-colors flex items-center gap-1.5 text-left"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-800 shrink-0" />
                <span>{q.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Conversation Bubbles Feed */}
      <section aria-label="Ask My Shop conversation" className="space-y-3">
        {history.map((item) => (
          <div key={item.id} className="space-y-2">
            {/* User Question Bubble */}
            <div className="flex flex-col items-end">
              <div className="max-w-[88%] sm:max-w-[75%] bg-blue-900 text-white rounded-2xl rounded-br-md px-4 py-2.5 text-sm sm:text-base">
                {item.question}
              </div>
              <span className="text-[11px] text-slate-400 mt-1 px-1">
                You ·{' '}
                {new Date(item.timestamp).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>

            {/* Assistant Answer Bubble */}
            <div className="flex flex-col items-start">
              <article className="max-w-[95%] sm:max-w-[85%] bg-white border border-slate-200 rounded-2xl rounded-bl-md p-4 sm:p-5 space-y-2.5 shadow-2xs">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-blue-800">
                    DukaanSaathi · {item.matchedTopic}
                  </div>
                  <button
                    type="button"
                    onClick={() => speakAnswer(item.spokenText, item.language)}
                    className="min-h-[36px] px-3 py-1 rounded-xl bg-slate-100 hover:bg-blue-50 text-blue-900 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                    aria-label="Replay spoken answer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Replay</span>
                  </button>
                </div>

                <h3
                  className={`text-base sm:text-lg font-bold ${
                    item.understood ? 'text-slate-900' : 'text-amber-900'
                  }`}
                >
                  {item.headline}
                </h3>

                {item.details.length > 0 && (
                  <ul className="space-y-1 text-xs sm:text-sm text-slate-700 pt-2 border-t border-slate-100">
                    {item.details.map((line, lineIdx) => (
                      <li key={lineIdx} className="font-mono-num">
                        {line}
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
          </div>
        ))}
        <div ref={chatBottomRef} />
      </section>
    </div>
  );
};
