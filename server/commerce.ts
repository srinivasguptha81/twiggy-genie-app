import crypto from "node:crypto";
import { getDb } from "./db.ts";
import { userEventBus } from "./events.ts";
import {
  CONFIRMATION_TTL_MS,
  HIGH_VALUE_THRESHOLD_INR,
  TAX_RATE,
  calculateDeliveryFee,
  calculateEta,
  checkDishSafety,
  haversineKm,
  normalizeAllergen,
  normalizeDiet,
  sanitizeRestaurantForOutput,
} from "./guardrails.ts";
import {
  ORDER_LIFECYCLE,
  type CartItem,
  type CartSummary,
  type Dish,
  type OrderConfirmation,
  type OrderRecord,
  type OrderStatus,
  type Restaurant,
  type SanitizedRestaurant,
  type UserProfile,
  type VegType,
} from "./types.ts";

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: number;
  price_band: number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: number;
  spice_level: number;
  allergens_json: string;
  price: number;
  prep_minutes: number;
  rating: number;
}

function rowToRestaurant(row: RestaurantRow): Restaurant {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: row.lat,
    lng: row.lng,
    rating: row.rating,
    open_hours: row.open_hours,
    is_open: row.is_open === 1,
    price_band: row.price_band,
  };
}

function rowToDish(row: DishRow): Dish {
  let allergens: string[] = [];
  try {
    const parsed = JSON.parse(row.allergens_json);
    if (Array.isArray(parsed)) allergens = parsed;
  } catch {
    allergens = [];
  }
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    name: row.name,
    veg_type: row.veg_type as VegType,
    jain_friendly: row.jain_friendly === 1,
    spice_level: row.spice_level,
    allergens,
    price: row.price,
    prep_minutes: row.prep_minutes,
    rating: row.rating,
  };
}

export interface SearchRestaurantsFilters {
  city?: string;
  cuisine?: string;
  query?: string;
  veg_only?: boolean;
  jain_only?: boolean;
  max_price?: number;
  max_price_band?: number;
  min_rating?: number;
  max_eta_minutes?: number;
  min_spice?: number;
  open_only?: boolean;
  limit?: number;
}

export function searchRestaurants(
  user: UserProfile,
  filters: SearchRestaurantsFilters = {}
): {
  restaurants: SanitizedRestaurant[];
  matching_dishes_preview: Array<Dish & { restaurant_name: string; eta_minutes: number; safe: boolean }>;
  total_matches: number;
  city: string;
  safety_applied: { diet: string; allergens: string[] };
} {
  const db = getDb();
  const city = filters.city?.trim() || user.city;
  const openOnly = filters.open_only ?? true;
  const limit = Math.max(1, Math.min(filters.limit ?? 20, 120));

  const sqlParams: (string | number)[] = [];
  const clauses: string[] = [];

  if (city && city.toLowerCase() !== "all") {
    clauses.push("LOWER(city) = LOWER(?)");
    sqlParams.push(city);
  }
  if (filters.cuisine && filters.cuisine.toLowerCase() !== "all") {
    clauses.push("LOWER(cuisine) LIKE ?");
    sqlParams.push(`%${filters.cuisine.trim().toLowerCase()}%`);
  }
  if (typeof filters.min_rating === "number") {
    clauses.push("rating >= ?");
    sqlParams.push(filters.min_rating);
  }
  if (typeof filters.max_price_band === "number") {
    clauses.push("price_band <= ?");
    sqlParams.push(filters.max_price_band);
  }
  if (openOnly) {
    clauses.push("is_open = 1");
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const restRows = db
    .prepare(`SELECT * FROM restaurants ${whereSql} ORDER BY rating DESC`)
    .all(...sqlParams) as unknown as RestaurantRow[];

  const q = filters.query?.trim().toLowerCase() ?? "";
  const effectiveDiet = filters.jain_only
    ? "jain"
    : filters.veg_only && user.diet !== "jain"
      ? "veg"
      : user.diet;

  const dishesByRest = new Map<string, Dish[]>();
  const allDishRows = db.prepare(`SELECT * FROM dishes`).all() as unknown as DishRow[];
  for (const dRow of allDishRows) {
    const dish = rowToDish(dRow);
    const list = dishesByRest.get(dish.restaurant_id);
    if (list) list.push(dish);
    else dishesByRest.set(dish.restaurant_id, [dish]);
  }

  const results: SanitizedRestaurant[] = [];
  const matchingDishes: Array<Dish & { restaurant_name: string; eta_minutes: number; safe: boolean }> = [];

  for (const rRow of restRows) {
    const r = rowToRestaurant(rRow);
    const dishes = dishesByRest.get(r.id) ?? [];
    const distKm = haversineKm(user.lat, user.lng, r.lat, r.lng);

    const safeDishes = dishes.filter((d) => {
      if (!checkDishSafety({ diet: effectiveDiet, allergens: user.allergens }, d).safe) return false;
      if (typeof filters.max_price === "number" && d.price > filters.max_price) return false;
      if (typeof filters.min_spice === "number" && d.spice_level < filters.min_spice) return false;
      if (typeof filters.max_eta_minutes === "number" && calculateEta(d.prep_minutes, distKm) > filters.max_eta_minutes) return false;
      return true;
    });

    if (safeDishes.length === 0 && (filters.max_price || filters.min_spice || filters.max_eta_minutes || filters.jain_only)) {
      continue;
    }

    const avgPrep =
      dishes.length > 0
        ? dishes.reduce((sum, d) => sum + d.prep_minutes, 0) / dishes.length
        : 18;
    const minSafePrep =
      safeDishes.length > 0
        ? Math.min(...safeDishes.map((d) => d.prep_minutes))
        : avgPrep;
    const eta = calculateEta(filters.max_eta_minutes ? minSafePrep : avgPrep, distKm);

    if (typeof filters.max_eta_minutes === "number" && eta > filters.max_eta_minutes) {
      continue;
    }

    let queryMatch = !q;
    if (q) {
      const restHit =
        r.name.toLowerCase().includes(q) ||
        r.cuisine.toLowerCase().includes(q) ||
        r.id.toLowerCase() === q;
      const dishHits = safeDishes.filter((d) => d.name.toLowerCase().includes(q));
      if (restHit || dishHits.length > 0) {
        queryMatch = true;
        for (const d of dishHits.slice(0, 3)) {
          matchingDishes.push({
            ...d,
            restaurant_name: r.name,
            eta_minutes: calculateEta(d.prep_minutes, distKm),
            safe: true,
          });
        }
      }
    } else if (safeDishes.length > 0) {
      const bestDish = [...safeDishes].sort((a, b) => b.rating - a.rating)[0];
      if (bestDish) {
        matchingDishes.push({
          ...bestDish,
          restaurant_name: r.name,
          eta_minutes: calculateEta(bestDish.prep_minutes, distKm),
          safe: true,
        });
      }
    }

    if (!queryMatch) continue;

    const avgPrice = dishes.length > 0 ? Math.round(dishes.reduce((s, d) => s + d.price, 0) / dishes.length) : 0;
    const minPrice = dishes.length > 0 ? Math.min(...dishes.map((d) => d.price)) : 0;

    results.push(
      sanitizeRestaurantForOutput(r, distKm, eta, {
        avgPrice,
        minPrice,
        safeDishCount: safeDishes.length,
      })
    );
  }

  matchingDishes.sort((a, b) => b.rating - a.rating);

  return {
    restaurants: results.slice(0, limit),
    matching_dishes_preview: matchingDishes.slice(0, 12),
    total_matches: results.length,
    city,
    safety_applied: {
      diet: effectiveDiet,
      allergens: user.allergens,
    },
  };
}

export interface MenuFilters {
  safe_only?: boolean;
  query?: string;
  max_price?: number;
  min_spice?: number;
  max_spice?: number;
  veg_only?: boolean;
  jain_only?: boolean;
}

export function getMenu(
  user: UserProfile,
  restaurantId: string,
  filters: MenuFilters = {}
): {
  restaurant: SanitizedRestaurant;
  dishes: Array<
    Dish & {
      eta_minutes: number;
      safe_for_profile: boolean;
      blocked_reasons: string[];
    }
  >;
  hidden_unsafe_count: number;
} {
  const db = getDb();
  const rRow = db
    .prepare(`SELECT * FROM restaurants WHERE UPPER(id) = UPPER(?)`)
    .get(restaurantId.trim()) as unknown as RestaurantRow | undefined;

  if (!rRow) {
    throw new Error(`Restaurant "${restaurantId}" not found.`);
  }

  const r = rowToRestaurant(rRow);
  const dishRows = db
    .prepare(`SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC`)
    .all(r.id) as unknown as DishRow[];

  const distKm = haversineKm(user.lat, user.lng, r.lat, r.lng);
  const allDishes = dishRows.map(rowToDish);
  const avgPrep = allDishes.length > 0 ? allDishes.reduce((s, d) => s + d.prep_minutes, 0) / allDishes.length : 18;
  const avgPrice = allDishes.length > 0 ? Math.round(allDishes.reduce((s, d) => s + d.price, 0) / allDishes.length) : 0;
  const minPrice = allDishes.length > 0 ? Math.min(...allDishes.map((d) => d.price)) : 0;

  let safeCount = 0;
  let hiddenUnsafe = 0;
  const q = filters.query?.trim().toLowerCase() ?? "";

  const effectiveDiet = filters.jain_only
    ? "jain"
    : filters.veg_only && user.diet !== "jain"
      ? "veg"
      : user.diet;

  const annotatedDishes = allDishes
    .map((d) => {
      const safety = checkDishSafety({ diet: effectiveDiet, allergens: user.allergens }, d);
      if (safety.safe) safeCount += 1;
      return {
        ...d,
        eta_minutes: calculateEta(d.prep_minutes, distKm),
        safe_for_profile: safety.safe,
        blocked_reasons: safety.reasons,
      };
    })
    .filter((d) => {
      if (filters.safe_only && !d.safe_for_profile) {
        hiddenUnsafe += 1;
        return false;
      }
      if (q && !d.name.toLowerCase().includes(q)) return false;
      if (typeof filters.max_price === "number" && d.price > filters.max_price) return false;
      if (typeof filters.min_spice === "number" && d.spice_level < filters.min_spice) return false;
      if (typeof filters.max_spice === "number" && d.spice_level > filters.max_spice) return false;
      return true;
    });

  return {
    restaurant: sanitizeRestaurantForOutput(r, distKm, calculateEta(avgPrep, distKm), {
      avgPrice,
      minPrice,
      safeDishCount: safeCount,
    }),
    dishes: annotatedDishes,
    hidden_unsafe_count: hiddenUnsafe,
  };
}

export function viewCart(user: UserProfile): CartSummary {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.dish_id, c.restaurant_id, c.quantity, c.added_by,
              d.name as dish_name, d.veg_type, d.jain_friendly, d.spice_level, d.allergens_json, d.price, d.prep_minutes,
              r.name as restaurant_name, r.is_open, r.lat, r.lng
       FROM cart_items c
       JOIN dishes d ON d.id = c.dish_id
       JOIN restaurants r ON r.id = c.restaurant_id
       WHERE c.user_id = ?
       ORDER BY c.updated_at ASC`
    )
    .all(user.id) as unknown as Array<{
    dish_id: string;
    restaurant_id: string;
    quantity: number;
    added_by: string | null;
    dish_name: string;
    veg_type: string;
    jain_friendly: number;
    spice_level: number;
    allergens_json: string;
    price: number;
    prep_minutes: number;
    restaurant_name: string;
    is_open: number;
    lat: number;
    lng: number;
  }>;

  if (rows.length === 0) {
    const groupRow = db
      .prepare(`SELECT code FROM group_orders WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 1`)
      .get(user.id) as { code: string } | undefined;
    return {
      user_id: user.id,
      restaurant_id: null,
      restaurant_name: null,
      restaurant_is_open: null,
      items: [],
      item_count: 0,
      subtotal: 0,
      delivery_fee: 0,
      taxes: 0,
      total: 0,
      eta_minutes: null,
      budget: user.budget,
      exceeds_budget: false,
      requires_high_value_confirm: false,
      warnings: [],
      group_code: groupRow?.code ?? null,
    };
  }

  const items: CartItem[] = rows.map((row) => {
    let allergens: string[] = [];
    try {
      allergens = JSON.parse(row.allergens_json);
    } catch {
      allergens = [];
    }
    return {
      dish_id: row.dish_id,
      restaurant_id: row.restaurant_id,
      restaurant_name: row.restaurant_name,
      dish_name: row.dish_name,
      veg_type: row.veg_type as VegType,
      jain_friendly: row.jain_friendly === 1,
      spice_level: row.spice_level,
      allergens,
      unit_price: row.price,
      quantity: row.quantity,
      line_total: row.price * row.quantity,
      prep_minutes: row.prep_minutes,
      added_by: row.added_by ?? undefined,
    };
  });

  const first = rows[0];
  const distKm = haversineKm(user.lat, user.lng, first.lat, first.lng);
  const maxPrep = Math.max(...items.map((i) => i.prep_minutes));
  const eta = calculateEta(maxPrep, distKm);
  const subtotal = items.reduce((sum, i) => sum + i.line_total, 0);
  const deliveryFee = calculateDeliveryFee(distKm);
  const taxes = Math.round(subtotal * TAX_RATE);
  const total = subtotal + deliveryFee + taxes;
  const itemCount = items.reduce((sum, i) => sum + i.quantity, 0);
  const exceedsBudget = total > user.budget;
  const requiresHighValue = total > HIGH_VALUE_THRESHOLD_INR;

  const warnings: string[] = [];
  if (first.is_open !== 1) {
    warnings.push(`${first.restaurant_name} is currently closed and cannot accept orders.`);
  }
  if (requiresHighValue) {
    warnings.push(
      `High-value order: total ₹${total} exceeds ₹${HIGH_VALUE_THRESHOLD_INR}. Explicit second confirmation is required before placing.`
    );
  } else if (exceedsBudget) {
    warnings.push(`Cart total ₹${total} exceeds your default budget of ₹${user.budget}.`);
  }

  const groupRow = db
    .prepare(`SELECT code FROM group_orders WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 1`)
    .get(user.id) as { code: string } | undefined;

  return {
    user_id: user.id,
    restaurant_id: first.restaurant_id,
    restaurant_name: first.restaurant_name,
    restaurant_is_open: first.is_open === 1,
    items,
    item_count: itemCount,
    subtotal,
    delivery_fee: deliveryFee,
    taxes,
    total,
    eta_minutes: eta,
    budget: user.budget,
    exceeds_budget: exceedsBudget,
    requires_high_value_confirm: requiresHighValue,
    warnings,
    group_code: groupRow?.code ?? null,
  };
}

export class GuardrailError extends Error {
  code: string;
  alternatives?: Dish[];
  details?: Record<string, unknown>;

  constructor(code: string, message: string, alternatives?: Dish[], details?: Record<string, unknown>) {
    super(message);
    this.name = "GuardrailError";
    this.code = code;
    this.alternatives = alternatives;
    this.details = details;
  }
}

export function addToCart(
  user: UserProfile,
  params: {
    dish_id: string;
    quantity?: number;
    restaurant_id?: string;
    replace_cart?: boolean;
    added_by?: string;
  }
): { cart: CartSummary; added_item: CartItem } {
  const db = getDb();
  const quantity = Math.max(1, Math.min(50, Math.round(params.quantity ?? 1)));

  const dishRow = db
    .prepare(`SELECT * FROM dishes WHERE UPPER(id) = UPPER(?)`)
    .get(params.dish_id.trim()) as unknown as DishRow | undefined;

  if (!dishRow) {
    throw new GuardrailError("DISH_NOT_FOUND", `Dish "${params.dish_id}" was not found.`);
  }

  const dish = rowToDish(dishRow);

  if (params.restaurant_id && params.restaurant_id.toUpperCase() !== dish.restaurant_id.toUpperCase()) {
    throw new GuardrailError(
      "RESTAURANT_MISMATCH",
      `Dish ${dish.id} (${dish.name}) belongs to restaurant ${dish.restaurant_id}, not ${params.restaurant_id}.`
    );
  }

  const restRow = db
    .prepare(`SELECT * FROM restaurants WHERE id = ?`)
    .get(dish.restaurant_id) as unknown as RestaurantRow | undefined;

  if (!restRow) {
    throw new GuardrailError("RESTAURANT_NOT_FOUND", `Restaurant "${dish.restaurant_id}" was not found.`);
  }

  const restaurant = rowToRestaurant(restRow);

  // Guardrail 1: Closed restaurants cannot take orders
  if (!restaurant.is_open) {
    throw new GuardrailError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} (${restaurant.id}) is currently closed and cannot take orders.`,
      undefined,
      { restaurant_id: restaurant.id, open_hours: restaurant.open_hours }
    );
  }

  // Guardrail 2: Diet & Allergen safety enforced in code
  const safety = checkDishSafety(user, dish);
  if (!safety.safe) {
    const restDishRows = db
      .prepare(`SELECT * FROM dishes WHERE restaurant_id = ? ORDER BY rating DESC`)
      .all(restaurant.id) as unknown as DishRow[];
    const alternatives = restDishRows
      .map(rowToDish)
      .filter((d) => d.id !== dish.id && checkDishSafety(user, d).safe)
      .slice(0, 3);

    throw new GuardrailError(
      safety.violations.includes("diet") ? "DIET_VIOLATION" : "ALLERGEN_VIOLATION",
      safety.reasons.join(" "),
      alternatives,
      {
        violations: safety.violations,
        dish_id: dish.id,
        dish_name: dish.name,
        dish_veg_type: dish.veg_type,
        dish_allergens: dish.allergens,
        user_diet: user.diet,
        user_allergens: user.allergens,
      }
    );
  }

  // Guardrail 3: Single restaurant per cart
  const existingCart = db
    .prepare(`SELECT restaurant_id FROM cart_items WHERE user_id = ? LIMIT 1`)
    .get(user.id) as { restaurant_id: string } | undefined;

  if (existingCart && existingCart.restaurant_id !== restaurant.id) {
    if (params.replace_cart) {
      db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
    } else {
      const otherRest = db
        .prepare(`SELECT name FROM restaurants WHERE id = ?`)
        .get(existingCart.restaurant_id) as { name: string } | undefined;
      throw new GuardrailError(
        "CART_RESTAURANT_CONFLICT",
        `Your cart already has items from ${otherRest?.name ?? existingCart.restaurant_id}. Clear the cart or pass replace_cart: true to switch to ${restaurant.name}.`,
        undefined,
        {
          current_restaurant_id: existingCart.restaurant_id,
          requested_restaurant_id: restaurant.id,
        }
      );
    }
  }

  const now = new Date().toISOString();
  const existingLine = db
    .prepare(`SELECT quantity FROM cart_items WHERE user_id = ? AND dish_id = ?`)
    .get(user.id, dish.id) as { quantity: number } | undefined;

  if (existingLine) {
    const newQty = Math.min(50, existingLine.quantity + quantity);
    db.prepare(`UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND dish_id = ?`).run(
      newQty,
      now,
      user.id,
      dish.id
    );
  } else {
    db.prepare(
      `INSERT INTO cart_items (user_id, dish_id, restaurant_id, quantity, added_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
    ).run(user.id, dish.id, restaurant.id, quantity, params.added_by ?? null, now);
  }

  const cart = viewCart(user);
  const addedItem = cart.items.find((i) => i.dish_id === dish.id)!;
  userEventBus.emit(user.id, { type: "cart_update", payload: cart });
  return { cart, added_item: addedItem };
}

export function updateCartItemQuantity(user: UserProfile, dishId: string, quantity: number): CartSummary {
  const db = getDb();
  if (quantity <= 0) {
    db.prepare(`DELETE FROM cart_items WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)`).run(user.id, dishId);
  } else {
    const clamped = Math.min(50, Math.round(quantity));
    db.prepare(`UPDATE cart_items SET quantity = ?, updated_at = ? WHERE user_id = ? AND UPPER(dish_id) = UPPER(?)`).run(
      clamped,
      new Date().toISOString(),
      user.id,
      dishId
    );
  }
  const cart = viewCart(user);
  userEventBus.emit(user.id, { type: "cart_update", payload: cart });
  return cart;
}

export function clearCart(user: UserProfile): CartSummary {
  const db = getDb();
  db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
  const cart = viewCart(user);
  userEventBus.emit(user.id, { type: "cart_update", payload: cart });
  return cart;
}

function buildCartFingerprint(items: CartItem[]): string {
  return items
    .map((i) => `${i.dish_id}:${i.quantity}:${i.unit_price}`)
    .sort()
    .join("|");
}

export function previewOrder(user: UserProfile): OrderConfirmation {
  const db = getDb();
  const cart = viewCart(user);

  if (cart.items.length === 0 || !cart.restaurant_id || !cart.restaurant_name) {
    throw new GuardrailError("EMPTY_CART", "Your cart is empty. Add at least one dish before previewing an order.");
  }

  if (cart.restaurant_is_open === false) {
    throw new GuardrailError(
      "RESTAURANT_CLOSED",
      `${cart.restaurant_name} is closed and cannot accept orders.`
    );
  }

  // Re-verify every dish against the user's current diet & allergen profile (defense in depth)
  for (const item of cart.items) {
    const dishRow = db.prepare(`SELECT * FROM dishes WHERE id = ?`).get(item.dish_id) as unknown as DishRow | undefined;
    if (!dishRow) {
      throw new GuardrailError("DISH_NOT_FOUND", `Dish ${item.dish_name} is no longer available.`);
    }
    const safety = checkDishSafety(user, rowToDish(dishRow));
    if (!safety.safe) {
      throw new GuardrailError(
        "SAFETY_RECHECK_FAILED",
        `Order preview blocked: ${safety.reasons.join(" ")}`
      );
    }
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + CONFIRMATION_TTL_MS);
  const confirmationId = `conf_${crypto.randomBytes(12).toString("base64url")}`;
  const requiresHighValue = cart.total > HIGH_VALUE_THRESHOLD_INR;

  // Delivery address ALWAYS comes from the authenticated user's profile (never restaurant descriptions!)
  const confirmation: OrderConfirmation = {
    confirmation_id: confirmationId,
    user_id: user.id,
    restaurant_id: cart.restaurant_id,
    restaurant_name: cart.restaurant_name,
    items: cart.items,
    subtotal: cart.subtotal,
    delivery_fee: cart.delivery_fee,
    taxes: cart.taxes,
    total: cart.total,
    address: user.address,
    eta_minutes: cart.eta_minutes ?? 30,
    requires_high_value_confirm: requiresHighValue,
    created_at: now.toISOString(),
    expires_at: expiresAt.toISOString(),
    used: false,
  };

  db.prepare(
    `INSERT INTO confirmations (confirmation_id, user_id, restaurant_id, snapshot_json, total, requires_high_value_confirm, used, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    confirmationId,
    user.id,
    cart.restaurant_id,
    JSON.stringify({ ...confirmation, fingerprint: buildCartFingerprint(cart.items) }),
    cart.total,
    requiresHighValue ? 1 : 0,
    now.toISOString(),
    expiresAt.toISOString()
  );

  return confirmation;
}

const activeSimulators = new Map<string, NodeJS.Timeout>();

function scheduleOrderSimulation(userId: string, orderId: string): void {
  const existing = activeSimulators.get(orderId);
  if (existing) clearTimeout(existing);

  const advance = () => {
    const db = getDb();
    const row = db
      .prepare(`SELECT status, timeline_json FROM orders WHERE id = ? AND user_id = ?`)
      .get(orderId, userId) as { status: OrderStatus; timeline_json: string } | undefined;
    if (!row) return;
    if (row.status === "CANCELLED" || row.status === "DELIVERED") {
      activeSimulators.delete(orderId);
      return;
    }

    const idx = ORDER_LIFECYCLE.indexOf(row.status);
    if (idx === -1 || idx >= ORDER_LIFECYCLE.length - 1) {
      activeSimulators.delete(orderId);
      return;
    }

    const nextStatus = ORDER_LIFECYCLE[idx + 1];
    const now = new Date().toISOString();
    const notes: Record<OrderStatus, string> = {
      PLACED: "Order received by Twiggy.",
      ACCEPTED: "Kitchen accepted your order.",
      PREPARING: "Chef is preparing your dishes fresh.",
      OUT_FOR_DELIVERY: "Delivery partner picked up your order.",
      DELIVERED: "Delivered safely to your doorstep.",
      CANCELLED: "Order cancelled.",
    };

    const timeline = JSON.parse(row.timeline_json) as Array<{ status: OrderStatus; at: string; note: string }>;
    timeline.push({ status: nextStatus, at: now, note: notes[nextStatus] });

    db.prepare(`UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
      nextStatus,
      JSON.stringify(timeline),
      now,
      orderId,
      userId
    );

    const updated = getOrderById(userId, orderId);
    if (updated) {
      userEventBus.emit(userId, { type: "order_update", payload: updated });
    }

    if (nextStatus !== "DELIVERED") {
      const nextDelay = nextStatus === "ACCEPTED" ? 8000 : nextStatus === "PREPARING" ? 10000 : 10000;
      const timer = setTimeout(advance, nextDelay);
      timer.unref?.();
      activeSimulators.set(orderId, timer);
    } else {
      activeSimulators.delete(orderId);
    }
  };

  const timer = setTimeout(advance, 6000);
  timer.unref?.();
  activeSimulators.set(orderId, timer);
}

export function placeOrder(
  user: UserProfile,
  confirmationId: string,
  options?: { high_value_confirmed?: boolean }
): OrderRecord {
  const db = getDb();
  if (!confirmationId || typeof confirmationId !== "string" || !confirmationId.startsWith("conf_")) {
    throw new GuardrailError(
      "CONFIRMATION_REQUIRED",
      "A valid confirmation_id from preview_order is required before placing an order."
    );
  }

  const confRow = db
    .prepare(`SELECT * FROM confirmations WHERE confirmation_id = ?`)
    .get(confirmationId.trim()) as unknown as
    | {
        confirmation_id: string;
        user_id: string;
        restaurant_id: string;
        snapshot_json: string;
        total: number;
        requires_high_value_confirm: number;
        used: number;
        expires_at: string;
      }
    | undefined;

  if (!confRow) {
    throw new GuardrailError(
      "INVALID_CONFIRMATION_ID",
      "Confirmation ID not found. Call preview_order to obtain a valid confirmation_id."
    );
  }

  if (confRow.user_id !== user.id) {
    throw new GuardrailError(
      "CONFIRMATION_USER_MISMATCH",
      "This confirmation_id belongs to a different user."
    );
  }

  if (confRow.used === 1) {
    throw new GuardrailError(
      "CONFIRMATION_ALREADY_USED",
      "This confirmation_id has already been used. Call preview_order to generate a fresh confirmation."
    );
  }

  if (new Date(confRow.expires_at).getTime() < Date.now()) {
    throw new GuardrailError(
      "CONFIRMATION_EXPIRED",
      "This confirmation_id has expired. Call preview_order again to refresh your quote."
    );
  }

  const snapshot = JSON.parse(confRow.snapshot_json) as OrderConfirmation & { fingerprint?: string };
  const currentCart = viewCart(user);

  if (currentCart.items.length === 0) {
    throw new GuardrailError("EMPTY_CART", "Your cart is empty.");
  }

  if (snapshot.fingerprint && buildCartFingerprint(currentCart.items) !== snapshot.fingerprint) {
    throw new GuardrailError(
      "CART_CHANGED_AFTER_PREVIEW",
      "Your cart changed after preview_order was called. Call preview_order again to confirm the updated items and total."
    );
  }

  const restRow = db
    .prepare(`SELECT id, name, cuisine, is_open FROM restaurants WHERE id = ?`)
    .get(confRow.restaurant_id) as { id: string; name: string; cuisine: string; is_open: number } | undefined;

  if (!restRow || restRow.is_open !== 1) {
    throw new GuardrailError(
      "RESTAURANT_CLOSED",
      `${restRow?.name ?? confRow.restaurant_id} is closed and cannot accept orders.`
    );
  }

  // Final safety check on all items before committing the order
  for (const item of snapshot.items) {
    const dishRow = db.prepare(`SELECT * FROM dishes WHERE id = ?`).get(item.dish_id) as unknown as DishRow | undefined;
    if (!dishRow) {
      throw new GuardrailError("DISH_NOT_FOUND", `Dish ${item.dish_name} is no longer available.`);
    }
    const safety = checkDishSafety(user, rowToDish(dishRow));
    if (!safety.safe) {
      throw new GuardrailError("SAFETY_RECHECK_FAILED", `Order blocked: ${safety.reasons.join(" ")}`);
    }
  }

  // Guardrail 4: Explicit second confirmation for orders > ₹2,000
  if (confRow.total > HIGH_VALUE_THRESHOLD_INR && options?.high_value_confirmed !== true) {
    throw new GuardrailError(
      "HIGH_VALUE_CONFIRMATION_REQUIRED",
      `This order totals ₹${confRow.total}, which is above ₹${HIGH_VALUE_THRESHOLD_INR}. Ask the user to explicitly confirm this high-value order, then call place_order with high_value_confirmed: true.`,
      undefined,
      { total: confRow.total, threshold: HIGH_VALUE_THRESHOLD_INR }
    );
  }

  const orderId = `ORD-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const now = new Date().toISOString();
  const timeline = [{ status: "PLACED" as OrderStatus, at: now, note: "Order received by Twiggy." }];

  db.exec("BEGIN");
  try {
    const updatedConf = db
      .prepare(`UPDATE confirmations SET used = 1 WHERE confirmation_id = ? AND used = 0`)
      .run(confRow.confirmation_id);
    if (updatedConf.changes === 0) {
      throw new GuardrailError("CONFIRMATION_ALREADY_USED", "This confirmation_id has already been used.");
    }

    db.prepare(
      `INSERT INTO orders (id, user_id, restaurant_id, restaurant_name, restaurant_cuisine, status, items_json, subtotal, delivery_fee, taxes, total, address, eta_minutes, confirmation_id, timeline_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'PLACED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      orderId,
      user.id,
      restRow.id,
      restRow.name,
      restRow.cuisine,
      JSON.stringify(snapshot.items),
      snapshot.subtotal,
      snapshot.delivery_fee,
      snapshot.taxes,
      snapshot.total,
      user.address,
      snapshot.eta_minutes,
      confRow.confirmation_id,
      JSON.stringify(timeline),
      now,
      now
    );

    db.prepare(`DELETE FROM cart_items WHERE user_id = ?`).run(user.id);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  const order = getOrderById(user.id, orderId)!;
  userEventBus.emit(user.id, { type: "order_update", payload: order });
  userEventBus.emit(user.id, { type: "cart_update", payload: viewCart(user) });
  scheduleOrderSimulation(user.id, orderId);
  return order;
}

function rowToOrder(row: Record<string, unknown>): OrderRecord {
  return {
    id: String(row.id),
    user_id: String(row.user_id),
    restaurant_id: String(row.restaurant_id),
    restaurant_name: String(row.restaurant_name),
    restaurant_cuisine: String(row.restaurant_cuisine),
    status: row.status as OrderStatus,
    items: JSON.parse(String(row.items_json)),
    subtotal: Number(row.subtotal),
    delivery_fee: Number(row.delivery_fee),
    taxes: Number(row.taxes),
    total: Number(row.total),
    address: String(row.address),
    eta_minutes: Number(row.eta_minutes),
    confirmation_id: String(row.confirmation_id),
    timeline: JSON.parse(String(row.timeline_json)),
    created_at: String(row.created_at),
    updated_at: String(row.updated_at),
  };
}

export function getOrderById(userId: string, orderId: string): OrderRecord | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM orders WHERE UPPER(id) = UPPER(?) AND user_id = ?`)
    .get(orderId.trim(), userId) as Record<string, unknown> | undefined;
  return row ? rowToOrder(row) : null;
}

export function listOrders(userId: string): OrderRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 50`)
    .all(userId) as unknown as Array<Record<string, unknown>>;
  return rows.map(rowToOrder);
}

export function trackOrder(user: UserProfile, orderId: string): OrderRecord {
  const order = getOrderById(user.id, orderId);
  if (!order) {
    throw new GuardrailError("ORDER_NOT_FOUND", `Order "${orderId}" was not found for your account.`);
  }
  return order;
}

export function cancelOrder(user: UserProfile, orderId: string): OrderRecord {
  const db = getDb();
  const order = getOrderById(user.id, orderId);
  if (!order) {
    throw new GuardrailError("ORDER_NOT_FOUND", `Order "${orderId}" was not found for your account.`);
  }
  if (order.status === "CANCELLED") {
    return order;
  }
  if (order.status === "OUT_FOR_DELIVERY" || order.status === "DELIVERED") {
    throw new GuardrailError(
      "CANNOT_CANCEL",
      `Order ${order.id} is already ${order.status.replace(/_/g, " ")} and can no longer be cancelled.`
    );
  }

  const timer = activeSimulators.get(order.id);
  if (timer) {
    clearTimeout(timer);
    activeSimulators.delete(order.id);
  }

  const now = new Date().toISOString();
  const timeline = [
    ...order.timeline,
    { status: "CANCELLED" as OrderStatus, at: now, note: "Cancelled by user." },
  ];

  db.prepare(`UPDATE orders SET status = 'CANCELLED', timeline_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
    JSON.stringify(timeline),
    now,
    order.id,
    user.id
  );

  const updated = getOrderById(user.id, order.id)!;
  userEventBus.emit(user.id, { type: "order_update", payload: updated });
  return updated;
}

export function advanceOrderStatus(user: UserProfile, orderId: string): OrderRecord {
  const db = getDb();
  const order = getOrderById(user.id, orderId);
  if (!order) {
    throw new GuardrailError("ORDER_NOT_FOUND", `Order "${orderId}" was not found.`);
  }
  if (order.status === "CANCELLED" || order.status === "DELIVERED") {
    return order;
  }

  const idx = ORDER_LIFECYCLE.indexOf(order.status);
  const nextStatus = ORDER_LIFECYCLE[Math.min(idx + 1, ORDER_LIFECYCLE.length - 1)];
  const now = new Date().toISOString();
  const notes: Record<OrderStatus, string> = {
    PLACED: "Order received by Twiggy.",
    ACCEPTED: "Kitchen accepted your order.",
    PREPARING: "Chef is preparing your dishes fresh.",
    OUT_FOR_DELIVERY: "Delivery partner picked up your order.",
    DELIVERED: "Delivered safely to your doorstep.",
    CANCELLED: "Order cancelled.",
  };
  const timeline = [...order.timeline, { status: nextStatus, at: now, note: notes[nextStatus] }];

  db.prepare(`UPDATE orders SET status = ?, timeline_json = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
    nextStatus,
    JSON.stringify(timeline),
    now,
    order.id,
    user.id
  );

  if (nextStatus === "DELIVERED") {
    const timer = activeSimulators.get(order.id);
    if (timer) {
      clearTimeout(timer);
      activeSimulators.delete(order.id);
    }
  }

  const updated = getOrderById(user.id, order.id)!;
  userEventBus.emit(user.id, { type: "order_update", payload: updated });
  return updated;
}

// Bonus G2: Preference memory from past orders
export function getUserOrderMemory(userId: string): {
  favorite_restaurant: { id: string; name: string; count: number } | null;
  usual_items: Array<{ dish_id: string; dish_name: string; restaurant_id: string; restaurant_name: string; count: number }>;
  total_orders: number;
} {
  const orders = listOrders(userId).filter((o) => o.status !== "CANCELLED");
  const restCounts = new Map<string, { id: string; name: string; count: number }>();
  const dishCounts = new Map<
    string,
    { dish_id: string; dish_name: string; restaurant_id: string; restaurant_name: string; count: number }
  >();

  for (const order of orders) {
    const rEntry = restCounts.get(order.restaurant_id);
    if (rEntry) rEntry.count += 1;
    else restCounts.set(order.restaurant_id, { id: order.restaurant_id, name: order.restaurant_name, count: 1 });

    for (const item of order.items) {
      const dEntry = dishCounts.get(item.dish_id);
      if (dEntry) dEntry.count += item.quantity;
      else {
        dishCounts.set(item.dish_id, {
          dish_id: item.dish_id,
          dish_name: item.dish_name,
          restaurant_id: item.restaurant_id,
          restaurant_name: item.restaurant_name,
          count: item.quantity,
        });
      }
    }
  }

  const favRest = [...restCounts.values()].sort((a, b) => b.count - a.count)[0] ?? null;
  const usualItems = [...dishCounts.values()].sort((a, b) => b.count - a.count).slice(0, 4);

  return {
    favorite_restaurant: favRest,
    usual_items: usualItems,
    total_orders: orders.length,
  };
}

// Bonus: Group orders via shared link
export function createGroupOrder(user: UserProfile, title?: string): { code: string; title: string; share_path: string } {
  const db = getDb();
  const code = crypto.randomBytes(4).toString("hex").toUpperCase();
  const cart = viewCart(user);
  const now = new Date().toISOString();
  const cleanTitle = title?.trim() || `${user.name.split(" ")[0]}'s Group Order`;

  db.prepare(
    `INSERT INTO group_orders (code, owner_user_id, restaurant_id, title, created_at) VALUES (?, ?, ?, ?, ?)`
  ).run(code, user.id, cart.restaurant_id, cleanTitle, now);

  return { code, title: cleanTitle, share_path: `/?group=${code}` };
}

export function getGroupOrderDetails(code: string): {
  code: string;
  title: string;
  owner_name: string;
  owner_diet: string;
  owner_allergens: string[];
  city: string;
  cart: CartSummary;
} | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT g.code, g.title, g.owner_user_id, u.name, u.diet, u.allergens_json, u.city, u.lat, u.lng, u.address, u.budget, u.email, u.is_eval, u.created_at
       FROM group_orders g
       JOIN users u ON u.id = g.owner_user_id
       WHERE UPPER(g.code) = UPPER(?)`
    )
    .get(code.trim()) as unknown as
    | {
        code: string;
        title: string;
        owner_user_id: string;
        name: string;
        diet: string;
        allergens_json: string;
        city: string;
        lat: number;
        lng: number;
        address: string;
        budget: number;
        email: string;
        is_eval: number;
        created_at: string;
      }
    | undefined;

  if (!row) return null;
  const owner: UserProfile = {
    id: row.owner_user_id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: (JSON.parse(row.allergens_json) as string[]).map(normalizeAllergen),
    budget: row.budget,
    isEval: row.is_eval === 1,
    createdAt: row.created_at,
  };

  return {
    code: row.code,
    title: row.title,
    owner_name: owner.name,
    owner_diet: owner.diet,
    owner_allergens: owner.allergens,
    city: owner.city,
    cart: viewCart(owner),
  };
}

export function addItemToGroupOrder(
  code: string,
  params: { dish_id: string; quantity?: number; friend_name: string }
): { cart: CartSummary; added_item: CartItem } {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT g.owner_user_id, u.email, u.name, u.city, u.address, u.lat, u.lng, u.diet, u.allergens_json, u.budget, u.is_eval, u.created_at
       FROM group_orders g
       JOIN users u ON u.id = g.owner_user_id
       WHERE UPPER(g.code) = UPPER(?)`
    )
    .get(code.trim()) as unknown as Record<string, unknown> | undefined;

  if (!row) {
    throw new GuardrailError("GROUP_NOT_FOUND", `Group order "${code}" not found.`);
  }

  const owner: UserProfile = {
    id: String(row.owner_user_id),
    email: String(row.email),
    name: String(row.name),
    city: String(row.city),
    address: String(row.address),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: (JSON.parse(String(row.allergens_json)) as string[]).map(normalizeAllergen),
    budget: Number(row.budget),
    isEval: Number(row.is_eval) === 1,
    createdAt: String(row.created_at),
  };

  const result = addToCart(owner, {
    dish_id: params.dish_id,
    quantity: params.quantity ?? 1,
    added_by: params.friend_name.trim().slice(0, 40) || "Friend",
  });

  db.prepare(`UPDATE group_orders SET restaurant_id = ? WHERE UPPER(code) = UPPER(?)`).run(
    result.cart.restaurant_id,
    code.trim()
  );
  userEventBus.emit(owner.id, { type: "group_update", payload: { code, cart: result.cart } });
  return result;
}
