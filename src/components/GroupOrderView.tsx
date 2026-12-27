import { Plus, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "../api.ts";
import { formatAllergen, type CartSummary, type DishWithSafety, type SanitizedRestaurant } from "../types.ts";

interface GroupOrderViewProps {
  code: string;
  onExit: () => void;
}

export function GroupOrderView({ code, onExit }: GroupOrderViewProps) {
  const [group, setGroup] = useState<{
    code: string;
    title: string;
    owner_name: string;
    owner_diet: string;
    owner_allergens: string[];
    city: string;
    cart: CartSummary;
  } | null>(null);
  const [friendName, setFriendName] = useState("");
  const [restaurants, setRestaurants] = useState<SanitizedRestaurant[]>([]);
  const [selectedRest, setSelectedRest] = useState<SanitizedRestaurant | null>(null);
  const [dishes, setDishes] = useState<DishWithSafety[]>([]);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    void api
      .getGroupOrder(code)
      .then((g) => {
        setGroup(g);
        return api.getGroupRestaurants(code).then((r) => {
          setRestaurants(r.restaurants);
          const locked = g.cart.restaurant_id
            ? r.restaurants.find((x) => x.id === g.cart.restaurant_id)
            : r.restaurants[0];
          if (locked) {
            setSelectedRest(locked);
            void api.getGroupMenu(code, locked.id).then((m) => setDishes(m.dishes));
          }
        });
      })
      .catch((err) => setMsg({ kind: "err", text: err instanceof Error ? err.message : "Group link not found." }));
  }, [code]);

  const handleSelectRest = async (rest: SanitizedRestaurant) => {
    setSelectedRest(rest);
    const m = await api.getGroupMenu(code, rest.id);
    setDishes(m.dishes);
  };

  const handleAdd = async (dish: DishWithSafety) => {
    if (!friendName.trim()) {
      setMsg({ kind: "err", text: "Enter your name first so your host knows who added each item." });
      return;
    }
    setMsg(null);
    try {
      const res = await api.addGroupItem(code, {
        dish_id: dish.id,
        quantity: 1,
        friend_name: friendName.trim(),
      });
      setGroup((prev) => (prev ? { ...prev, cart: res.cart } : prev));
      setMsg({ kind: "ok", text: `Added ${dish.name} for ${friendName.trim()}!` });
    } catch (err) {
      setMsg({
        kind: "err",
        text: err instanceof ApiError ? err.message : "Could not add dish.",
      });
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF9F7] px-4 sm:px-6 py-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6E3DD] pb-4">
          <div>
            <p className="text-xs font-mono text-[#D94826]">Group order · {code}</p>
            <h1 className="font-display text-3xl font-bold text-[#171614] mt-0.5">
              {group?.title ?? "Loading group order…"}
            </h1>
            {group && (
              <p className="text-xs text-[#5D5852] mt-1">
                Hosted by {group.owner_name} in {group.city} · Host guardrails:{" "}
                <strong className="capitalize">{group.owner_diet}</strong>
                {group.owner_allergens.length > 0
                  ? ` · No ${group.owner_allergens.map(formatAllergen).join(", ")}`
                  : ""}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onExit}
            className="px-4 py-2 rounded-lg border border-[#E6E3DD] bg-white text-xs font-medium text-[#171614] hover:bg-[#F3F1EC] cursor-pointer"
          >
            Back to Twiggy Genie
          </button>
        </div>

        {group && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-8 space-y-4">
              <div className="rounded-xl border border-[#E6E3DD] bg-white p-4 flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={friendName}
                  onChange={(e) => setFriendName(e.target.value)}
                  placeholder="Your name (e.g. Rohan)"
                  className="flex-1 h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm"
                />
                <select
                  value={selectedRest?.id ?? ""}
                  onChange={(e) => {
                    const found = restaurants.find((r) => r.id === e.target.value);
                    if (found) void handleSelectRest(found);
                  }}
                  className="h-10 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-sm"
                >
                  {restaurants.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name} ({r.cuisine})
                    </option>
                  ))}
                </select>
              </div>

              {msg && (
                <div
                  className={`rounded-lg border px-4 py-2.5 text-xs ${
                    msg.kind === "ok"
                      ? "bg-[#EFFAF3] border-[#B7DFC9] text-[#1E6B4B]"
                      : "bg-[#FEF3F2] border-[#FECDCA] text-[#B42318]"
                  }`}
                >
                  {msg.text}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {dishes.map((dish) => (
                  <div
                    key={dish.id}
                    className="rounded-xl border border-[#E6E3DD] bg-white p-4 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#171614] truncate">{dish.name}</p>
                      <p className="text-xs text-[#5D5852] mt-0.5 tabular-nums">
                        {dish.jain_friendly ? "Jain" : dish.veg_type} · ₹{dish.price}
                      </p>
                      {!dish.safe_for_profile && (
                        <p className="text-[11px] text-[#B42318] mt-1">Blocked by host safety rules</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleAdd(dish)}
                      className="px-3 py-1.5 rounded-lg bg-[#D94826] hover:bg-[#BF3A1B] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <aside className="lg:col-span-4 rounded-xl border border-[#E6E3DD] bg-white p-5 space-y-4 h-fit">
              <div className="flex items-center gap-2 text-xs text-[#1E6B4B]">
                <ShieldCheck className="w-4 h-4" />
                <span>Shared cart syncs live with {group.owner_name}</span>
              </div>
              {group.cart.items.length === 0 ? (
                <p className="text-xs text-[#5D5852] py-4">No items added yet.</p>
              ) : (
                <ul className="divide-y divide-[#E6E3DD] text-xs">
                  {group.cart.items.map((item) => (
                    <li key={item.dish_id} className="py-2.5 flex justify-between gap-2">
                      <span>
                        {item.quantity}x {item.dish_name}
                        {item.added_by ? ` (${item.added_by})` : ""}
                      </span>
                      <span className="font-mono tabular-nums">₹{item.line_total}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="pt-3 border-t border-[#E6E3DD] flex justify-between text-sm font-semibold tabular-nums">
                <span>Current total</span>
                <span className="font-mono">₹{group.cart.total}</span>
              </div>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
