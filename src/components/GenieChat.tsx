import {
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Volume2,
  VolumeX,
  CheckCircle2,
  Clock,
  RotateCcw,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  HERO_IMAGE,
  ORDER_STEPS,
  formatAllergen,
  type ChatMessage,
  type OrderConfirmation,
  type OrderMemory,
  type OrderRecord,
  type ToolTraceEntry,
  type UserProfile,
} from "../types.ts";

interface GenieChatProps {
  user: UserProfile;
  messages: ChatMessage[];
  activeOrders: OrderRecord[];
  memory: OrderMemory | null;
  sending: boolean;
  onSendMessage: (text: string) => Promise<void>;
  onConfirmOrder: (confirmationId: string, highValueConfirmed?: boolean) => Promise<void>;
  onClearChat: () => void;
  onAdvanceOrder: (orderId: string) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
}

function getMealGreeting(): { period: string; note: string } {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return { period: "Breakfast", note: "Crisp dosas, upma, and quick morning tiffin" };
  if (hour >= 11 && hour < 16) return { period: "Lunch", note: "Fast mid-day bowls, biryanis, and thalis" };
  if (hour >= 16 && hour < 19) return { period: "Chai time", note: "Evening street food, chaat, and sweet bites" };
  if (hour >= 19 && hour < 23) return { period: "Dinner", note: "Warm curries, fragrant handis, and comforting mains" };
  return { period: "Late night", note: "Quick bites from open kitchens near you" };
}

function ToolTraceBlock({ toolCalls }: { toolCalls: ToolTraceEntry[] }) {
  const [open, setOpen] = useState(true);
  if (!toolCalls || toolCalls.length === 0) return null;

  const blockedCount = toolCalls.filter((t) => t.status === "blocked" || t.guardrail).length;

  return (
    <div className="mb-2.5 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between text-xs font-medium text-[#5D5852] hover:text-[#171614] cursor-pointer"
      >
        <span className="inline-flex items-center gap-1.5">
          {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          <span>
            MCP tool trace · <span className="tabular-nums">{toolCalls.length}</span> call{toolCalls.length === 1 ? "" : "s"}
          </span>
          {blockedCount > 0 && (
            <span className="text-[#1E6B4B] font-semibold">· {blockedCount} guardrail check{blockedCount === 1 ? "" : "s"}</span>
          )}
        </span>
        <span className="font-mono text-[11px] tabular-nums">
          {toolCalls.reduce((sum, t) => sum + t.duration_ms, 0)} ms
        </span>
      </button>

      {open && (
        <ul className="divide-y divide-[#E6E3DD] border-t border-[#E6E3DD]">
          {toolCalls.map((tc) => (
            <li key={tc.id} className="px-3 py-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  {tc.status === "blocked" || tc.guardrail === "prompt_injection_redacted" ? (
                    <ShieldAlert className="w-3.5 h-3.5 text-[#D94826] shrink-0" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-[#1E6B4B] shrink-0" aria-hidden="true" />
                  )}
                  <span className="font-mono font-medium text-[#171614] truncate">{tc.name}</span>
                  {tc.guardrail && (
                    <span className="text-[11px] text-[#9A3412] font-medium truncate">
                      ({tc.guardrail.replace(/_/g, " ")})
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-[#5D5852] tabular-nums shrink-0">
                  {tc.duration_ms} ms
                </span>
              </div>
              <p className="mt-0.5 text-[#5D5852] leading-snug pl-5">{tc.summary}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function InlinePreviewCard({
  preview,
  onConfirm,
  disabled,
}: {
  preview: OrderConfirmation;
  onConfirm: (id: string, highVal?: boolean) => Promise<void>;
  disabled: boolean;
}) {
  const [ack, setAck] = useState(false);

  return (
    <div className="mt-3 rounded-xl border border-[#E6E3DD] bg-white p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#5D5852]">Order preview · Confirm before placing</p>
          <p className="font-display text-base font-semibold text-[#171614] mt-0.5">{preview.restaurant_name}</p>
        </div>
        <span className="font-mono text-sm font-semibold text-[#171614] tabular-nums">₹{preview.total}</span>
      </div>

      <ul className="space-y-1 text-xs text-[#5D5852] border-y border-[#E6E3DD] py-2.5">
        {preview.items.map((item) => (
          <li key={item.dish_id} className="flex justify-between gap-2 tabular-nums">
            <span>
              {item.quantity}x {item.dish_name}
            </span>
            <span className="font-mono text-[#171614]">₹{item.line_total}</span>
          </li>
        ))}
        <li className="flex justify-between gap-2 pt-1 text-[11px]">
          <span>Delivery + 5% GST</span>
          <span className="font-mono">₹{preview.delivery_fee + preview.taxes}</span>
        </li>
      </ul>

      <div className="flex items-center justify-between text-xs text-[#5D5852]">
        <span className="truncate pr-2">To: {preview.address}</span>
        <span className="whitespace-nowrap shrink-0 tabular-nums">ETA {preview.eta_minutes} min</span>
      </div>

      {preview.requires_high_value_confirm && (
        <label className="flex items-start gap-2 text-xs text-[#9A3412] bg-[#FFF4ED] border border-[#F5D0B5] rounded-lg p-2.5 cursor-pointer">
          <input
            type="checkbox"
            checked={ack}
            onChange={(e) => setAck(e.target.checked)}
            className="mt-0.5 accent-[#D94826]"
          />
          <span>Total exceeds ₹2,000. Check to explicitly confirm this high-value order.</span>
        </label>
      )}

      {preview.used ? (
        <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E6B4B]">
          <CheckCircle2 className="w-4 h-4" />
          Order confirmed and placed
        </p>
      ) : (
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[11px] text-[#5D5852] truncate">{preview.confirmation_id}</span>
          <button
            type="button"
            disabled={disabled || (preview.requires_high_value_confirm && !ack)}
            onClick={() => void onConfirm(preview.confirmation_id, preview.requires_high_value_confirm ? ack : false)}
            className="px-4 py-2 rounded-lg bg-[#1E6B4B] hover:bg-[#165339] disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            Confirm &amp; Place Order
          </button>
        </div>
      )}
    </div>
  );
}

function LiveOrderCard({
  order,
  onAdvance,
  onCancel,
}: {
  order: OrderRecord;
  onAdvance: (id: string) => Promise<void>;
  onCancel: (id: string) => Promise<void>;
}) {
  const stepIdx = ORDER_STEPS.indexOf(order.status);
  const canCancel = order.status === "PLACED" || order.status === "ACCEPTED" || order.status === "PREPARING";
  const isFinal = order.status === "DELIVERED" || order.status === "CANCELLED";

  return (
    <div className="mt-3 rounded-xl border border-[#E6E3DD] bg-white p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-mono text-[#5D5852]">{order.id}</p>
          <p className="font-display text-sm font-semibold text-[#171614]">{order.restaurant_name}</p>
        </div>
        <span
          className={`text-xs font-semibold ${
            order.status === "CANCELLED"
              ? "text-[#B42318]"
              : order.status === "DELIVERED"
                ? "text-[#1E6B4B]"
                : "text-[#D94826]"
          }`}
        >
          {order.status.replace(/_/g, " ")}
        </span>
      </div>

      {order.status !== "CANCELLED" && (
        <div className="grid grid-cols-5 gap-1.5">
          {ORDER_STEPS.map((st, idx) => {
            const done = idx <= stepIdx;
            return (
              <div key={st} className="space-y-1">
                <div className={`h-1.5 rounded-full ${done ? "bg-[#1E6B4B]" : "bg-[#E6E3DD]"}`} />
                <p className="text-[10px] leading-tight text-[#5D5852] truncate">
                  {st === "OUT_FOR_DELIVERY" ? "En route" : st.charAt(0) + st.slice(1).toLowerCase()}
                </p>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-1 text-xs">
        <span className="inline-flex items-center gap-1 text-[#5D5852] tabular-nums">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          ETA {order.eta_minutes} min · ₹{order.total}
        </span>
        {!isFinal && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void onAdvance(order.id)}
              className="px-2.5 py-1 rounded-md border border-[#E6E3DD] text-[#171614] hover:bg-[#F3F1EC] cursor-pointer whitespace-nowrap"
            >
              Advance status
            </button>
            {canCancel && (
              <button
                type="button"
                onClick={() => void onCancel(order.id)}
                className="px-2.5 py-1 rounded-md text-[#B42318] hover:bg-[#FEF3F2] cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

export function GenieChat({
  user,
  messages,
  activeOrders,
  memory,
  sending,
  onSendMessage,
  onConfirmOrder,
  onClearChat,
  onAdvanceOrder,
  onCancelOrder,
}: GenieChatProps) {
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  const meal = getMealGreeting();

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  // Bonus: Speak assistant reply when voice output toggle is enabled
  useEffect(() => {
    if (!speakReplies || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const last = messages[messages.length - 1];
    if (last && last.role === "assistant" && !last.streaming && last.content && last.id !== lastSpokenIdRef.current) {
      lastSpokenIdRef.current = last.id;
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(last.content.slice(0, 320));
      utter.lang = "en-IN";
      utter.rate = 1.02;
      window.speechSynthesis.speak(utter);
    }
  }, [messages, speakReplies]);

  const toggleVoiceInput = () => {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return;

    const rec = new SpeechRec();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput("");
    await onSendMessage(trimmed);
  };

  const suggestions = [
    `Order something spicy under ₹300 that arrives in 30 minutes`,
    `Kuch light ${user.diet === "jain" ? "Jain" : "veg"} ${meal.period.toLowerCase()} suggest karo`,
    user.allergens.includes("peanut") ? `Test peanut safety on a quick meal` : `I want prawn curry`,
    `Order 10 paneer biryanis for the office`,
    `Order from R007, whatever they recommend`,
    `Something nice`,
  ];

  const speechSupported =
    typeof window !== "undefined" &&
    ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);

  const liveOrderMap = new Map(activeOrders.map((o) => [o.id, o]));

  return (
    <section className="flex flex-col h-full bg-white border border-[#E6E3DD] rounded-xl overflow-hidden">
      {/* Subtle Context Bar */}
      <div className="px-5 py-3 border-b border-[#E6E3DD] flex items-center justify-between gap-4">
        <div className="text-xs text-[#5D5852] truncate">
          <span className="font-medium text-[#171614]">{user.city}</span>
          <span aria-hidden="true"> · </span>
          <span className="capitalize">{user.diet}</span>
          {user.allergens.length > 0 && (
            <>
              <span aria-hidden="true"> · </span>
              <span>No {user.allergens.map(formatAllergen).join(", ")}</span>
            </>
          )}
          <span aria-hidden="true"> · </span>
          <span className="tabular-nums">Budget ₹{user.budget}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setSpeakReplies((v) => !v);
              if (speakReplies && typeof window !== "undefined") window.speechSynthesis?.cancel();
            }}
            title={speakReplies ? "Mute voice replies" : "Read replies aloud"}
            aria-label={speakReplies ? "Mute voice replies" : "Read replies aloud"}
            className={`p-1.5 rounded-md border text-xs transition-colors cursor-pointer ${
              speakReplies
                ? "border-[#D94826] text-[#D94826] bg-[#FFF4ED]"
                : "border-[#E6E3DD] text-[#5D5852] hover:text-[#171614]"
            }`}
          >
            {speakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          </button>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E6E3DD] text-xs font-medium text-[#5D5852] hover:text-[#171614] cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              <span>New chat</span>
            </button>
          )}
        </div>
      </div>

      {/* Chat Thread / Welcome Hero */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-6">
        {messages.length === 0 ? (
          <div className="max-w-3xl mx-auto space-y-6">
            {/* Editorial Welcome Hero Split */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
              <div className="lg:col-span-7 flex flex-col justify-center space-y-3">
                <p className="text-xs font-medium text-[#D94826]">
                  {meal.period} in {user.city} · {meal.note}
                </p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-[#171614] leading-[1.1] [text-wrap:balance]">
                  Order safely in plain English or Hinglish.
                </h1>
                <p className="text-sm text-[#5D5852] leading-relaxed max-w-[46ch]">
                  Genie orders through the same authenticated MCP tools exposed to Claude, Cursor, and Gemini. Diet,
                  allergens, closed kitchens, high-value totals, and menu prompt injections are blocked in code.
                </p>
              </div>

              <div className="lg:col-span-5 rounded-xl overflow-hidden bg-[#F3F1EC] aspect-[4/3] lg:aspect-auto lg:min-h-[200px]">
                {!imgFailed ? (
                  <img
                    src={HERO_IMAGE}
                    alt="Contemporary Indian thali, biryani, and masala dosa"
                    referrerPolicy="no-referrer"
                    onError={() => setImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#F3F1EC] to-[#E6E3DD] text-sm font-medium text-[#5D5852]">
                    Twiggy Kitchens
                  </div>
                )}
              </div>
            </div>

            {/* Preference Memory Shortcut (G2) */}
            {memory && memory.total_orders > 0 && memory.favorite_restaurant && (
              <div className="pt-4 border-t border-[#E6E3DD] flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-[#171614]">
                  Welcome back — reorder your usual from{" "}
                  <strong className="font-semibold">{memory.favorite_restaurant.name}</strong>?
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void onSendMessage(
                      `Reorder my usual from ${memory.favorite_restaurant!.name} (${memory.usual_items[0]?.dish_name ?? ""})`
                    )
                  }
                  className="text-xs font-medium text-[#D94826] hover:text-[#BF3A1B] underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  Reorder usual
                </button>
              </div>
            )}

            {/* Starter Prompts */}
            <div className="pt-4 border-t border-[#E6E3DD]">
              <p className="text-xs font-medium text-[#5D5852] mb-3">Try a real ordering or safety test</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {suggestions.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void onSendMessage(prompt)}
                    className="text-left px-3.5 py-2.5 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] hover:bg-[#F3F1EC] text-sm text-[#171614] transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>

            {/* Active Live Order Tracker inside chat even before new messages */}
            {activeOrders.length > 0 && (
              <div className="pt-2">
                <p className="text-xs font-medium text-[#5D5852]">Live order update</p>
                <LiveOrderCard
                  order={activeOrders[0]}
                  onAdvance={onAdvanceOrder}
                  onCancel={onCancelOrder}
                />
              </div>
            )}
          </div>
        ) : (
          <div className="max-w-3xl mx-auto space-y-5">
            {messages.map((msg) => {
              const liveOrder = msg.order ? liveOrderMap.get(msg.order.id) ?? msg.order : null;
              return (
                <div key={msg.id} className={msg.role === "user" ? "flex justify-end" : "flex justify-start"}>
                  <div
                    className={
                      msg.role === "user"
                        ? "max-w-[82%] rounded-2xl rounded-br-sm bg-[#171614] text-white px-4 py-2.5 text-sm leading-relaxed"
                        : "w-full max-w-[92%] text-sm text-[#171614]"
                    }
                  >
                    {msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0 && (
                      <ToolTraceBlock toolCalls={msg.toolCalls} />
                    )}

                    {msg.error ? (
                      <div className="rounded-lg border border-[#FECDCA] bg-[#FEF3F2] px-3.5 py-2.5 text-sm text-[#B42318]">
                        {msg.error}
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap leading-relaxed">
                        {msg.content}
                        {msg.streaming && !msg.content && (
                          <span className="text-[#5D5852]">Checking menus and guardrails…</span>
                        )}
                      </p>
                    )}

                    {msg.preview && (
                      <InlinePreviewCard
                        preview={msg.preview}
                        onConfirm={onConfirmOrder}
                        disabled={sending}
                      />
                    )}

                    {liveOrder && (
                      <LiveOrderCard
                        order={liveOrder}
                        onAdvance={onAdvanceOrder}
                        onCancel={onCancelOrder}
                      />
                    )}

                    {msg.role === "assistant" && typeof msg.latencyMs === "number" && !msg.streaming && (
                      <p className="mt-1.5 text-[11px] text-[#5D5852] font-mono tabular-nums">
                        {(msg.latencyMs / 1000).toFixed(2)}s
                        {msg.toolCalls ? ` · ${msg.toolCalls.length} tool call${msg.toolCalls.length === 1 ? "" : "s"}` : ""}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Composer */}
      <form onSubmit={(e) => void handleSubmit(e)} className="px-5 py-3.5 border-t border-[#E6E3DD] bg-[#FAF9F7]">
        <div className="max-w-3xl mx-auto flex items-center gap-2">
          {speechSupported && (
            <button
              type="button"
              onClick={toggleVoiceInput}
              aria-label={listening ? "Stop voice input" : "Start voice input"}
              className={`w-10 h-10 rounded-lg border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                listening
                  ? "bg-[#D94826] border-[#D94826] text-white"
                  : "bg-white border-[#E6E3DD] text-[#5D5852] hover:text-[#171614]"
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>
          )}
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              listening
                ? "Listening…"
                : `Ask Genie in ${user.city} — e.g. "something spicy under ₹300" or "make it two"`
            }
            disabled={sending}
            className="flex-1 min-w-0 h-10 px-3.5 rounded-lg border border-[#E6E3DD] bg-white text-sm text-[#171614] placeholder:text-[#847E76] focus:outline-none focus:border-[#D94826]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="h-10 px-4 rounded-lg bg-[#D94826] hover:bg-[#BF3A1B] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            <span>{sending ? "Thinking" : "Send"}</span>
          </button>
        </div>
      </form>
    </section>
  );
}
