import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  ApiClientError,
  confirmNexoraAction,
  registerAccount,
  sendNexoraMessage,
} from "../api/booksApi";
import { useAuth } from "../context/AuthContext";
import type {
  AdminDashboardStats,
  Book,
  LoanTransaction,
  NexoraChatTurn,
  NexoraConversationContext,
  NexoraFilterPatch,
  NexoraNavigationTarget,
  NexoraQrAttachment,
  PendingNexoraAction,
  RegistrationDraft,
} from "../types/library";
import { copyTextToClipboard } from "../utils/bookHelpers";
import {
  buildConciseSpokenSummary,
  isSpeechSynthesisSupported,
  speakText,
  stopSpeaking,
  useVoiceRecognition,
  type VoiceLanguage,
} from "../utils/voice";
import {
  AlertIcon,
  BookOpenIcon,
  BotIcon,
  CheckIcon,
  CloseIcon,
  CompassIcon,
  CopyIcon,
  EyeIcon,
  EyeOffIcon,
  MicIcon,
  MicOffIcon,
  MinimizeIcon,
  SendIcon,
  ShieldIcon,
  VolumeIcon,
  VolumeOffIcon,
} from "./Icons";
import {
  ResearchCompassPanel,
  type ResearchSessionState,
} from "./ResearchCompassPanel";

interface ChatMessageItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  language?: "en" | "te";
  books?: Book[];
  selectedBook?: Book;
  qrAttachment?: NexoraQrAttachment;
  loans?: LoanTransaction[];
  adminStats?: AdminDashboardStats;
  pendingAction?: PendingNexoraAction | null;
}

interface NexoraAssistantProps {
  onOpenBookDetails: (book: Book) => void;
  onDataChanged: () => void;
  onApplyFilterPatch: (patch: NexoraFilterPatch) => void;
  onNavigate: (target: NexoraNavigationTarget) => void;
  externalPrompt?: { text: string; seq: number } | null;
}

const INITIAL_WELCOME_MESSAGE: ChatMessageItem = {
  id: "nexora-welcome",
  role: "assistant",
  language: "en",
  content:
    "Hello! I'm **NEXORA** — *The AI Brain of NexusLib*.\nAsk anything. Find everything. Let NEXORA do it.\nSpeak or type in English or Telugu to search books, control catalogue filters, check loans, register or sign in, and manage library operations.",
};

function renderFormattedText(text: string) {
  return text.split("\n").map((line, idx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g);
    return (
      <p key={idx} className="nexora-msg-line">
        {parts.map((part, pIdx) => {
          if (part.startsWith("**") && part.endsWith("**")) {
            return <strong key={pIdx}>{part.slice(2, -2)}</strong>;
          }
          if (part.startsWith("*") && part.endsWith("*")) {
            return <em key={pIdx}>{part.slice(1, -1)}</em>;
          }
          return <span key={pIdx}>{part}</span>;
        })}
      </p>
    );
  });
}

export function NexoraAssistant({
  onOpenBookDetails,
  onDataChanged,
  onApplyFilterPatch,
  onNavigate,
  externalPrompt,
}: NexoraAssistantProps) {
  const { user, login, refreshProfile } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [assistantMode, setAssistantMode] = useState<"chat" | "research">("chat");
  const [researchSession, setResearchSession] = useState<ResearchSessionState>({
    data: null,
    lastQuery: "",
    activeTab: "overview",
  });
  const [researchIncomingPrompt, setResearchIncomingPrompt] = useState<{
    text: string;
    seq: number;
  } | null>(null);
  const researchSeqRef = useRef(0);
  const researchSubmitRef = useRef<(q: string) => Promise<void>>(async () => {});

  const [messages, setMessages] = useState<ChatMessageItem[]>([
    INITIAL_WELCOME_MESSAGE,
  ]);
  const [context, setContext] = useState<NexoraConversationContext>({});
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [copiedQrId, setCopiedQrId] = useState<string | null>(null);

  // Voice & TTS states
  const [voiceLang, setVoiceLang] = useState<VoiceLanguage>("en-US");
  const [voicePlaybackEnabled, setVoicePlaybackEnabled] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);
  const ttsSupported = isSpeechSynthesisSupported();

  const preVoiceInputRef = useRef("");
  const handleSendRef = useRef<(overrideText?: string) => Promise<void>>(async () => {});

  const voice = useVoiceRecognition({
    language: voiceLang,
    onTranscript: (text) => {
      setInput(text);
    },
    onAutoSubmit: (finalText) => {
      const cleaned = finalText.trim();
      if (!cleaned) return;
      setInput("");
      void handleUnifiedSubmit(cleaned);
    },
    onCancel: () => {
      setInput(preVoiceInputRef.current);
    },
  });

  // Protected auth UI states (passwords are NEVER captured by mic, sent to AI, or stored in chat history)
  const [loginEmailPrompt, setLoginEmailPrompt] = useState<string | null>(null);
  const [loginPassword, setLoginPassword] = useState("");
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  const [registerDraftPrompt, setRegisterDraftPrompt] =
    useState<RegistrationDraft | null>(null);
  const [registerPassword, setRegisterPassword] = useState("");
  const [showRegisterPwd, setShowRegisterPwd] = useState(false);
  const [registerConfirmReady, setRegisterConfirmReady] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authWidgetError, setAuthWidgetError] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [
    isOpen,
    messages,
    isLoading,
    loginEmailPrompt,
    registerDraftPrompt,
    registerConfirmReady,
    voice.status,
  ]);

  useEffect(() => {
    return () => {
      stopSpeaking();
    };
  }, []);

  const lastExternalSeqRef = useRef(0);
  useEffect(() => {
    if (
      externalPrompt &&
      externalPrompt.seq > lastExternalSeqRef.current &&
      externalPrompt.text.trim()
    ) {
      lastExternalSeqRef.current = externalPrompt.seq;
      setIsOpen(true);
      void handleSendRef.current(externalPrompt.text);
    }
  }, [externalPrompt]);

  const speakIfAllowed = (
    msgId: string,
    reply: string,
    lang: "en" | "te",
    books?: Book[]
  ) => {
    if (!voicePlaybackEnabled || voice.status === "listening" || !ttsSupported) {
      return;
    }
    const summary = buildConciseSpokenSummary(reply, {
      ...(books ? { booksCount: books.length, topBookTitle: books[0]?.title } : {}),
    });
    if (!summary) return;
    speakText(summary, lang, {
      onStart: () => setSpeakingMsgId(msgId),
      onEnd: () => setSpeakingMsgId((c) => (c === msgId ? null : c)),
      onError: () => setSpeakingMsgId((c) => (c === msgId ? null : c)),
    });
  };

  const appendMessage = (
    item: Omit<ChatMessageItem, "id">,
    speakOptions?: { autoSpeak?: boolean }
  ): string => {
    const id = `nx-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setMessages((prev) => [...prev, { ...item, id }]);
    if (speakOptions?.autoSpeak && item.role === "assistant") {
      speakIfAllowed(id, item.content, item.language ?? "en", item.books);
    }
    return id;
  };

  const handleToggleSpeechForMessage = (msg: ChatMessageItem) => {
    if (speakingMsgId === msg.id) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    if (voice.status === "listening") {
      voice.stopListening();
    }
    const summary = buildConciseSpokenSummary(msg.content, {
      ...(msg.books
        ? { booksCount: msg.books.length, topBookTitle: msg.books[0]?.title }
        : {}),
    });
    if (!summary) return;
    speakText(summary, msg.language ?? "en", {
      onStart: () => setSpeakingMsgId(msg.id),
      onEnd: () => setSpeakingMsgId((c) => (c === msg.id ? null : c)),
      onError: () => setSpeakingMsgId((c) => (c === msg.id ? null : c)),
    });
  };

  const handleToggleAutoPlayback = () => {
    if (voicePlaybackEnabled) {
      stopSpeaking();
      setSpeakingMsgId(null);
      setVoicePlaybackEnabled(false);
    } else {
      setVoicePlaybackEnabled(true);
    }
  };

  const buildSanitizedHistory = (): NexoraChatTurn[] =>
    messages
      .filter((m) => m.id !== "nexora-welcome")
      .slice(-10)
      .map((m) => ({
        role: m.role,
        content: m.content,
      }));

  const handleSubmitRegistration = async () => {
    if (!registerDraftPrompt || !registerPassword) return;
    setAuthWidgetError(null);
    setAuthSubmitting(true);
    try {
      await registerAccount({
        name: registerDraftPrompt.name ?? "",
        email: registerDraftPrompt.email ?? "",
        password: registerPassword,
        role: registerDraftPrompt.role ?? "STUDENT",
        ...(registerDraftPrompt.memberId
          ? { memberId: registerDraftPrompt.memberId }
          : {}),
        ...(registerDraftPrompt.department
          ? { department: registerDraftPrompt.department }
          : {}),
      });

      setRegisterPassword("");
      setRegisterDraftPrompt(null);
      setRegisterConfirmReady(false);
      setContext((prev) => ({ ...prev, registrationDraft: null }));

      appendMessage(
        {
          role: "assistant",
          language: "en",
          content:
            "Your NexusLib account has been successfully registered. You can now log in.",
        },
        { autoSpeak: true }
      );
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : "Registration failed. Please check your details and try again.";
      setAuthWidgetError(msg);
      appendMessage(
        {
          role: "assistant",
          language: "en",
          content: `Registration could not be completed: ${msg}`,
        },
        { autoSpeak: true }
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCancelRegistration = () => {
    setRegisterPassword("");
    setRegisterDraftPrompt(null);
    setRegisterConfirmReady(false);
    setAuthWidgetError(null);
    setContext((prev) => ({ ...prev, registrationDraft: null }));
    appendMessage({
      role: "assistant",
      language: "en",
      content: "Registration cancelled. Your password was cleared and no account was created.",
    });
  };

  const handleSend = async (overrideText?: string) => {
    if (voice.status === "listening" && !overrideText) {
      voice.stopWithoutSubmit();
    }
    const trimmed = (overrideText ?? input).trim();
    if (!trimmed || isLoading) return;

    // Allow conversational confirmation/cancellation during final registration summary
    if (registerDraftPrompt && registerConfirmReady) {
      if (!overrideText) setInput("");
      appendMessage({ role: "user", content: trimmed });
      if (/^(yes|yeah|confirm|confirmed|proceed|ok|okay)\b/i.test(trimmed)) {
        await handleSubmitRegistration();
        return;
      }
      if (/^(no|cancel|stop|abort)\b/i.test(trimmed)) {
        handleCancelRegistration();
        return;
      }
      appendMessage({
        role: "assistant",
        language: "en",
        content:
          'Please click **Confirm & Register** or reply **"confirm"** to create your account (or **"cancel"** to abort).',
      });
      return;
    }

    if (!overrideText) {
      setInput("");
    }
    appendMessage({ role: "user", content: trimmed });
    setIsLoading(true);

    try {
      const res = await sendNexoraMessage({
        message: trimmed,
        history: buildSanitizedHistory(),
        context,
      });

      setContext(res.context);

      if (res.filterPatch) {
        onApplyFilterPatch(res.filterPatch);
      }

      if (res.uiAction?.type === "NAVIGATE" && res.uiAction.navigation) {
        if (
          res.uiAction.navigation.kind === "book_details" &&
          res.selectedBook?.book
        ) {
          onOpenBookDetails(res.selectedBook.book);
        } else {
          onNavigate(res.uiAction.navigation);
        }
      } else if (res.uiAction?.type === "SWITCH_MODE" && res.uiAction.targetMode) {
        if (res.uiAction.targetMode === "research") {
          setAssistantMode("research");
          if (res.uiAction.researchPrompt) {
            setResearchIncomingPrompt({
              text: res.uiAction.researchPrompt,
              seq: ++researchSeqRef.current,
            });
          }
        } else {
          setAssistantMode("chat");
        }
      } else if (res.uiAction?.type === "REQUEST_LOGIN_PASSWORD" && res.uiAction.email) {
        setLoginEmailPrompt(res.uiAction.email);
        setLoginPassword("");
        setAuthWidgetError(null);
      } else if (
        res.uiAction?.type === "REQUEST_REGISTER_PASSWORD" &&
        res.uiAction.registrationDraft
      ) {
        setRegisterDraftPrompt(res.uiAction.registrationDraft);
        setRegisterPassword("");
        setRegisterConfirmReady(false);
        setAuthWidgetError(null);
      }

      appendMessage(
        {
          role: "assistant",
          content: res.reply,
          language: res.language ?? "en",
          ...(res.books ? { books: res.books } : {}),
          ...(res.selectedBook ? { selectedBook: res.selectedBook.book } : {}),
          ...(res.qrAttachment ? { qrAttachment: res.qrAttachment } : {}),
          ...(res.loans ? { loans: res.loans } : {}),
          ...(res.adminStats ? { adminStats: res.adminStats } : {}),
          ...(res.pendingAction ? { pendingAction: res.pendingAction } : {}),
        },
        { autoSpeak: true }
      );
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : "NEXORA encountered an error reaching the NexusLib server.";
      appendMessage(
        {
          role: "assistant",
          language: "en",
          content: msg,
        },
        { autoSpeak: true }
      );
    } finally {
      setIsLoading(false);
    }
  };
  handleSendRef.current = handleSend;

  const handleConfirmPending = async (action: PendingNexoraAction) => {
    setIsLoading(true);
    try {
      const res = await confirmNexoraAction({
        pendingAction: action,
        context,
      });
      setContext(res.context);
      appendMessage(
        {
          role: "assistant",
          language: res.language ?? "en",
          content: res.reply,
          ...(res.loans ? { loans: res.loans } : {}),
        },
        { autoSpeak: true }
      );
      await refreshProfile();
      onDataChanged();
    } catch (err) {
      appendMessage({
        role: "assistant",
        language: "en",
        content:
          err instanceof ApiClientError ? err.message : "Action could not be completed.",
      });
    } finally {
      setIsLoading(false);
    }
  };
  handleSendRef.current = handleSend;

  const handleCancelPending = () => {
    setContext((prev) => ({ ...prev, pendingAction: null }));
    appendMessage({
      role: "assistant",
      language: "en",
      content: "Action cancelled. No changes were made.",
    });
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!loginEmailPrompt || !loginPassword) return;
    setAuthWidgetError(null);
    setAuthSubmitting(true);
    try {
      const signedInUser = await login(loginEmailPrompt, loginPassword);
      setLoginPassword("");
      setLoginEmailPrompt(null);
      appendMessage(
        {
          role: "assistant",
          language: "en",
          content: `Signed in successfully as **${signedInUser.name}** (${signedInUser.role}). Your session is now active—how can I assist you?`,
        },
        { autoSpeak: true }
      );
      onDataChanged();
    } catch (err) {
      setAuthWidgetError(
        err instanceof ApiClientError ? err.message : "Login failed."
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleRegisterPasswordNext = (e: FormEvent) => {
    e.preventDefault();
    if (registerPassword.length < 8) {
      setAuthWidgetError("Password must be at least 8 characters.");
      return;
    }
    setAuthWidgetError(null);
    setRegisterConfirmReady(true);
  };

  const handleCopyToken = async (copyId: string, token: string) => {
    const ok = await copyTextToClipboard(token);
    if (ok) {
      setCopiedQrId(copyId);
      setTimeout(() => {
        setCopiedQrId((curr) => (curr === copyId ? null : curr));
      }, 2000);
    }
  };

  const handleUnifiedSubmit = async (overrideText?: string) => {
    const trimmed = (overrideText ?? input).trim();
    if (!trimmed) return;

    if (assistantMode === "research") {
      if (
        /\b(open|switch\s*to|back\s*to|return\s*to|go\s*to)\s+nexora\b/i.test(
          trimmed
        ) ||
        /nexora\s*(కి\s*(వెళ్ల|వెళ్ళు)|తెరవ|ఓపెన్)/i.test(trimmed)
      ) {
        if (!overrideText) setInput("");
        setAssistantMode("chat");
        return;
      }
      if (!overrideText) setInput("");
      await researchSubmitRef.current(trimmed);
      return;
    }

    await handleSend(overrideText);
  };

  const handleResetChat = () => {
    stopSpeaking();
    setSpeakingMsgId(null);
    if (assistantMode === "research") {
      setResearchSession({
        data: null,
        lastQuery: "",
        activeTab: "overview",
      });
      return;
    }
    setMessages([INITIAL_WELCOME_MESSAGE]);
    setContext({});
    setLoginEmailPrompt(null);
    setLoginPassword("");
    setRegisterDraftPrompt(null);
    setRegisterPassword("");
    setRegisterConfirmReady(false);
    setAuthWidgetError(null);
  };

  const handleMicToggle = () => {
    if (voice.status === "listening") {
      voice.finishListening();
    } else {
      preVoiceInputRef.current = input;
      voice.startListening();
    }
  };

  const starterPrompts = user
    ? user.role === "ADMIN"
      ? [
          "Show library statistics",
          "Find books about machine learning",
          "Show overdue loans",
        ]
      : [
          "Show my active loans",
          "Find available Python books",
          "What is my loan duration policy?",
        ]
    : [
        "Find books about machine learning",
        "I want to register in NexusLib",
        "Login to my NexusLib account",
      ];

  return (
    <div className="nexora-root">
      {!isOpen && (
        <button
          type="button"
          className="nexora-fab"
          onClick={() => setIsOpen(true)}
          aria-label="Open NEXORA — The AI Brain of NexusLib"
          title="NEXORA Voice — Speak to Your Library"
        >
          <BotIcon className="nexora-fab-icon" />
          <span className="nexora-fab-badge">NEXORA</span>
        </button>
      )}

      {isOpen && (
        <section
          className="nexora-window"
          role="dialog"
          aria-label={
            assistantMode === "research"
              ? "Nexus Research Compass"
              : "NEXORA — The AI Brain of NexusLib"
          }
        >
          <header className="nexora-header">
            <div className="nexora-brand">
              <div className="nexora-avatar" aria-hidden="true">
                {assistantMode === "research" ? (
                  <CompassIcon className="icon-md" />
                ) : (
                  <BotIcon className="icon-md" />
                )}
              </div>
              <div>
                <div className="nexora-name-row">
                  <strong className="nexora-name">
                    {assistantMode === "research"
                      ? "Research Compass"
                      : "NEXORA"}
                  </strong>
                  <span className="nexora-role-chip">
                    {user ? user.role : "VISITOR"}
                  </span>
                </div>
                <p className="nexora-identity">
                  {assistantMode === "research"
                    ? "Nexus Research Compass"
                    : "The AI Brain of NexusLib"}
                </p>
                <p className="nexora-tagline">
                  {assistantMode === "research"
                    ? "From curiosity to research discovery."
                    : "NEXORA Voice · Speak to Your Library"}
                </p>
              </div>
            </div>

            <div className="nexora-header-right">
              <div className="nexora-header-actions">
                {ttsSupported && (
                  <button
                    type="button"
                    className={`nexora-icon-btn ${
                      voicePlaybackEnabled ? "active-voice" : ""
                    }`}
                    onClick={handleToggleAutoPlayback}
                    title={
                      voicePlaybackEnabled
                        ? "Mute automatic spoken responses"
                        : "Enable automatic spoken responses"
                    }
                    aria-label={
                      voicePlaybackEnabled
                        ? "Mute spoken responses"
                        : "Enable spoken responses"
                    }
                    aria-pressed={voicePlaybackEnabled}
                  >
                    {voicePlaybackEnabled ? (
                      <VolumeIcon className="icon-xs" />
                    ) : (
                      <VolumeOffIcon className="icon-xs" />
                    )}
                  </button>
                )}
                <button
                  type="button"
                  className="nexora-icon-btn"
                  onClick={handleResetChat}
                  title={
                    assistantMode === "research"
                      ? "Start new research session"
                      : "Start new conversation"
                  }
                  aria-label="New conversation"
                >
                  New
                </button>
                <button
                  type="button"
                  className="nexora-icon-btn"
                  onClick={() => setIsOpen(false)}
                  title="Minimize NEXORA"
                  aria-label="Minimize NEXORA"
                >
                  <MinimizeIcon className="icon-xs" />
                </button>
                <button
                  type="button"
                  className="nexora-icon-btn"
                  onClick={() => {
                    stopSpeaking();
                    setIsOpen(false);
                  }}
                  title="Close NEXORA"
                  aria-label="Close NEXORA"
                >
                  <CloseIcon className="icon-xs" />
                </button>
              </div>

              <button
                type="button"
                className={`nexora-mode-switch-btn ${
                  assistantMode === "research" ? "is-research" : ""
                }`}
                onClick={() =>
                  setAssistantMode((prev) =>
                    prev === "chat" ? "research" : "chat"
                  )
                }
                title={
                  assistantMode === "chat" ? "Research Compass" : "NEXORA AI"
                }
                aria-label={
                  assistantMode === "chat" ? "Research Compass" : "NEXORA AI"
                }
              >
                {assistantMode === "chat" ? (
                  <>
                    <CompassIcon className="icon-xs" />
                    <span>Compass</span>
                  </>
                ) : (
                  <>
                    <BotIcon className="icon-xs" />
                    <span>NEXORA AI</span>
                  </>
                )}
              </button>
            </div>
          </header>

          {assistantMode === "research" ? (
            <ResearchCompassPanel
              session={researchSession}
              onSessionChange={setResearchSession}
              incomingPrompt={researchIncomingPrompt}
              onOpenBookDetails={onOpenBookDetails}
              onQuickSubmitExternalRef={researchSubmitRef}
              isLoading={isLoading}
              setIsLoading={setIsLoading}
            />
          ) : (
            <div className="nexora-messages">
            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`nexora-msg ${msg.role === "user" ? "user" : "assistant"}`}
              >
                <div className="nexora-bubble">
                  {renderFormattedText(msg.content)}

                  {msg.role === "assistant" && ttsSupported && (
                    <div className="nexora-msg-voice-row">
                      <button
                        type="button"
                        className="nexora-speak-btn"
                        onClick={() => handleToggleSpeechForMessage(msg)}
                        aria-label={
                          speakingMsgId === msg.id
                            ? "Stop reading response"
                            : "Listen to response"
                        }
                      >
                        {speakingMsgId === msg.id ? (
                          <>
                            <VolumeOffIcon className="icon-xs" />
                            <span>Stop Audio</span>
                          </>
                        ) : (
                          <>
                            <VolumeIcon className="icon-xs" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {msg.books && msg.books.length > 0 && (
                    <div className="nexora-cards-list">
                      {msg.books.map((book) => (
                        <div key={book.id} className="nexora-mini-book">
                          <div className="nexora-mini-book-info">
                            <strong>{book.title}</strong>
                            <span>
                              {book.author} · {book.category}
                            </span>
                            <span
                              className={`availability-pill ${
                                book.availability.status === "available"
                                  ? "avail-available"
                                  : book.availability.status === "limited"
                                    ? "avail-limited"
                                    : "avail-unavailable"
                              }`}
                            >
                              {book.availability.label}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            onClick={() => onOpenBookDetails(book)}
                          >
                            <BookOpenIcon className="icon-xs" />
                            <span>Details</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.selectedBook && !msg.books && (
                    <div className="nexora-inline-actions">
                      <button
                        type="button"
                        className="secondary-btn btn-sm"
                        onClick={() => onOpenBookDetails(msg.selectedBook!)}
                      >
                        <BookOpenIcon className="icon-xs" />
                        <span>Open Book Details</span>
                      </button>
                    </div>
                  )}

                  {msg.qrAttachment && (
                    <div className="nexora-qr-card">
                      <img
                        src={msg.qrAttachment.qrPngDataUrl}
                        alt={`QR code for ${msg.qrAttachment.copyCode}`}
                        className="nexora-qr-img"
                      />
                      <span className="detail-copy-cond">
                        Copy <strong>{msg.qrAttachment.copyCode}</strong> (
                        {msg.qrAttachment.status})
                      </span>
                      <div className="qr-token-copy-row">
                        <code className="qr-preview-token">
                          {msg.qrAttachment.qrToken}
                        </code>
                        <button
                          type="button"
                          className="secondary-btn btn-sm copy-token-btn"
                          onClick={() =>
                            void handleCopyToken(
                              msg.qrAttachment!.copyId,
                              msg.qrAttachment!.qrToken
                            )
                          }
                        >
                          {copiedQrId === msg.qrAttachment.copyId ? (
                            <>
                              <CheckIcon className="icon-xs" />
                              <span>Copied!</span>
                            </>
                          ) : (
                            <>
                              <CopyIcon className="icon-xs" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {msg.adminStats && (
                    <div className="nexora-stats-grid">
                      <div>
                        <span>Titles</span>
                        <strong>{msg.adminStats.booksCount}</strong>
                      </div>
                      <div>
                        <span>Avail Copies</span>
                        <strong>
                          {msg.adminStats.copies.available}/
                          {msg.adminStats.copies.total}
                        </strong>
                      </div>
                      <div>
                        <span>Active Loans</span>
                        <strong>{msg.adminStats.loans.active}</strong>
                      </div>
                      <div>
                        <span>Users</span>
                        <strong>{msg.adminStats.users.total}</strong>
                      </div>
                    </div>
                  )}

                  {msg.pendingAction &&
                    context.pendingAction?.type === msg.pendingAction.type && (
                      <div className="nexora-confirm-card">
                        <p>{msg.pendingAction.summary}</p>
                        <div className="nexora-inline-actions">
                          <button
                            type="button"
                            className="primary-btn btn-sm"
                            disabled={isLoading}
                            onClick={() =>
                              void handleConfirmPending(msg.pendingAction!)
                            }
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            className="secondary-btn btn-sm"
                            disabled={isLoading}
                            onClick={handleCancelPending}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                </div>
              </div>
            ))}

            {messages.length === 1 && !isLoading && (
              <div className="nexora-starters">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="example-chip"
                    onClick={() => void handleSend(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {loginEmailPrompt && (
              <form className="nexora-auth-widget" onSubmit={handleLoginSubmit}>
                <div className="nexora-auth-head">
                  <ShieldIcon className="icon-xs" />
                  <span>Secure Sign In ({loginEmailPrompt})</span>
                </div>
                {authWidgetError && (
                  <p className="nexora-widget-err">{authWidgetError}</p>
                )}
                <div className="password-input-wrap">
                  <input
                    type={showLoginPwd ? "text" : "password"}
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter password securely..."
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowLoginPwd((v) => !v)}
                    aria-label={showLoginPwd ? "Hide password" : "Show password"}
                  >
                    {showLoginPwd ? (
                      <EyeOffIcon className="icon-xs" />
                    ) : (
                      <EyeIcon className="icon-xs" />
                    )}
                  </button>
                </div>
                <div className="nexora-inline-actions">
                  <button
                    type="submit"
                    className="primary-btn btn-sm"
                    disabled={authSubmitting}
                  >
                    {authSubmitting ? "Signing in..." : "Sign In"}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn btn-sm"
                    onClick={() => {
                      setLoginEmailPrompt(null);
                      setLoginPassword("");
                      setAuthWidgetError(null);
                    }}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {registerDraftPrompt && !registerConfirmReady && (
              <form
                className="nexora-auth-widget"
                onSubmit={handleRegisterPasswordNext}
              >
                <div className="nexora-auth-head">
                  <ShieldIcon className="icon-xs" />
                  <span>Protected Password Setup</span>
                </div>
                {authWidgetError && (
                  <p className="nexora-widget-err">{authWidgetError}</p>
                )}
                <div className="password-input-wrap">
                  <input
                    type={showRegisterPwd ? "text" : "password"}
                    required
                    minLength={8}
                    value={registerPassword}
                    onChange={(e) => setRegisterPassword(e.target.value)}
                    placeholder="Create password (min 8 chars)..."
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowRegisterPwd((v) => !v)}
                    aria-label={
                      showRegisterPwd ? "Hide password" : "Show password"
                    }
                  >
                    {showRegisterPwd ? (
                      <EyeOffIcon className="icon-xs" />
                    ) : (
                      <EyeIcon className="icon-xs" />
                    )}
                  </button>
                </div>
                <div className="nexora-inline-actions">
                  <button type="submit" className="primary-btn btn-sm">
                    Review Summary
                  </button>
                  <button
                    type="button"
                    className="secondary-btn btn-sm"
                    onClick={handleCancelRegistration}
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {registerDraftPrompt && registerConfirmReady && (
              <div className="nexora-auth-widget">
                <div className="nexora-auth-head">
                  <ShieldIcon className="icon-xs" />
                  <span>Confirm Registration Details</span>
                </div>
                {authWidgetError && (
                  <p className="nexora-widget-err">{authWidgetError}</p>
                )}
                <dl className="nexora-reg-summary">
                  <div>
                    <dt>Name</dt>
                    <dd>{registerDraftPrompt.name}</dd>
                  </div>
                  <div>
                    <dt>Email</dt>
                    <dd>{registerDraftPrompt.email}</dd>
                  </div>
                  <div>
                    <dt>Role</dt>
                    <dd>{registerDraftPrompt.role}</dd>
                  </div>
                  <div>
                    <dt>Member ID</dt>
                    <dd>{registerDraftPrompt.memberId || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt>Department</dt>
                    <dd>{registerDraftPrompt.department || "Not provided"}</dd>
                  </div>
                  <div>
                    <dt>Password</dt>
                    <dd>•••••••• (secured)</dd>
                  </div>
                </dl>
                <div className="nexora-inline-actions">
                  <button
                    type="button"
                    className="primary-btn btn-sm"
                    disabled={authSubmitting}
                    onClick={() => void handleSubmitRegistration()}
                  >
                    {authSubmitting ? "Registering..." : "Confirm & Register"}
                  </button>
                  <button
                    type="button"
                    className="secondary-btn btn-sm"
                    disabled={authSubmitting}
                    onClick={handleCancelRegistration}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {isLoading && (
              <div className="nexora-msg assistant">
                <div className="nexora-bubble nexora-typing">
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span className="typing-dot" />
                  <span>NEXORA is thinking...</span>
                </div>
              </div>
            )}

            <div ref={scrollEndRef} />
            </div>
          )}

          {(voice.status === "listening" || voice.errorMessage) && (
            <div
              className={`nexora-voice-strip ${
                voice.errorMessage ? "voice-error" : "voice-listening"
              }`}
              role="status"
            >
              {voice.status === "listening" && (
                <>
                  <span className="voice-pulse-dot" aria-hidden="true" />
                  <span>
                    Listening continuously ({voiceLang === "te-IN" ? "తెలుగు" : "EN"}) — pause or finish...
                  </span>
                  <div className="voice-bar-actions">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={voice.finishListening}
                    >
                      Finish
                    </button>
                    <button
                      type="button"
                      className="link-btn muted"
                      onClick={voice.cancelListening}
                    >
                      Cancel
                    </button>
                  </div>
                </>
              )}
              {voice.errorMessage && (
                <>
                  <AlertIcon className="icon-xs" />
                  <span>{voice.errorMessage}</span>
                  <button
                    type="button"
                    className="link-btn"
                    onClick={voice.clearError}
                  >
                    Dismiss
                  </button>
                </>
              )}
            </div>
          )}

          <form
            className="nexora-input-bar"
            onSubmit={(e) => {
              e.preventDefault();
              void handleUnifiedSubmit();
            }}
          >
            <select
              className="voice-lang-select compact"
              value={voiceLang}
              onChange={(e) => setVoiceLang(e.target.value as VoiceLanguage)}
              aria-label="NEXORA voice language"
              title="Voice language (English / Telugu)"
              disabled={voice.status === "listening" || isLoading}
            >
              <option value="en-US">EN</option>
              <option value="te-IN">తె</option>
            </select>

            <input
              type="text"
              value={input}
              maxLength={800}
              onChange={(e) => setInput(e.target.value)}
              placeholder={
                voice.status === "listening"
                  ? "Listening... speak now"
                  : assistantMode === "research"
                    ? "Describe research interests or topic..."
                    : "Speak or type to NEXORA..."
              }
              aria-label={
                assistantMode === "research"
                  ? "Ask Research Compass"
                  : "Message NEXORA"
              }
              disabled={isLoading}
            />

            <button
              type="button"
              className={`voice-mic-btn ${
                voice.status === "listening" ? "listening" : ""
              }`}
              onClick={handleMicToggle}
              disabled={isLoading}
              aria-label={
                voice.status === "listening"
                  ? "Stop voice recording"
                  : "Speak to NEXORA"
              }
              aria-pressed={voice.status === "listening"}
              title={
                voice.supported
                  ? voice.status === "listening"
                    ? "Stop recording"
                    : "Speak to NEXORA"
                  : "Speech recognition unavailable in this browser"
              }
            >
              {voice.status === "listening" ? (
                <MicOffIcon className="icon-sm" />
              ) : (
                <MicIcon className="icon-sm" />
              )}
            </button>

            <button
              type="submit"
              className="nexora-send-btn"
              disabled={isLoading || input.trim().length === 0}
              aria-label="Send message to NEXORA"
            >
              <SendIcon className="icon-sm" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
