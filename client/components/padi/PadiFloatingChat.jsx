import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ChevronDown, HelpCircle, Loader2, Send, ShieldAlert, X } from "lucide-react";
import PadiLauncherIcon from "@/assets/padi/padi-launcher.svg?react";
import PadiAvatarIcon from "@/assets/padi/padi-avatar.svg?react";
import useCloudfunc from "@/components/useCloudfunc";
import {
  ASSISTANT_NAME,
  PADI_FAQ_ITEMS,
  PADI_WELCOME_GREETING,
  shouldShowAvatarForMessage,
} from "@/lib/padiConfig";
import { formatNaira } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const QUICK_STARTERS = [
  { label: "Tell me about PayWaka", category: null },
  { label: "I no see my MTN data", category: "vtu_not_delivered" },
  { label: "My electricity token never drop", category: "electricity_token_missing" },
  { label: "Dem debit me twice", category: "double_charge" },
];

/**
 * Floating Padi AI Triage Launcher & Chat Drawer.
 * - Launcher: 52px mobile / 56px desktop fixed bottom-right above bottom nav & safe-area inset.
 * - Header: 36px Padi avatar beside shared ASSISTANT_NAME.
 * - Messages: 28px avatar shown only on the first message of each consecutive Padi group.
 * - Welcome: 72px Padi avatar with PADI_WELCOME_GREETING.
 */
export default function PadiFloatingChat() {
  const navigate = useNavigate();
  const { padiChat } = useCloudfunc();

  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("chat");
  const [openFaqId, setOpenFaqId] = useState(PADI_FAQ_ITEMS[0]?.id || null);
  const [openInlineFaqKey, setOpenInlineFaqKey] = useState(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState([]);
  const [refDrafts, setRefDrafts] = useState({});

  const listEndRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    listEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isOpen]);

  const sendToPadi = async ({
    note,
    pickedTxnId = null,
    paymentRef = null,
    category = null,
    confirmSecurityLock = false,
  }) => {
    const clean = String(note || "").trim();
    if ((!clean && !pickedTxnId && !paymentRef && !confirmSecurityLock) || sending) return;

    if (!pickedTxnId && !paymentRef && !confirmSecurityLock) {
      setMessages((prev) => [
        ...prev,
        { id: `u_${Date.now()}`, sender: "user", text: clean },
      ]);
      setInput("");
    }

    setSending(true);
    try {
      const res = await padiChat({
        message: clean,
        pickedTxnId: pickedTxnId || null,
        paymentRef: paymentRef || null,
        category: category || null,
        confirmSecurityLock: Boolean(confirmSecurityLock),
      });

      if (res?.needsTxnSelection && Array.isArray(res.recentTransactions)) {
        setMessages((prev) => [
          ...prev,
          {
            id: `p_pick_${Date.now()}`,
            sender: "padi",
            text: "No wahala — pick the transaction wey get this issue so I fit verify with provider, or enter a deposit payment reference below:",
            recentTransactions: res.recentTransactions,
            allowReferenceCheck: true,
            pendingNote: clean,
          },
        ]);
      } else {
        const replyText =
          res?.message ||
          `${ASSISTANT_NAME} checked your request.`;
        const nextMsgs = [
          {
            id: `p_res_${Date.now()}`,
            sender: "padi",
            text: replyText,
            disputeId: res?.disputeId || null,
            status: res?.status || null,
            pendingNote: res?.pendingNote || clean,
            requiresSecurityConfirmation: Boolean(res?.requiresSecurityConfirmation),
            needsReference: Boolean(res?.needsReference),
            clarificationChips: Array.isArray(res?.clarificationChips)
              ? res.clarificationChips
              : Array.isArray(res?.quickChips)
                ? res.quickChips
                : [],
            faqItems: Array.isArray(res?.faqItems) ? res.faqItems : [],
          },
        ];
        if (
          res?.disputeId &&
          ["escalated", "auto_resolved", "awaiting_provider"].includes(res?.status)
        ) {
          nextMsgs.push({
            id: `p_meta_${Date.now() + 1}`,
            sender: "padi",
            text:
              res.status === "escalated"
                ? `Ticket ${res.disputeId} is with PayWaka Support. You can track live updates in ${ASSISTANT_NAME} Tickets.`
                : res.status === "awaiting_provider"
                  ? `Ticket ${res.disputeId} is queued for automatic provider re-check.`
                  : `Ticket ${res.disputeId} is settled. Need anything else?`,
            showTicketsLink: true,
          });
        }
        setMessages((prev) => [...prev, ...nextMsgs]);
      }
    } catch (err) {
      const msg =
        err?.message || `${ASSISTANT_NAME} could not reach support right now.`;
      toast.error(msg);
      setMessages((prev) => [
        ...prev,
        { id: `p_err_${Date.now()}`, sender: "padi", text: msg },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    sendToPadi({ note: input });
  };

  return (
    <>
      {isOpen && (
        <section
          role="dialog"
          aria-label={`${ASSISTANT_NAME} AI Support Chat`}
          data-testid="padi-chat-panel"
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden rounded-card border border-border bg-card/95 backdrop-blur-2xl shadow-card",
            "inset-x-3 bottom-[calc(var(--bottom-nav-h)+0.75rem+env(safe-area-inset-bottom,0px))] max-h-[72dvh]",
            "md:inset-x-auto md:right-6 md:w-[380px] md:max-w-[calc(100vw-3rem)] md:h-[520px] md:max-h-[calc(100vh-11rem)]",
            "lg:bottom-[5.5rem] lg:max-h-[calc(100vh-7.5rem)]",
          )}
        >
          {/* Chat Header: 36px Padi avatar beside name */}
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border bg-panel/75 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <PadiAvatarIcon
                aria-hidden="true"
                data-testid="padi-header-avatar"
                className="w-9 h-9 shrink-0 rounded-full"
              />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-sm font-extrabold tracking-tight text-foreground truncate">
                    {ASSISTANT_NAME}
                  </h2>
                  <span className="pw-chip-brand text-[10px] px-2 py-0.5 leading-none">
                    AI Triage
                  </span>
                </div>
                <p className="text-[11px] text-muted-foreground truncate">
                  PayWaka Guide &amp; Instant Triage
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false);
                  navigate("/support/disputes");
                }}
                className="text-[11px] font-semibold text-brand-400 hover:underline px-2 py-1 rounded-panel"
              >
                Tickets
              </button>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label={`Close ${ASSISTANT_NAME} chat`}
                className="pw-tap pw-pressable inline-flex items-center justify-center rounded-panel hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Chat vs FAQs Switcher */}
          <div className="px-4 py-2 border-b border-border bg-panel/40 flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab("chat")}
              className={cn(
                "flex-1 h-8 rounded-panel text-xs font-semibold transition-colors",
                activeTab === "chat"
                  ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
              )}
            >
              Chat with {ASSISTANT_NAME}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("faqs")}
              data-testid="padi-faqs-tab"
              className={cn(
                "flex-1 h-8 rounded-panel text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors",
                activeTab === "faqs"
                  ? "bg-brand-500 text-brand-500-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/60",
              )}
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span>PayWaka FAQs</span>
            </button>
          </div>

          {activeTab === "faqs" ? (
            <div className="flex-1 overflow-y-auto p-4 space-y-2" data-testid="padi-faq-accordion">
              <p className="text-[11px] text-muted-foreground pb-1">
                Tap any question below to see how PayWaka works:
              </p>
              {PADI_FAQ_ITEMS.map((faq) => {
                const expanded = openFaqId === faq.id;
                return (
                  <div
                    key={faq.id}
                    className="rounded-panel border border-border bg-panel overflow-hidden"
                  >
                    <button
                      type="button"
                      aria-expanded={expanded}
                      onClick={() => setOpenFaqId(expanded ? null : faq.id)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-xs font-semibold text-foreground hover:bg-muted/40 transition-colors"
                    >
                      <span>{faq.question}</span>
                      <ChevronDown
                        className={cn(
                          "w-4 h-4 shrink-0 text-muted-foreground transition-transform duration-150",
                          expanded && "rotate-180 text-brand-400",
                        )}
                      />
                    </button>
                    {expanded && (
                      <div className="px-3 pb-3 pt-1 text-xs text-muted-foreground leading-relaxed border-t border-border/60">
                        {faq.answer}
                      </div>
                    )}
                  </div>
                );
              })}
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => setActiveTab("chat")}
                  className="w-full h-9 rounded-panel border border-brand-400/40 bg-brand-tint text-brand-400 text-xs font-semibold hover:brightness-105 transition-all"
                >
                  Still have a question or issue? Ask {ASSISTANT_NAME}
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Conversation Body */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.length === 0 ? (
                  <div
                    data-testid="padi-welcome-state"
                    className="py-6 px-2 text-center space-y-4"
                  >
                    <PadiAvatarIcon
                      aria-hidden="true"
                      data-testid="padi-welcome-avatar"
                      className="w-[72px] h-[72px] mx-auto rounded-full shadow-emerald-glow"
                    />
                    <div className="space-y-1.5">
                      <p className="text-sm font-bold text-foreground">
                        {PADI_WELCOME_GREETING}
                      </p>
                      <p className="text-xs text-muted-foreground max-w-[275px] mx-auto">
                        Ask me anything about PayWaka, browse FAQs, or report a
                        transaction issue in plain English or Pidgin.
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                      {QUICK_STARTERS.map((starter) => (
                        <button
                          key={starter.label}
                          type="button"
                          onClick={() =>
                            sendToPadi({
                              note: starter.label,
                              category: starter.category,
                            })
                          }
                          className="pw-pressable px-3 py-1.5 rounded-pill text-xs font-medium bg-panel border border-border text-foreground hover:border-brand-400/50 transition-colors"
                        >
                          {starter.label}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab("faqs")}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-400 hover:underline"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Browse PayWaka FAQ dropdowns</span>
                    </button>
                  </div>
                ) : (
              messages.map((msg, idx) => {
                const isUser = msg.sender === "user";
                const showAvatar = shouldShowAvatarForMessage(messages, idx);
                if (isUser) {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[82%] rounded-2xl rounded-br-sm bg-brand-500 text-brand-500-foreground px-3.5 py-2 text-xs leading-relaxed shadow-sm">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                return (
                  <div
                    key={msg.id}
                    data-testid="padi-message-row"
                    className="flex items-start gap-2"
                  >
                    {showAvatar ? (
                      <PadiAvatarIcon
                        aria-hidden="true"
                        data-testid="padi-message-avatar"
                        className="w-7 h-7 shrink-0 mt-0.5 rounded-full"
                      />
                    ) : (
                      <div className="w-7 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0 max-w-[82%] space-y-2">
                      <div className="rounded-2xl rounded-tl-sm border border-border bg-panel px-3.5 py-2 text-xs text-foreground leading-relaxed">
                        {msg.text}
                      </div>

                      {Array.isArray(msg.recentTransactions) &&
                        msg.recentTransactions.length > 0 && (
                          <div className="space-y-1.5">
                            {msg.recentTransactions.slice(0, 5).map((tx) => (
                              <button
                                key={tx.id}
                                type="button"
                                disabled={sending}
                                onClick={() =>
                                  sendToPadi({
                                    note: msg.pendingNote,
                                    pickedTxnId: tx.id,
                                  })
                                }
                                className="w-full pw-pressable flex items-center justify-between gap-2 p-2 rounded-panel border border-border bg-card hover:border-brand-400/50 text-left transition-colors"
                              >
                                <div className="min-w-0">
                                  <p className="text-[11px] font-bold text-foreground truncate">
                                    {tx.title}
                                  </p>
                                  <p className="pw-code text-[10px] text-muted-foreground truncate">
                                    {tx.tx_ref}
                                  </p>
                                </div>
                                <span className="pw-num text-[11px] font-extrabold text-foreground shrink-0">
                                  {formatNaira(tx.amount)}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                      {(msg.needsReference || msg.allowReferenceCheck) && (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            const val = String(refDrafts[msg.id] || "").trim();
                            if (!val) return;
                            setRefDrafts((prev) => ({ ...prev, [msg.id]: "" }));
                            sendToPadi({
                              note: msg.pendingNote || "Deposit not credited",
                              paymentRef: val,
                              category: "deposit_not_credited",
                            });
                          }}
                          className="flex items-center gap-1.5 pt-1"
                        >
                          <input
                            type="text"
                            maxLength={120}
                            value={refDrafts[msg.id] || ""}
                            onChange={(e) =>
                              setRefDrafts((prev) => ({
                                ...prev,
                                [msg.id]: e.target.value,
                              }))
                            }
                            placeholder="Paste deposit tx_ref..."
                            className="flex-1 min-w-0 h-8 rounded-panel border border-input bg-card px-2.5 text-[11px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                          />
                          <button
                            type="submit"
                            disabled={sending || !String(refDrafts[msg.id] || "").trim()}
                            className="h-8 px-2.5 rounded-panel bg-brand-500 text-brand-500-foreground text-[11px] font-semibold disabled:opacity-45"
                          >
                            Verify Ref
                          </button>
                        </form>
                      )}

                      {Array.isArray(msg.clarificationChips) &&
                        msg.clarificationChips.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {msg.clarificationChips.map((chip) => (
                              <button
                                key={chip.id}
                                type="button"
                                disabled={sending}
                                onClick={() =>
                                  sendToPadi({
                                    note: chip.label,
                                    category: chip.id,
                                  })
                                }
                                className="pw-pressable px-2.5 py-1 rounded-pill text-[11px] font-medium bg-card border border-border text-foreground hover:border-brand-400/50 transition-colors"
                              >
                                {chip.label}
                              </button>
                            ))}
                          </div>
                        )}

                      {Array.isArray(msg.faqItems) &&
                        msg.faqItems.length > 0 && (
                          <div className="space-y-1 pt-1" data-testid="padi-inline-faqs">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                              PayWaka FAQs
                            </p>
                            {msg.faqItems.map((faq) => {
                              const faqKey = `${msg.id}_${faq.id}`;
                              const expanded = openInlineFaqKey === faqKey;
                              return (
                                <div
                                  key={faq.id}
                                  className="rounded-panel border border-border bg-card overflow-hidden"
                                >
                                  <button
                                    type="button"
                                    aria-expanded={expanded}
                                    onClick={() =>
                                      setOpenInlineFaqKey(expanded ? null : faqKey)
                                    }
                                    className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] font-semibold text-foreground hover:bg-muted/40 transition-colors"
                                  >
                                    <span>{faq.question}</span>
                                    <ChevronDown
                                      className={cn(
                                        "w-3.5 h-3.5 shrink-0 text-muted-foreground transition-transform duration-150",
                                        expanded && "rotate-180 text-brand-400",
                                      )}
                                    />
                                  </button>
                                  {expanded && (
                                    <div className="px-2.5 pb-2 pt-1 text-[11px] text-muted-foreground leading-relaxed border-t border-border/60">
                                      {faq.answer}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                      {msg.requiresSecurityConfirmation && (
                        <button
                          type="button"
                          disabled={sending}
                          onClick={() =>
                            sendToPadi({
                              note: msg.pendingNote || "Unauthorized account activity",
                              confirmSecurityLock: true,
                            })
                          }
                          className="w-full pw-pressable inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-panel bg-destructive text-destructive-foreground text-[11px] font-bold hover:brightness-110 disabled:opacity-50"
                        >
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>Yes, lock my withdrawals &amp; alert security</span>
                        </button>
                      )}

                      {msg.showTicketsLink && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsOpen(false);
                            navigate("/support/disputes");
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-400 hover:underline"
                        >
                          <span>Open {ASSISTANT_NAME} Tickets</span>
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            {sending && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-brand-400" />
                <span>{ASSISTANT_NAME} dey check...</span>
              </div>
            )}
            <div ref={listEndRef} />
          </div>

          {/* Message Composer */}
          <form
            onSubmit={handleSubmit}
            className="p-3 border-t border-border bg-panel/75 flex items-center gap-2 shrink-0"
          >
            <input
              ref={inputRef}
              type="text"
              maxLength={1000}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={`Message ${ASSISTANT_NAME}...`}
              aria-label={`Message ${ASSISTANT_NAME}`}
              className="flex-1 min-w-0 h-10 rounded-panel border border-input bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label={`Send message to ${ASSISTANT_NAME}`}
              className="h-10 w-10 rounded-panel bg-brand-500 text-brand-500-foreground inline-flex items-center justify-center shrink-0 disabled:opacity-45 hover:brightness-110 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
            </>
          )}
        </section>
      )}

      {/* Fixed Bottom-Right Mascot Launcher (52px mobile / 56px desktop, safe above bottom nav) */}
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        aria-label={
          isOpen
            ? `Close ${ASSISTANT_NAME} chat`
            : `Chat with ${ASSISTANT_NAME}`
        }
        aria-expanded={isOpen}
        data-testid="padi-launcher-button"
        className={cn(
          "fixed z-40 right-4 md:right-6 bottom-[calc(var(--bottom-nav-h)+1rem+env(safe-area-inset-bottom,0px))] lg:bottom-6",
          "w-[52px] h-[52px] md:w-14 md:h-14 rounded-[14px] overflow-hidden",
          "items-center justify-center shadow-emerald-glow transition-transform duration-150 hover:scale-105 active:scale-95",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          isOpen
            ? "hidden lg:inline-flex bg-card border border-border text-foreground"
            : "inline-flex bg-transparent",
        )}
      >
        {isOpen ? (
          <X aria-hidden="true" className="w-6 h-6" />
        ) : (
          <PadiLauncherIcon
            aria-hidden="true"
            className="w-full h-full block"
          />
        )}
      </button>
    </>
  );
}
