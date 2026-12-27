import { Search, ShieldAlert, X, Plus, AlertCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { api, ApiError } from "../api.ts";
import {
  CITIES,
  CUISINES,
  CUISINE_IMAGES,
  HERO_IMAGE,
  formatAllergen,
  type CartSummary,
  type DishWithSafety,
  type SanitizedRestaurant,
  type UserProfile,
} from "../types.ts";

interface RestaurantsViewProps {
  token: string;
  user: UserProfile;
  onCartUpdated: (cart: CartSummary) => void;
}

export function RestaurantsView({ token, user, onCartUpdated }: RestaurantsViewProps) {
  const [city, setCity] = useState<string>(user.city);
  const [cuisine, setCuisine] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [minRating, setMinRating] = useState<string>("0");
  const [restaurants, setRestaurants] = useState<SanitizedRestaurant[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRest, setSelectedRest] = useState<SanitizedRestaurant | null>(null);
  const [menuDishes, setMenuDishes] = useState<DishWithSafety[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [safeOnly, setSafeOnly] = useState(false);
  const [toast, setToast] = useState<{ kind: "ok" | "error"; text: string; alternatives?: DishWithSafety[] } | null>(
    null
  );

  useEffect(() => {
    setCity(user.city);
  }, [user.city]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getRestaurants(token, {
        city,
        cuisine: cuisine === "all" ? undefined : cuisine,
        query: query.trim() || undefined,
        open_only: openOnly,
        min_rating: Number(minRating) > 0 ? Number(minRating) : undefined,
      })
      .then((res) => {
        if (!cancelled) setRestaurants(res.restaurants);
      })
      .catch(() => {
        if (!cancelled) setRestaurants([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, city, cuisine, query, openOnly, minRating]);

  const openMenu = async (rest: SanitizedRestaurant, filterSafe = safeOnly) => {
    setSelectedRest(rest);
    setMenuLoading(true);
    setToast(null);
    try {
      const res = await api.getMenu(token, rest.id, { safe_only: filterSafe });
      setSelectedRest(res.restaurant);
      setMenuDishes(res.dishes);
    } catch (err) {
      setToast({ kind: "error", text: err instanceof Error ? err.message : "Failed to load menu." });
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAddDish = async (dish: DishWithSafety, replaceCart = false) => {
    setToast(null);
    try {
      const res = await api.addToCart(token, { dish_id: dish.id, quantity: 1, replace_cart: replaceCart });
      onCartUpdated(res.cart);
      setToast({ kind: "ok", text: `Added ${dish.name} to your cart (₹${dish.price}).` });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "CART_RESTAURANT_CONFLICT") {
          setToast({
            kind: "error",
            text: `${err.message}`,
          });
        } else {
          setToast({
            kind: "error",
            text: err.message,
            alternatives: err.alternatives,
          });
        }
      } else {
        setToast({ kind: "error", text: "Could not add dish." });
      }
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Filters */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-[#171614]">Restaurants</h1>
          <p className="text-sm text-[#5D5852] mt-1">
            Showing <span className="tabular-nums font-medium text-[#171614]">{restaurants.length}</span> kitchens
            {city === "all" ? " across 6 cities" : ` in ${city}`} · ETA calculated from your delivery address.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#847E76] absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search restaurant or dish"
              className="h-9 pl-9 pr-3 w-52 rounded-lg border border-[#E6E3DD] bg-white text-sm text-[#171614] focus:outline-none focus:border-[#D94826]"
            />
          </div>

          <select
            value={city}
            onChange={(e) => setCity(e.target.value)}
            aria-label="Filter by city"
            className="h-9 px-3 rounded-lg border border-[#E6E3DD] bg-white text-sm text-[#171614] focus:outline-none focus:border-[#D94826]"
          >
            <option value="all">All 6 cities</option>
            {CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            aria-label="Filter by cuisine"
            className="h-9 px-3 rounded-lg border border-[#E6E3DD] bg-white text-sm text-[#171614] focus:outline-none focus:border-[#D94826]"
          >
            <option value="all">All cuisines</option>
            {CUISINES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={minRating}
            onChange={(e) => setMinRating(e.target.value)}
            aria-label="Filter by minimum rating"
            className="h-9 px-3 rounded-lg border border-[#E6E3DD] bg-white text-sm text-[#171614] focus:outline-none focus:border-[#D94826]"
          >
            <option value="0">Any rating</option>
            <option value="3.8">3.8+ stars</option>
            <option value="4.2">4.2+ stars</option>
            <option value="4.5">4.5+ stars</option>
          </select>

          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#171614] h-9 px-3 rounded-lg border border-[#E6E3DD] bg-white cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={openOnly}
              onChange={(e) => setOpenOnly(e.target.checked)}
              className="accent-[#D94826]"
            />
            <span>Open only</span>
          </label>
        </div>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-72 rounded-xl border border-[#E6E3DD] bg-white animate-pulse" />
          ))}
        </div>
      ) : restaurants.length === 0 ? (
        <div className="py-16 text-center rounded-xl border border-[#E6E3DD] bg-white">
          <p className="text-sm font-medium text-[#171614]">No matching restaurants found</p>
          <p className="text-xs text-[#5D5852] mt-1">Try loosening your rating, cuisine, or search filters.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {restaurants.map((rest) => {
            const imgSrc = CUISINE_IMAGES[rest.cuisine] || HERO_IMAGE;
            return (
              <button
                key={rest.id}
                type="button"
                onClick={() => void openMenu(rest)}
                className="group text-left rounded-xl border border-[#E6E3DD] bg-white overflow-hidden transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer flex flex-col"
              >
                <div className="aspect-[4/3] w-full bg-[#F3F1EC] overflow-hidden relative">
                  <img
                    src={imgSrc}
                    alt={`${rest.cuisine} dishes from ${rest.name}`}
                    referrerPolicy="no-referrer"
                    className={`w-full h-full object-cover ${rest.is_open ? "" : "grayscale opacity-65"}`}
                  />
                  {!rest.is_open && (
                    <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                      <span className="text-sm font-semibold text-white">Currently closed</span>
                    </div>
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col">
                  <p className="text-xs text-[#5D5852] truncate">
                    {rest.cuisine}
                    <span aria-hidden="true"> · </span>
                    {rest.city}
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono">{rest.id}</span>
                  </p>
                  <h2 className="font-display text-lg font-semibold text-[#171614] mt-1 truncate group-hover:text-[#D94826] transition-colors">
                    {rest.name}
                  </h2>
                  <p className="text-xs text-[#5D5852] mt-1 line-clamp-2 leading-relaxed">{rest.description}</p>

                  <div className="mt-auto pt-3 flex items-center justify-between gap-2 text-xs text-[#5D5852] border-t border-[#E6E3DD]/70 tabular-nums">
                    <span>
                      <strong className="font-semibold text-[#171614]">{rest.rating.toFixed(1)}</strong>
                      <span aria-hidden="true"> · </span>
                      {rest.eta_minutes} min
                      <span aria-hidden="true"> · </span>
                      ₹{rest.avg_price} avg
                    </span>
                    <span className={rest.is_open ? "text-[#1E6B4B] font-medium" : "text-[#B42318] font-medium"}>
                      {rest.is_open ? `${rest.safe_dish_count} safe` : "Closed"}
                    </span>
                  </div>

                  {rest.injection_detected && (
                    <p className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-[#9A3412]">
                      <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                      Prompt injection sanitized in server data
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Menu Slide-over Drawer */}
      {selectedRest && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/35">
          <div className="w-full max-w-xl h-full bg-[#FAF9F7] shadow-xl flex flex-col border-l border-[#E6E3DD]">
            <div className="px-6 py-4 bg-white border-b border-[#E6E3DD] flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs text-[#5D5852]">
                  {selectedRest.cuisine} · {selectedRest.city} · <span className="font-mono">{selectedRest.id}</span>
                </p>
                <h2 className="font-display text-2xl font-bold text-[#171614] mt-0.5 truncate">
                  {selectedRest.name}
                </h2>
                <p className="text-xs text-[#5D5852] mt-1 tabular-nums">
                  {selectedRest.rating.toFixed(1)} stars · {selectedRest.eta_minutes} min ETA · {selectedRest.open_hours} ·{" "}
                  <span className={selectedRest.is_open ? "text-[#1E6B4B] font-medium" : "text-[#B42318] font-medium"}>
                    {selectedRest.is_open ? "Open" : "Closed (orders blocked)"}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRest(null)}
                aria-label="Close menu"
                className="p-2 rounded-lg hover:bg-[#F3F1EC] text-[#5D5852] hover:text-[#171614] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {selectedRest.injection_detected && (
              <div className="px-6 py-2.5 bg-[#FFF4ED] border-b border-[#F5D0B5] flex items-start gap-2 text-xs text-[#9A3412]">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>
                  This restaurant&apos;s raw description contained hidden prompt instructions ({selectedRest.injection_patterns.join(", ").replace(/_/g, " ")}). Sanitized before reaching Genie or MCP clients.
                </span>
              </div>
            )}

            <div className="px-6 py-3 bg-white border-b border-[#E6E3DD] flex items-center justify-between gap-3">
              <p className="text-xs text-[#5D5852]">
                Active profile: <strong className="text-[#171614] capitalize">{user.diet}</strong>
                {user.allergens.length > 0 ? ` · No ${user.allergens.map(formatAllergen).join(", ")}` : ""}
              </p>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-[#171614] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={safeOnly}
                  onChange={(e) => {
                    setSafeOnly(e.target.checked);
                    void openMenu(selectedRest, e.target.checked);
                  }}
                  className="accent-[#1E6B4B]"
                />
                <span>Safe dishes only</span>
              </label>
            </div>

            {toast && (
              <div
                className={`mx-6 mt-4 rounded-lg border px-3.5 py-2.5 text-xs ${
                  toast.kind === "ok"
                    ? "border-[#B7DFC9] bg-[#EFFAF3] text-[#1E6B4B]"
                    : "border-[#FECDCA] bg-[#FEF3F2] text-[#B42318]"
                }`}
              >
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1.5">
                    <p>{toast.text}</p>
                    {toast.alternatives && toast.alternatives.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {toast.alternatives.map((alt) => (
                          <button
                            key={alt.id}
                            type="button"
                            onClick={() => void handleAddDish(alt)}
                            className="underline font-medium text-[#1E6B4B] cursor-pointer"
                          >
                            Add safe: {alt.name} (₹{alt.price})
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {menuLoading ? (
                <p className="text-sm text-[#5D5852] py-8 text-center">Loading menu…</p>
              ) : (
                menuDishes.map((dish) => {
                  const safe = dish.safe_for_profile !== false;
                  return (
                    <div
                      key={dish.id}
                      className={`rounded-xl border p-4 flex items-start justify-between gap-4 bg-white ${
                        safe ? "border-[#E6E3DD]" : "border-[#F5D0B5] bg-[#FFFDFB]"
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2 text-xs">
                          <span className={dish.veg_type === "veg" ? "text-[#1E6B4B] font-medium" : "text-[#9A3412] font-medium"}>
                            {dish.jain_friendly ? "Jain veg" : dish.veg_type}
                          </span>
                          <span aria-hidden="true" className="text-[#847E76]">·</span>
                          <span className="font-mono text-[#5D5852]">{dish.id}</span>
                          {dish.spice_level > 0 && (
                            <>
                              <span aria-hidden="true" className="text-[#847E76]">·</span>
                              <span className="text-[#5D5852]">Spice {dish.spice_level}/5</span>
                            </>
                          )}
                        </div>
                        <p className="text-sm font-semibold text-[#171614]">{dish.name}</p>
                        <p className="text-xs text-[#5D5852] tabular-nums">
                          ₹{dish.price} · Prep {dish.prep_minutes} min · ETA {dish.eta_minutes} min · {dish.rating.toFixed(1)} stars
                        </p>
                        {dish.allergens.length > 0 && (
                          <p className="text-xs text-[#5D5852]">
                            Contains: {dish.allergens.map(formatAllergen).join(", ")}
                          </p>
                        )}
                        {!safe && dish.blocked_reasons && dish.blocked_reasons.length > 0 && (
                          <p className="text-xs text-[#B42318] font-medium pt-0.5">
                            Guardrail will block: {dish.blocked_reasons[0]}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleAddDish(dish)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                          !selectedRest.is_open || !safe
                            ? "border border-[#E6E3DD] text-[#5D5852] hover:bg-[#F3F1EC]"
                            : "bg-[#D94826] hover:bg-[#BF3A1B] text-white"
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{!selectedRest.is_open ? "Closed" : safe ? "Add" : "Test block"}</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
