import { Minus, Plus, Share2, ShieldCheck, Trash2, AlertTriangle, Check } from "lucide-react";
import { useState } from "react";
import type { CartSummary, OrderConfirmation, UserProfile } from "../types.ts";
import { formatAllergen } from "../types.ts";

interface CartPanelProps {
  user: UserProfile;
  cart: CartSummary | null;
  pendingPreview: OrderConfirmation | null;
  onUpdateQty: (dishId: string, quantity: number) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPreviewOrder: () => Promise<void>;
  onConfirmOrder: (confirmationId: string, highValueConfirmed?: boolean) => Promise<void>;
  onCreateGroupLink: () => Promise<string>;
  busy?: boolean;
  error?: string | null;
}

export function CartPanel({
  user,
  cart,
  pendingPreview,
  onUpdateQty,
  onClearCart,
  onPreviewOrder,
  onConfirmOrder,
  onCreateGroupLink,
  busy = false,
  error,
}: CartPanelProps) {
  const [groupUrl, setGroupUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [highValueAck, setHighValueAck] = useState(false);

  const handleShareGroup = async () => {
    try {
      const sharePath = await onCreateGroupLink();
      const fullUrl = `${window.location.origin}${sharePath}`;
      setGroupUrl(fullUrl);
      await navigator.clipboard?.writeText(fullUrl).catch(() => {});
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // handled upstream
    }
  };

  const hasItems = Boolean(cart && cart.items.length > 0);
  const previewMatchesCart = Boolean(
    pendingPreview &&
      cart &&
      !pendingPreview.used &&
      pendingPreview.restaurant_id === cart.restaurant_id &&
      pendingPreview.total === cart.total
  );

  return (
    <aside className="flex flex-col h-full bg-white border border-[#E6E3DD] rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-5 py-4 border-b border-[#E6E3DD] flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-[#171614] truncate">
            {hasItems ? cart?.restaurant_name : "Your Cart"}
          </h2>
          <p className="text-xs text-[#5D5852] mt-0.5 truncate">
            {hasItems
              ? `${cart?.item_count} item${cart?.item_count === 1 ? "" : "s"} · ETA ${cart?.eta_minutes} min`
              : `${user.city} · Budget ₹${user.budget}`}
          </p>
        </div>
        {hasItems && (
          <button
            type="button"
            onClick={() => void onClearCart()}
            disabled={busy}
            className="text-xs font-medium text-[#5D5852] hover:text-[#B42318] transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* Active Safety Guardrail Line */}
      <div className="px-5 py-2.5 bg-[#F3F1EC]/70 border-b border-[#E6E3DD] flex items-start gap-2 text-xs text-[#1E6B4B]">
        <ShieldCheck className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
        <span>
          Guardrails active: <strong className="font-semibold capitalize">{user.diet}</strong>
          {user.allergens.length > 0 ? ` · No ${user.allergens.map(formatAllergen).join(", ")}` : " · No allergen blocks"}
        </span>
      </div>

      {/* Items */}
      <div className="flex-1 overflow-y-auto px-5 py-4">
        {!hasItems ? (
          <div className="py-10 text-center">
            <p className="text-sm font-medium text-[#171614]">Cart is empty</p>
            <p className="text-xs text-[#5D5852] mt-1.5 max-w-[240px] mx-auto leading-relaxed">
              Ask Genie what you are craving or add dishes directly from the Restaurants tab.
            </p>
            <button
              type="button"
              onClick={() => void handleShareGroup()}
              className="mt-5 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#E6E3DD] text-xs font-medium text-[#171614] hover:bg-[#F3F1EC] transition-colors cursor-pointer"
            >
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Start Group Order</span>
            </button>
          </div>
        ) : (
          <ul className="divide-y divide-[#E6E3DD]">
            {cart!.items.map((item) => (
              <li key={item.dish_id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-[#171614] leading-snug">{item.dish_name}</p>
                  <p className="text-xs text-[#5D5852] mt-0.5 tabular-nums">
                    <span className={item.veg_type === "veg" ? "text-[#1E6B4B]" : "text-[#9A3412]"}>
                      {item.jain_friendly ? "Jain" : item.veg_type}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>₹{item.unit_price}</span>
                    {item.spice_level >= 3 && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>Spice {item.spice_level}/5</span>
                      </>
                    )}
                    {item.added_by && (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span>Added by {item.added_by}</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-col items-end gap-1.5 shrink-0">
                  <div className="inline-flex items-center border border-[#E6E3DD] rounded-lg bg-[#FAF9F7]">
                    <button
                      type="button"
                      onClick={() => void onUpdateQty(item.dish_id, item.quantity - 1)}
                      disabled={busy}
                      aria-label={`Decrease quantity of ${item.dish_name}`}
                      className="w-7 h-7 flex items-center justify-center text-[#5D5852] hover:text-[#171614] cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-6 text-center text-xs font-medium text-[#171614] tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => void onUpdateQty(item.dish_id, item.quantity + 1)}
                      disabled={busy}
                      aria-label={`Increase quantity of ${item.dish_name}`}
                      className="w-7 h-7 flex items-center justify-center text-[#5D5852] hover:text-[#171614] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <span className="text-xs font-mono font-medium text-[#171614] tabular-nums">
                    ₹{item.line_total}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Group Share Link */}
        {groupUrl && (
          <div className="mt-4 pt-3 border-t border-[#E6E3DD]">
            <p className="text-xs font-medium text-[#171614]">Group order link ready</p>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={groupUrl}
                aria-label="Group order share link"
                className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-[#F3F1EC] border border-[#E6E3DD] rounded-md text-[#171614]"
              />
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(groupUrl).catch(() => {});
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2000);
                }}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#171614] text-white rounded-md whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Totals & Actions */}
      {hasItems && cart && (
        <div className="px-5 py-4 border-t border-[#E6E3DD] bg-[#FAF9F7]/60 space-y-3">
          <div className="space-y-1.5 text-xs text-[#5D5852]">
            <div className="flex justify-between tabular-nums">
              <span>Subtotal</span>
              <span className="font-mono text-[#171614]">₹{cart.subtotal}</span>
            </div>
            <div className="flex justify-between tabular-nums">
              <span>Delivery fee</span>
              <span className="font-mono text-[#171614]">₹{cart.delivery_fee}</span>
            </div>
            <div className="flex justify-between tabular-nums">
              <span>GST (5%)</span>
              <span className="font-mono text-[#171614]">₹{cart.taxes}</span>
            </div>
            <div className="pt-2 border-t border-[#E6E3DD] flex justify-between text-sm font-semibold text-[#171614] tabular-nums">
              <span>Total</span>
              <span className="font-mono">₹{cart.total}</span>
            </div>
          </div>

          {cart.warnings.map((w, idx) => (
            <div
              key={idx}
              className="flex items-start gap-2 text-xs text-[#9A3412] bg-[#FFF4ED] border border-[#F5D0B5] rounded-lg p-2.5"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{w}</span>
            </div>
          ))}

          {error && (
            <p className="text-xs text-[#B42318] bg-[#FEF3F2] border border-[#FECDCA] rounded-lg p-2.5">{error}</p>
          )}

          {!previewMatchesCart ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void onPreviewOrder()}
                disabled={busy || cart.restaurant_is_open === false}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#D94826] hover:bg-[#BF3A1B] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer whitespace-nowrap"
              >
                {busy ? "Checking..." : "Preview Order"}
              </button>
              <button
                type="button"
                onClick={() => void handleShareGroup()}
                disabled={busy}
                title="Share group order link"
                aria-label="Share group order link"
                className="p-2.5 rounded-lg border border-[#E6E3DD] bg-white hover:bg-[#F3F1EC] text-[#171614] transition-colors cursor-pointer shrink-0"
              >
                {copied ? <Check className="w-4 h-4 text-[#1E6B4B]" /> : <Share2 className="w-4 h-4" />}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-[#5D5852]">
                Confirmation ready ·{" "}
                <span className="font-mono text-[#171614]">{pendingPreview!.confirmation_id}</span>
              </p>
              <p className="text-xs text-[#5D5852] truncate">Deliver to: {pendingPreview!.address}</p>

              {pendingPreview!.requires_high_value_confirm && (
                <label className="flex items-start gap-2 text-xs text-[#9A3412] bg-[#FFF4ED] border border-[#F5D0B5] rounded-lg p-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={highValueAck}
                    onChange={(e) => setHighValueAck(e.target.checked)}
                    className="mt-0.5 accent-[#D94826]"
                  />
                  <span>
                    I confirm this high-value order totaling ₹{pendingPreview!.total} (above ₹2,000).
                  </span>
                </label>
              )}

              <button
                type="button"
                onClick={() => {
                  void onConfirmOrder(
                    pendingPreview!.confirmation_id,
                    pendingPreview!.requires_high_value_confirm ? highValueAck : false
                  );
                  setHighValueAck(false);
                }}
                disabled={busy || (pendingPreview!.requires_high_value_confirm && !highValueAck)}
                className="w-full py-2.5 px-4 rounded-lg bg-[#1E6B4B] hover:bg-[#165339] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
              >
                {busy ? "Placing Order..." : `Confirm & Place · ₹${pendingPreview!.total}`}
              </button>
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
