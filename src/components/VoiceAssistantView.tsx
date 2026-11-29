import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  Edit3,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Play,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import {
  ConversationMessage,
  ExpenseCategory,
  ParsedIntentType,
  ParsedTransactionDraft,
  ShopState,
  VoiceLanguage,
} from '../types';
import { deleteShopMemory } from '../storage/shopStore';
import { formatDateTime, formatINR, makeId, roundMoney } from '../utils/format';
import {
  getAvailableVoices,
  selectVoiceForLanguage,
  speakAloud,
  stopSpeaking,
} from '../utils/speechSynthesis';
import {
  ConversationContext,
  ConversationMachineState,
  createInitialConversationContext,
  executeDraftAction,
  processConversationalInput,
} from '../utils/voiceConversation';

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: { transcript: string };
    };
  };
}interface SpeechRecognitionLike {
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

interface VoiceAssistantViewProps {
  state: ShopState;
  initialTranscript?: string;
  onConsumeInitialTranscript: () => void;
  onStateUpdated: (nextState: ShopState, message: string) => void;
  onOpenBill: (billId: string) => void;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Rent',
  'Electricity',
  'Transport',
  'Staff',
  'Maintenance',
  'Miscellaneous',
];

const CONVERSATION_EXAMPLES: { lang: VoiceLanguage; label: string; text: string }[] = [
  {
    lang: 'en-IN',
    label: 'Demo Sale + Udhaar',
    text: 'Ramesh bought two rice bags for 1200 rupees. He paid 700 cash and will pay 500 tomorrow.',
  },
  {
    lang: 'hi-IN',
    label: 'Hindi: Sale',
    text: 'Do kilo sugar becho, 100 rupaye',
  },
  {
    lang: 'hi-IN',
    label: 'Hindi: Udhaar Payment',
    text: 'Ramesh ne 500 rupaye diye',
  },
  {
    lang: 'hi-IN',
    label: 'Hindi: Add Udhaar',
    text: 'Ramesh ko 500 udhaar add karo',
  },
  {
    lang: 'hi-IN',
    label: "Hindi: Today's Sales",
    text: 'Aaj kitna sale hua?',
  },
  {
    lang: 'hi-IN',
    label: 'Hindi: Stock Check',
    text: 'Rice kitna bacha hai?',
  },
  {
    lang: 'te-IN',
    label: 'Telugu: Sale',
    text: 'Rendu milk packet konnadu 56 rupees cash ichadu',
  },
  {
    lang: 'te-IN',
    label: 'Telugu: Sales Query',
    text: 'Ee roju entha sale ayindi?',
  },
  {
    lang: 'en-IN',
    label: 'Remember Closed Sunday',
    text: 'Remember that my shop is closed every Sunday.',
  },
  {
    lang: 'en-IN',
    label: 'Ask Closed Day',
    text: 'Which day is my shop closed?',
  },
];

function getGreeting(lang: VoiceLanguage): string {
  const greetings: Partial<Record<VoiceLanguage, string>> = {
    'en-IN': 'Namaste! I am DukaanSaathi AI. Speak or type any sale, udhaar payment, stock update, or shop question.',
    'hi-IN': 'Namaste! Main DukaanSaathi AI hoon. Aap sale, udhaar, stock ya aaj ki report pooch sakte hain.',
    'te-IN': 'Namaskaram! Nenu DukaanSaathi AI. Sale, appu, stock leda ee roju report gurinchi cheppandi.',
    'ta-IN': 'Vanakkam! Naan DukaanSaathi AI. Sale, kadan, stock allathu kadai kelvigalai kelungal.',
    'kn-IN': 'Namaskara! Naanu DukaanSaathi AI. Sale, saala, stock athava angadi prashnegalannu keli.',
    'ml-IN': 'Namaskaram! Njan DukaanSaathi AI. Sale, kadam, stock allenkil kada chodyangal chodikkam.',
    'mr-IN': 'Namaskar! Mi DukaanSaathi AI aahe. Vikri, udhaar, stock kiwa dukaanabaddal prashna vichara.',
    'bn-IN': 'Nomoshkar! Ami DukaanSaathi AI. Bikri, baki, stock ba dokaner proshno korun.',
  };
  return greetings[lang] || greetings['en-IN']!;
}

/**
 * Prevents the microphone from feeding the assistant's own spoken audio back as a user command.
 */
function isAssistantSpeechEcho(
  captured: string,
  lastSpoken: string,
  lastSpokenEndedAt: number
): boolean {
  if (!lastSpoken || Date.now() - lastSpokenEndedAt > 3500) return false;
  const normA = captured.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const normB = lastSpoken.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!normA || !normB) return false;
  if (normA.length < 10) return false; // Short confirmations like "haan" / "yes" are never filtered as echoes

  if (normB.includes(normA) || normA.includes(normB)) return true;

  const wordsA = new Set(normA.split(/\s+/));
  const wordsB = new Set(normB.split(/\s+/));
  let overlap = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) overlap++;
  }
  return overlap / wordsA.size >= 0.65;
}

export const VoiceAssistantView: React.FC<VoiceAssistantViewProps> = ({
  state,
  initialTranscript,
  onConsumeInitialTranscript,
  onStateUpdated,
  onOpenBill,
}) => {
  const [language, setLanguage] = useState<VoiceLanguage>('en-IN');
  const [machineState, setMachineState] = useState<ConversationMachineState>('IDLE');
  const [sessionActive, setSessionActive] = useState(false);
  const [muted, setMuted] = useState(false);

  const [liveTranscript, setLiveTranscript] = useState('');
  const [manualInput, setManualInput] = useState('');
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => getAvailableVoices());

  const [messages, setMessages] = useState<ConversationMessage[]>(() => [
    {
      id: makeId('msg'),
      role: 'assistant',
      text: getGreeting('en-IN'),
      language: 'en-IN',
      timestamp: new Date().toISOString(),
      statusTag: 'Ready',
    },
  ]);

  const [context, setContext] = useState<ConversationContext>(() =>
    createInitialConversationContext()
  );

  const [isEditingDraft, setIsEditingDraft] = useState(false);
  const [allowNegativeStock, setAllowNegativeStock] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Refs for race-free async SpeechRecognition & SpeechSynthesis coordination
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const recognitionRunCounterRef = useRef(0);
  const resumeTimerRef = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const stateRef = useRef(state);
  const contextRef = useRef(context);
  const languageRef = useRef(language);
  const sessionActiveRef = useRef(sessionActive);
  const mutedRef = useRef(muted);
  const machineStateRef = useRef<ConversationMachineState>('IDLE');

  const lastSpokenTextRef = useRef('');
  const lastSpokenEndedAtRef = useRef(0);
  const lastProcessedUtteranceRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  stateRef.current = state;
  contextRef.current = context;
  languageRef.current = language;
  sessionActiveRef.current = sessionActive;
  mutedRef.current = muted;

  const setMachine = useCallback((next: ConversationMachineState) => {
    machineStateRef.current = next;
    setMachineState(next);
  }, []);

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

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, liveTranscript]);

  const clearResumeTimer = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
  }, []);

  const abortRecognition = useCallback(() => {
    clearResumeTimer();
    recognitionRunCounterRef.current += 1;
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
        // ignore abort failures
      }
    }
    setLiveTranscript('');
  }, [clearResumeTimer]);

  useEffect(() => {
    return () => {
      sessionActiveRef.current = false;
      abortRecognition();
      stopSpeaking();
    };
  }, [abortRecognition]);

  const startListeningRef = useRef<() => void>(() => {});

  const scheduleSingleResumeIfContinuous = useCallback(
    (fallbackStateAfterSpeech: ConversationMachineState) => {
      clearResumeTimer();
      if (!sessionActiveRef.current) {
        setMachine(fallbackStateAfterSpeech);
        return;
      }

      // Wait 450ms after TTS ends so Android speaker echo dissipates before opening mic once
      resumeTimerRef.current = window.setTimeout(() => {
        resumeTimerRef.current = null;
        if (
          sessionActiveRef.current &&
          machineStateRef.current !== 'SPEAKING' &&
          machineStateRef.current !== 'SAVING' &&
          machineStateRef.current !== 'LISTENING' &&
          !recognitionRef.current
        ) {
          startListeningRef.current();
        }
      }, 450);
    },
    [clearResumeTimer, setMachine]
  );

  const speakResponse = useCallback(
    (
      spokenText: string,
      lang: VoiceLanguage,
      fallbackStateAfterSpeech: ConversationMachineState
    ) => {
      // Strictly stop recognition before assistant speaks
      abortRecognition();

      if (mutedRef.current || !spokenText.trim()) {
        setMachine(fallbackStateAfterSpeech);
        scheduleSingleResumeIfContinuous(fallbackStateAfterSpeech);
        return;
      }

      lastSpokenTextRef.current = spokenText;
      setMachine('SPEAKING');

      speakAloud(spokenText, {
        language: lang,
        muted: mutedRef.current,
        onStart: () => {
          setMachine('SPEAKING');
        },
        onEnd: () => {
          lastSpokenEndedAtRef.current = Date.now();
          setMachine(fallbackStateAfterSpeech);
          scheduleSingleResumeIfContinuous(fallbackStateAfterSpeech);
        },
        onError: (reason) => {
          lastSpokenEndedAtRef.current = Date.now();
          setSpeechError(reason);
          setMachine(fallbackStateAfterSpeech);
          scheduleSingleResumeIfContinuous(fallbackStateAfterSpeech);
        },
      });
    },
    [abortRecognition, scheduleSingleResumeIfContinuous, setMachine]
  );
  const handleUserUtterance = useCallback(
    (rawText: string, langOverride?: VoiceLanguage) => {
      const text = rawText.trim();
      if (!text) return;

      // Guard against re-entering while saving or speaking
      if (machineStateRef.current === 'SAVING') return;

      // Guard against duplicate speech results firing back-to-back within 1.8s
      const now = Date.now();
      const prev = lastProcessedUtteranceRef.current;
      if (prev.text.toLowerCase() === text.toLowerCase() && now - prev.time < 1800) {
        return;
      }
      lastProcessedUtteranceRef.current = { text, time: now };

      // Guard against assistant hearing its own speaker output
      if (isAssistantSpeechEcho(text, lastSpokenTextRef.current, lastSpokenEndedAtRef.current)) {
        if (sessionActiveRef.current) {
          scheduleSingleResumeIfContinuous(
            contextRef.current.pendingDraft &&
              contextRef.current.pendingDraft.clarifications.length === 0
              ? 'AWAITING_CONFIRMATION'
              : 'IDLE'
          );
        } else {
          setMachine(
            contextRef.current.pendingDraft &&
              contextRef.current.pendingDraft.clarifications.length === 0
              ? 'AWAITING_CONFIRMATION'
              : 'IDLE'
          );
        }
        return;
      }

      const activeLang = langOverride || languageRef.current;
      setSpeechError(null);
      setActionError(null);
      setMachine('PROCESSING');

      const userMsg: ConversationMessage = {
        id: makeId('msg'),
        role: 'user',
        text,
        language: activeLang,
        timestamp: new Date().toISOString(),
      };

      const turn = processConversationalInput(
        text,
        activeLang,
        stateRef.current,
        contextRef.current
      );

      if (turn.shouldStopSession) {
        sessionActiveRef.current = false;
        setSessionActive(false);
        clearResumeTimer();
      }

      // Update context synchronously in ref AND React state before speaking
      contextRef.current = turn.nextContext;
      setContext(turn.nextContext);
      setIsEditingDraft(turn.awaitingClarification);
      setAllowNegativeStock(false);

      if (turn.nextState) {
        stateRef.current = turn.nextState;
        onStateUpdated(turn.nextState, turn.replyText);
      }

      if (turn.error) {
        setActionError(turn.error);
      }

      const replyLang = turn.responseLanguage || activeLang;

      const assistantMsg: ConversationMessage = {
        id: makeId('msg'),
        role: 'assistant',
        text: turn.replyText,
        language: replyLang,
        timestamp: new Date().toISOString(),
        billId: turn.savedBillId,
        statusTag: turn.statusTag,
      };

      setMessages((prevMsgs) => [...prevMsgs, userMsg, assistantMsg]);

      const postSpeechState: ConversationMachineState = turn.error
        ? 'ERROR'
        : turn.awaitingConfirmation
          ? 'AWAITING_CONFIRMATION'
          : 'IDLE';

      speakResponse(turn.spokenText, replyLang, postSpeechState);
    },
    [clearResumeTimer, onStateUpdated, scheduleSingleResumeIfContinuous, setMachine, speakResponse]
  );

  const startListening = useCallback(() => {
    clearResumeTimer();
    setSpeechError(null);

    if (machineStateRef.current === 'SAVING' || machineStateRef.current === 'PROCESSING') {
      return;
    }

    if (machineStateRef.current === 'SPEAKING') {
      stopSpeaking();
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      sessionActiveRef.current = false;
      setSessionActive(false);
      setMachine('ERROR');
      setSpeechError(
        'Browser SpeechRecognition is unavailable here. Use the text box or quick examples below—voice responses still play aloud.'
      );
      return;
    }

    // Ensure no two recognition sessions run simultaneously
    abortRecognition();

    const runId = ++recognitionRunCounterRef.current;
    let submittedForThisRun = false;
    let latestTranscriptForRun = '';

    try {
      const rec = new SpeechRec();
      rec.lang = languageRef.current;
      rec.continuous = false;
      rec.interimResults = true;

      const submitOnce = (captured: string) => {
        if (submittedForThisRun || runId !== recognitionRunCounterRef.current) return;
        const cleaned = captured.trim();
        if (!cleaned) return;
        submittedForThisRun = true;
        recognitionRef.current = null;
        setLiveTranscript('');
        handleUserUtterance(cleaned);
      };

      rec.onresult = (event) => {
        if (runId !== recognitionRunCounterRef.current || submittedForThisRun) return;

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
        latestTranscriptForRun = combined;
        setLiveTranscript(combined);

        if (finalStr.trim()) {
          // Stop recognition immediately once a final phrase is captured
          try {
            rec.stop();
          } catch {
            // ignore
          }
          submitOnce(finalStr.trim());
        }
      };

      rec.onerror = (event) => {
        if (runId !== recognitionRunCounterRef.current) return;
        const code = event.error || 'unknown';
        recognitionRef.current = null;
        setLiveTranscript('');

        if (code === 'not-allowed' || code === 'service-not-allowed') {
          sessionActiveRef.current = false;
          setSessionActive(false);
          setMachine('ERROR');
          setSpeechError(
            'Microphone permission was denied. Allow microphone access in browser settings or type below.'
          );
        } else if (code === 'no-speech') {
          const fallback: ConversationMachineState =
            contextRef.current.pendingDraft &&
            contextRef.current.pendingDraft.clarifications.length === 0
              ? 'AWAITING_CONFIRMATION'
              : 'IDLE';
          setMachine(fallback);
          setSpeechError('No speech detected. Tap the microphone to speak again, or type below.');
        } else if (code !== 'aborted') {
          sessionActiveRef.current = false;
          setSessionActive(false);
          setMachine('ERROR');
          setSpeechError(`Speech recognition stopped (${code}). You can type your message below.`);
        }
      };

      rec.onend = () => {
        if (runId !== recognitionRunCounterRef.current) return;
        recognitionRef.current = null;
        setLiveTranscript('');

        if (!submittedForThisRun && latestTranscriptForRun.trim()) {
          submitOnce(latestTranscriptForRun.trim());
          return;
        }

        if (
          !submittedForThisRun &&
          machineStateRef.current === 'LISTENING'
        ) {
          const fallback: ConversationMachineState =
            contextRef.current.pendingDraft &&
            contextRef.current.pendingDraft.clarifications.length === 0
              ? 'AWAITING_CONFIRMATION'
              : 'IDLE';
          setMachine(fallback);
        }
      };

      recognitionRef.current = rec;
      setMachine('LISTENING');
      rec.start();
    } catch {
      recognitionRef.current = null;
      sessionActiveRef.current = false;
      setSessionActive(false);
      setMachine('ERROR');
      setSpeechError('Could not start microphone. Please use the text box below.');
    }
  }, [abortRecognition, clearResumeTimer, handleUserUtterance, setMachine]);

  startListeningRef.current = startListening;

  useEffect(() => {
    if (initialTranscript) {
      handleUserUtterance(initialTranscript, 'en-IN');
      onConsumeInitialTranscript();
    }
  }, [initialTranscript, handleUserUtterance, onConsumeInitialTranscript]);

  const handleStartConversation = () => {
    sessionActiveRef.current = true;
    setSessionActive(true);
    startListening();
  };

  const handleStopConversation = () => {
    sessionActiveRef.current = false;
    setSessionActive(false);
    abortRecognition();
    stopSpeaking();
    const fallback: ConversationMachineState =
      contextRef.current.pendingDraft &&
      contextRef.current.pendingDraft.clarifications.length === 0
        ? 'AWAITING_CONFIRMATION'
        : 'IDLE';
    setMachine(fallback);
  };

  const handleSingleMicToggle = () => {
    if (machineState === 'LISTENING') {
      sessionActiveRef.current = false;
      setSessionActive(false);
      abortRecognition();
      const fallback: ConversationMachineState =
        contextRef.current.pendingDraft &&
        contextRef.current.pendingDraft.clarifications.length === 0
          ? 'AWAITING_CONFIRMATION'
          : 'IDLE';
      setMachine(fallback);
    } else if (machineState === 'SPEAKING') {
      stopSpeaking();
      startListening();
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
      if (machineStateRef.current === 'SPEAKING') {
        const fallback: ConversationMachineState =
          contextRef.current.pendingDraft &&
          contextRef.current.pendingDraft.clarifications.length === 0
            ? 'AWAITING_CONFIRMATION'
            : 'IDLE';
        setMachine(fallback);
        scheduleSingleResumeIfContinuous(fallback);
      }
    }
  };
  const handleClearConversation = () => {
    sessionActiveRef.current = false;
    setSessionActive(false);
    abortRecognition();
    stopSpeaking();
    const freshCtx = createInitialConversationContext();
    contextRef.current = freshCtx;
    setContext(freshCtx);
    setActionError(null);
    setSpeechError(null);
    setIsEditingDraft(false);
    setMachine('IDLE');
    setMessages([
      {
        id: makeId('msg'),
        role: 'assistant',
        text: getGreeting(language),
        language,
        timestamp: new Date().toISOString(),
        statusTag: 'Cleared',
      },
    ]);
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    const text = manualInput.trim();
    setManualInput('');
    handleUserUtterance(text);
  };

  const handleLanguageChange = (nextLang: VoiceLanguage) => {
    setLanguage(nextLang);
    languageRef.current = nextLang;
  };

  const pendingDraft = context.pendingDraft;

  const updatePendingDraft = (
    updater: (prev: ParsedTransactionDraft) => ParsedTransactionDraft
  ) => {
    setContext((prev) => {
      if (!prev.pendingDraft) return prev;
      const updated = updater(prev.pendingDraft);
      const clarifications = [];
      if (updated.intent === 'unknown') {
        clarifications.push({
          field: 'intent' as const,
          prompt: 'Select transaction type.',
        });
      }
      if (
        (updated.intent === 'sale' ||
          updated.intent === 'purchase' ||
          updated.intent === 'stock_adjust') &&
        updated.items.length === 0
      ) {
        clarifications.push({ field: 'product' as const, prompt: 'Select a product.' });
      }
      if (
        (updated.intent === 'sale' ||
          updated.intent === 'purchase' ||
          updated.intent === 'stock_adjust') &&
        updated.items.some((i) => !i.quantity || i.quantity <= 0)
      ) {
        clarifications.push({ field: 'quantity' as const, prompt: 'Enter quantity > 0.' });
      }
      if (updated.intent !== 'stock_adjust' && (!updated.totalAmount || updated.totalAmount <= 0)) {
        clarifications.push({ field: 'totalAmount' as const, prompt: 'Enter amount > ₹0.' });
      }
      if (
        ((updated.intent === 'sale' && (updated.udhaarAmount || 0) > 0) ||
          updated.intent === 'repayment' ||
          updated.intent === 'udhaar_add') &&
        (!updated.customerName.trim() || updated.customerName.trim() === 'Walk-in Customer')
      ) {
        clarifications.push({ field: 'customer' as const, prompt: 'Customer name is required.' });
      }
      const nextCtx = { ...prev, pendingDraft: { ...updated, clarifications } };
      contextRef.current = nextCtx;
      return nextCtx;
    });
  };

  const negativeStockWarnings = useMemo(() => {
    if (!pendingDraft) return [];
    if (
      pendingDraft.intent !== 'sale' &&
      !(pendingDraft.intent === 'stock_adjust' && pendingDraft.stockDeltaDirection === 'deduct')
    ) {
      return [];
    }
    return pendingDraft.items
      .map((item) => {
        const prod = state.products.find((p) => p.id === item.productId);
        if (!prod || !item.quantity) return null;
        const after = roundMoney(prod.stock - item.quantity);
        if (after < 0) {
          return {
            productName: prod.name,
            unit: prod.unit,
            current: prod.stock,
            after,
          };
        }
        return null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [pendingDraft, state.products]);

  const handleConfirmPendingDraft = () => {
    if (!pendingDraft) return;
    if (machineStateRef.current === 'SAVING') return;
    if (contextRef.current.savedDraftIds.includes(pendingDraft.draftId)) return;

    setActionError(null);

    if (pendingDraft.clarifications.length > 0) {
      setActionError('Please fill the missing details before confirming.');
      return;
    }

    if (negativeStockWarnings.length > 0 && !allowNegativeStock) {
      setActionError('Stock will go negative. Tick the confirmation checkbox or reduce quantity.');
      return;
    }

    setMachine('SAVING');
    const exec = executeDraftAction(pendingDraft, stateRef.current, language, allowNegativeStock);
    if (!exec.ok) {
      setActionError(exec.error || exec.replyText);
      setMachine('ERROR');
      speakResponse(exec.replyText, language, 'AWAITING_CONFIRMATION');
      return;
    }

    const nextCtx: ConversationContext = {
      ...contextRef.current,
      pendingDraft: null,
      savedDraftIds: [...contextRef.current.savedDraftIds.slice(-30), pendingDraft.draftId],
      lastCustomerName: pendingDraft.customerName || contextRef.current.lastCustomerName,
    };
    contextRef.current = nextCtx;
    setContext(nextCtx);
    setIsEditingDraft(false);
    setAllowNegativeStock(false);

    if (exec.nextState) {
      stateRef.current = exec.nextState;
      onStateUpdated(exec.nextState, exec.replyText);
    }

    const assistantMsg: ConversationMessage = {
      id: makeId('msg'),
      role: 'assistant',
      text: exec.replyText,
      language,
      timestamp: new Date().toISOString(),
      billId: exec.savedBillId,
      statusTag: 'Confirmed & Saved',
    };

    setMessages((prev) => [...prev, assistantMsg]);

    // Speak success once and transition back to IDLE (or LISTENING if continuous mode active)
    speakResponse(exec.replyText, language, 'IDLE');
  };

  const handleCancelPendingDraft = () => {
    if (machineStateRef.current === 'SAVING') return;
    const cancelMessages: Partial<Record<VoiceLanguage, string>> = {
      'en-IN': 'Okay, cancelled. Nothing was saved.',
      'hi-IN': 'Theek hai, cancel kar diya. Kuch save nahi hua.',
      'te-IN': 'Sare, cancel chesanu. Emi save avvaledu.',
      'ta-IN': 'Sari, cancel seithuvitten. Edhuvum save aagavillai.',
      'kn-IN': 'Sari, cancel maadide. Yenu save aagilla.',
      'ml-IN': 'Sheri, cancel cheythu. Onnum save cheythittilla.',
      'mr-IN': 'Thik aahe, radd kele. Kahihi save kele nahi.',
      'bn-IN': 'Thik ache, batil korechi. Kichu save hoyni.',
    };
    const cancelText = cancelMessages[language] || cancelMessages['en-IN']!;

    const nextCtx: ConversationContext = { ...contextRef.current, pendingDraft: null };
    contextRef.current = nextCtx;
    setContext(nextCtx);
    setActionError(null);
    setIsEditingDraft(false);
    setMessages((prev) => [
      ...prev,
      {
        id: makeId('msg'),
        role: 'assistant',
        text: cancelText,
        language,
        timestamp: new Date().toISOString(),
        statusTag: 'Cancelled',
      },
    ]);
    speakResponse(cancelText, language, 'IDLE');
  };

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      {/* Conversational Voice Control Header */}
      <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Conversational Voice-to-Voice Assistant
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Speak in any of the 8 supported languages. Responses are spoken aloud from your real
              shop data, when a suitable device voice is available.
            </p>
          </div>

          {/* Language Selector */}
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl self-start max-w-full">
            {(
              [
                { code: 'en-IN', label: 'English' },
                { code: 'hi-IN', label: 'हिंदी' },
                { code: 'te-IN', label: 'తెలుగు' },
                { code: 'ta-IN', label: 'தமிழ்' },
                { code: 'kn-IN', label: 'ಕನ್ನಡ' },
                { code: 'ml-IN', label: 'മലയാളം' },
                { code: 'mr-IN', label: 'मराठी' },
                { code: 'bn-IN', label: 'বাংলা' },
              ] as { code: VoiceLanguage; label: string }[]
            ).map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => handleLanguageChange(opt.code)}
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

        {/* Voice Stage: Large Mic + Explicit 7-State Machine Indicator + Session Controls */}
        <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 flex flex-col items-center gap-4">
          {/* Status Indicator Banner */}
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs sm:text-sm font-semibold">
            {machineState === 'LISTENING' && (
              <span className="inline-flex items-center gap-2 text-blue-900 bg-blue-100 px-3.5 py-1.5 rounded-xl">
                <Mic className="w-4 h-4 animate-bounce" />
                <span>LISTENING ({language})...</span>
              </span>
            )}
            {machineState === 'PROCESSING' && (
              <span className="inline-flex items-center gap-2 text-slate-800 bg-slate-200 px-3.5 py-1.5 rounded-xl">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>PROCESSING command...</span>
              </span>
            )}
            {machineState === 'SAVING' && (
              <span className="inline-flex items-center gap-2 text-emerald-900 bg-emerald-100 px-3.5 py-1.5 rounded-xl">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>SAVING confirmed transaction...</span>
              </span>
            )}
            {machineState === 'SPEAKING' && (
              <span className="inline-flex items-center gap-2 text-emerald-900 bg-emerald-100 px-3.5 py-1.5 rounded-xl">
                <Volume2 className="w-4 h-4" />
                <span>SPEAKING response aloud...</span>
              </span>
            )}
            {machineState === 'AWAITING_CONFIRMATION' && (
              <span className="inline-flex items-center gap-2 text-amber-900 bg-amber-100 px-3.5 py-1.5 rounded-xl">
                <AlertTriangle className="w-4 h-4" />
                <span>AWAITING CONFIRMATION — Say Yes / Haan / Cancel, or tap button below.</span>
              </span>
            )}
            {machineState === 'ERROR' && (
              <span className="inline-flex items-center gap-2 text-red-900 bg-red-100 px-3.5 py-1.5 rounded-xl">
                <AlertTriangle className="w-4 h-4" />
                <span>Attention needed — check message below.</span>
              </span>
            )}
            {machineState === 'IDLE' && (
              <span className="text-slate-600">
                {sessionActive
                  ? 'READY — Waiting for your next command.'
                  : 'IDLE — Tap Start Conversation for hands-free loop, or Tap Mic once.'}
              </span>
            )}
          </div>

          {/* Large Microphone Button */}
          <div className="relative flex items-center justify-center">
            {machineState === 'LISTENING' && (
              <span
                aria-hidden="true"
                className="absolute w-32 h-32 rounded-full border-4 border-blue-400/50 animate-ping"
              />
            )}
            <button
              type="button"
              onClick={handleSingleMicToggle}
              disabled={machineState === 'SAVING'}
              className={`relative z-10 w-24 h-24 sm:w-28 sm:h-28 rounded-full flex flex-col items-center justify-center gap-1.5 transition-all shadow-md active:scale-95 disabled:opacity-50 ${
                machineState === 'LISTENING'
                  ? 'bg-red-600 hover:bg-red-700 text-white ring-4 ring-red-200'
                  : machineState === 'SPEAKING'
                    ? 'bg-emerald-700 hover:bg-emerald-800 text-white ring-4 ring-emerald-200'
                    : 'bg-blue-900 hover:bg-blue-800 text-white'
              }`}
              aria-label={
                machineState === 'LISTENING'
                  ? 'Stop listening'
                  : machineState === 'SPEAKING'
                    ? 'Interrupt and speak'
                    : 'Tap microphone to speak'
              }
            >
              {machineState === 'LISTENING' ? (
                <MicOff className="w-8 h-8" />
              ) : machineState === 'SPEAKING' ? (
                <Volume2 className="w-8 h-8" />
              ) : (
                <Mic className="w-8 h-8" />
              )}
              <span className="text-xs font-bold">
                {machineState === 'LISTENING'
                  ? 'Listening'
                  : machineState === 'SPEAKING'
                    ? 'Interrupt'
                    : 'Tap Mic'}
              </span>
            </button>
          </div>

          {/* Live Speech Transcript Box */}
          {liveTranscript && (
            <div className="w-full max-w-xl bg-white border border-blue-200 rounded-xl px-4 py-2.5 text-sm text-blue-950 text-center">
              <span className="text-xs font-semibold text-blue-700 mr-2">Hearing:</span>
              <span>&ldquo;{liveTranscript}&rdquo;</span>
            </div>
          )}

          {/* Session & Audio Controls */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 w-full">
            {!sessionActive ? (
              <button
                type="button"
                onClick={handleStartConversation}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-2"
              >
                <Play className="w-4 h-4" />
                <span>Start Conversation</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStopConversation}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-2"
              >
                <Square className="w-4 h-4" />
                <span>Stop Conversation</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleToggleMute}
              className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors ${
                muted
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              <span>{muted ? 'Voice Muted' : 'Voice On'}</span>
            </button>

            <button
              type="button"
              onClick={handleClearConversation}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-semibold text-slate-700 flex items-center gap-2"
            >
              <Trash2 className="w-4 h-4" />
              <span>Clear Chat</span>
            </button>
          </div>
          {/* Speech Capability & TTS Voice Notice */}
          {(!speechSupported || voiceAvailability.notice || speechError) && (
            <div className="w-full space-y-1.5 text-xs text-center">
              {!speechSupported && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  Browser SpeechRecognition is unavailable on this browser. Type below or tap a
                  sample command; spoken voice output still works if supported.
                </div>
              )}
              {voiceAvailability.notice && (
                <div className="px-3 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-700">
                  {voiceAvailability.notice}
                </div>
              )}
              {speechError && (
                <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
                  {speechError}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Conversation History Bubbles */}
        <div
          aria-label="Conversation history"
          className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 max-h-[380px] overflow-y-auto"
        >
          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm sm:text-base leading-relaxed ${
                    isUser
                      ? 'bg-blue-900 text-white rounded-br-md'
                      : 'bg-white border border-slate-200 text-slate-900 rounded-bl-md'
                  }`}
                >
                  {!isUser && msg.statusTag && (
                    <div className="text-[11px] font-semibold text-blue-800 mb-1">
                      DukaanSaathi · {msg.statusTag}
                    </div>
                  )}
                  <div>{msg.text}</div>
                  {msg.billId && (
                    <div className="mt-2.5 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => onOpenBill(msg.billId!)}
                        className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>View / Print Bill</span>
                      </button>
                    </div>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 mt-1 px-1">
                  {isUser ? 'You' : 'Assistant'} ·{' '}
                  {new Date(msg.timestamp).toLocaleTimeString('en-IN', {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            );
          })}
          <div ref={chatEndRef} />
        </div>

        {/* Manual Text Input Fallback */}
        <form onSubmit={handleManualSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={manualInput}
            onChange={(e) => setManualInput(e.target.value)}
            placeholder="Type or reply here (e.g. 'Ramesh ko 500 udhaar add karo' or 'Haan')..."
            className="flex-1 min-h-[48px] rounded-2xl border border-slate-300 bg-white px-4 text-sm sm:text-base focus:border-blue-800 focus:outline-none"
          />
          <button
            type="submit"
            disabled={machineState === 'SAVING'}
            className="min-h-[48px] px-6 py-2.5 rounded-2xl bg-blue-900 hover:bg-blue-800 disabled:bg-slate-300 text-white text-sm font-semibold flex items-center justify-center gap-2 shrink-0"
          >
            <Send className="w-4 h-4" />
            <span>Send</span>
          </button>
        </form>

        {/* Multilingual Quick Example Chips */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="text-xs font-semibold text-slate-500">
            Try Spoken / Text Conversation Examples:
          </div>
          <div className="flex flex-wrap gap-2">
            {CONVERSATION_EXAMPLES.map((ex) => (
              <button
                key={ex.label}
                type="button"
                disabled={machineState === 'SAVING'}
                onClick={() => {
                  handleLanguageChange(ex.lang);
                  handleUserUtterance(ex.text, ex.lang);
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-blue-50 hover:text-blue-900 text-xs sm:text-sm font-medium text-slate-700 transition-colors flex items-center gap-1.5 text-left"
              >
                <Sparkles className="w-3.5 h-3.5 text-blue-800 shrink-0" />
                <span>{ex.label}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Active Transaction Review & Confirmation Card */}
      {pendingDraft && (
        <section
          aria-label="Transaction Review and Confirmation"
          className="bg-white border-2 border-blue-900 rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div>
              <p className="text-xs font-semibold text-blue-800">
                Pending Confirmation · ID: {pendingDraft.draftId}
              </p>
              <h3 className="text-lg font-bold text-slate-900">
                Review:{' '}
                {pendingDraft.intent === 'sale'
                  ? 'Sale & Bill'
                  : pendingDraft.intent === 'repayment'
                    ? 'Udhaar Repayment'
                    : pendingDraft.intent === 'udhaar_add'
                      ? 'Add Customer Udhaar'
                      : pendingDraft.intent === 'purchase'
                        ? 'Stock Purchase'
                        : pendingDraft.intent === 'expense'
                          ? 'Shop Expense'
                          : pendingDraft.intent === 'stock_adjust'
                            ? 'Inventory Stock Update'
                            : pendingDraft.intent === 'product_add'
                              ? 'Add New Product'
                              : 'Needs Clarification'}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setIsEditingDraft((v) => !v)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 self-start"
            >
              <Edit3 className="w-4 h-4" />
              <span>{isEditingDraft ? 'Done Editing' : 'Edit Details'}</span>
            </button>
          </div>

          {pendingDraft.clarifications.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>Clarification Required</span>
              </div>
              <ul className="list-disc pl-5 text-sm text-amber-900 space-y-1">
                {pendingDraft.clarifications.map((c, idx) => (
                  <li key={idx}>{c.prompt}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Summary Grid */}
          {pendingDraft.intent === 'sale' && !isEditingDraft && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                <div className="text-xs text-slate-500">Sale Total</div>
                <div className="text-xl font-bold font-mono-num text-slate-900">
                  {pendingDraft.totalAmount !== null ? formatINR(pendingDraft.totalAmount) : '—'}
                </div>
              </div>
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3">
                <div className="text-xs text-emerald-800">Cash Paid</div>
                <div className="text-xl font-bold font-mono-num text-emerald-800">
                  {formatINR(pendingDraft.cashPaid ?? 0)}
                </div>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3">
                <div className="text-xs text-blue-900">Udhaar Added</div>
                <div className="text-xl font-bold font-mono-num text-blue-900">
                  {formatINR(pendingDraft.udhaarAmount ?? 0)}
                </div>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3">
                <div className="text-xs text-slate-500">Customer</div>
                <div className="text-base font-bold text-slate-900 truncate">
                  {pendingDraft.customerName || 'Select Customer'}
                </div>
              </div>
            </div>
          )}

          {pendingDraft.intent === 'sale' && pendingDraft.items.length > 0 && (
            <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {pendingDraft.items.map((item, idx) => {
                const prod = state.products.find((p) => p.id === item.productId);
                const cur = prod?.stock ?? 0;
                const after = item.quantity ? roundMoney(cur - item.quantity) : cur;
                return (
                  <div
                    key={idx}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <span className="font-semibold text-slate-900">
                      {item.quantity ?? '?'} {item.unit} × {item.productName}
                    </span>
                    <span className="font-mono-num text-xs text-slate-600">
                      Stock: {cur} → {after} {item.unit} ·{' '}
                      <strong className="text-sm text-slate-900">
                        {item.lineTotal !== null ? formatINR(item.lineTotal) : '—'}
                      </strong>
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {pendingDraft.intent === 'repayment' && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex justify-between items-center">
              <div>
                <div className="font-bold text-emerald-950">
                  Repayment from {pendingDraft.customerName || 'Customer'}
                </div>
                <div className="text-xs text-emerald-800">Reduces outstanding udhaar balance</div>
              </div>
              <div className="text-xl font-bold font-mono-num text-emerald-800">
                {pendingDraft.totalAmount ? formatINR(pendingDraft.totalAmount) : '—'}
              </div>
            </div>
          )}

          {pendingDraft.intent === 'udhaar_add' && (
            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 flex justify-between items-center">
              <div>
                <div className="font-bold text-blue-950">
                  Add Udhaar to {pendingDraft.customerName || 'Customer'}
                </div>
                <div className="text-xs text-blue-800">Increases customer udhaar balance</div>
              </div>
              <div className="text-xl font-bold font-mono-num text-blue-950">
                {pendingDraft.totalAmount ? formatINR(pendingDraft.totalAmount) : '—'}
              </div>
            </div>
          )}

          {pendingDraft.intent === 'stock_adjust' && pendingDraft.items[0] && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex justify-between items-center text-sm">
              <span className="font-bold text-slate-900">
                {pendingDraft.stockDeltaDirection === 'deduct' ? 'Deduct' : 'Add'}{' '}
                {pendingDraft.items[0].quantity} {pendingDraft.items[0].unit}{' '}
                {pendingDraft.items[0].productName}
              </span>
              <span className="text-xs text-slate-600">Inventory update</span>
            </div>
          )}

          {pendingDraft.intent === 'product_add' && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex justify-between items-center text-sm">
              <span className="font-bold text-slate-900">
                New Product: {pendingDraft.newProductName} ({pendingDraft.newProductUnit})
              </span>
              <span className="font-bold font-mono-num text-slate-900">
                Selling: {pendingDraft.totalAmount ? formatINR(pendingDraft.totalAmount) : '—'}
              </span>
            </div>
          )}

          {(isEditingDraft || pendingDraft.clarifications.length > 0) && (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Action Type
                  </label>
                  <select
                    value={pendingDraft.intent}
                    onChange={(e) =>
                      updatePendingDraft((p) => ({
                        ...p,
                        intent: e.target.value as ParsedIntentType,
                      }))
                    }
                    className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="sale">Sale &amp; Bill</option>
                    <option value="repayment">Udhaar Repayment</option>
                    <option value="udhaar_add">Add Customer Udhaar</option>
                    <option value="purchase">Stock Purchase</option>
                    <option value="expense">Shop Expense</option>
                    <option value="stock_adjust">Stock Update</option>
                    <option value="product_add">Add New Product</option>
                  </select>
                </div>

                {(pendingDraft.intent === 'sale' ||
                  pendingDraft.intent === 'repayment' ||
                  pendingDraft.intent === 'udhaar_add') && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Customer
                    </label>
                    <select
                      value={pendingDraft.customerId || ''}
                      onChange={(e) => {
                        const cid = e.target.value || null;
                        const c = state.customers.find((x) => x.id === cid);
                        updatePendingDraft((p) => ({
                          ...p,
                          customerId: cid,
                          customerName: c ? c.name : 'Walk-in Customer',
                        }));
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="">
                        {pendingDraft.intent === 'sale'
                          ? 'Walk-in Customer'
                          : 'Select customer...'}
                      </option>
                      {state.customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} (Balance {formatINR(c.outstandingUdhaar)})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {pendingDraft.intent === 'expense' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Expense Category
                    </label>
                    <select
                      value={pendingDraft.expenseCategory}
                      onChange={(e) =>
                        updatePendingDraft((p) => ({
                          ...p,
                          expenseCategory: e.target.value as ExpenseCategory,
                        }))
                      }
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      {EXPENSE_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {pendingDraft.intent !== 'stock_adjust' && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Amount (₹)
                    </label>
                    <input
                      type="number"
                      min="1"
                      value={pendingDraft.totalAmount ?? ''}
                      onChange={(e) => {
                        const amt = parseFloat(e.target.value) || 0;
                        updatePendingDraft((p) => ({
                          ...p,
                          totalAmount: amt,
                          cashPaid: p.intent === 'udhaar_add' ? 0 : amt,
                          udhaarAmount: p.intent === 'udhaar_add' ? amt : 0,
                        }));
                      }}
                      className="w-full min-h-[42px] rounded-xl border border-slate-300 bg-white px-3 text-sm font-mono-num"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {negativeStockWarnings.length > 0 && (
            <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-red-50 border border-red-200 cursor-pointer text-sm text-red-900">
              <input
                type="checkbox"
                checked={allowNegativeStock}
                onChange={(e) => setAllowNegativeStock(e.target.checked)}
                className="mt-1 w-4 h-4 accent-red-700"
              />
              <span>
                <strong>Negative Stock Warning:</strong>{' '}
                {negativeStockWarnings
                  .map((w) => `${w.productName}: ${w.current} → ${w.after} ${w.unit}`)
                  .join(', ')}
                . Tick to confirm saving anyway.
              </span>
            </label>
          )}

          {actionError && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800 font-medium">
              {actionError}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-1">
            <button
              type="button"
              disabled={machineState === 'SAVING'}
              onClick={handleCancelPendingDraft}
              className="min-h-[48px] px-5 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-semibold hover:bg-slate-50 flex items-center justify-center gap-2"
            >
              <XCircle className="w-4 h-4" />
              <span>Cancel (Discard)</span>
            </button>
            <button
              type="button"
              onClick={handleConfirmPendingDraft}
              disabled={pendingDraft.clarifications.length > 0 || machineState === 'SAVING'}
              className="min-h-[48px] px-6 py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>Confirm &amp; Save</span>
            </button>
          </div>
        </section>
      )}

      {/* Persistent Voice Memory Store */}
      <section
        aria-label="Saved Shop Memories"
        className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 space-y-3"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bookmark className="w-5 h-5 text-blue-900 shrink-0" />
            <div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                Saved Shop Memories ({(state.memories || []).length})
              </h3>
              <p className="text-xs text-slate-500">
                Shop hours, supplier schedules, and reminders saved by voice — never mixed with
                transactions.
              </p>
            </div>
          </div>
        </div>

        {(state.memories || []).length === 0 ? (
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-xs sm:text-sm text-slate-600">
            No shop memories saved yet. Try saying &ldquo;Remember that my shop is closed every
            Sunday.&rdquo; or &ldquo;My supplier visits every Monday.&rdquo;
          </div>
        ) : (
          <div className="space-y-2">
            {(state.memories || []).map((mem) => (
              <div
                key={mem.id}
                className="flex items-start justify-between gap-3 bg-slate-50 border border-slate-200 rounded-2xl px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="text-sm sm:text-base font-semibold text-slate-900 break-words">
                    {mem.content}
                  </div>
                  <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-blue-900 uppercase">
                      {mem.category.replace('_', ' ')}
                    </span>
                    <span>·</span>
                    <span>Saved {formatDateTime(mem.updatedAt || mem.createdAt)}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const res = deleteShopMemory(stateRef.current, mem.id);
                    if (res.ok) {
                      stateRef.current = res.state;
                      onStateUpdated(res.state, `Deleted memory: ${mem.content}`);
                    }
                  }}
                  aria-label={`Delete memory: ${mem.content}`}
                  className="min-h-[36px] min-w-[36px] p-2 rounded-xl border border-slate-200 bg-white hover:bg-red-50 hover:border-red-200 text-slate-600 hover:text-red-700 transition-colors shrink-0 flex items-center justify-center"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

