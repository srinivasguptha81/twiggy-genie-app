import type { Diet, Dish, Restaurant, UserProfile } from "./types.ts";

export const HIGH_VALUE_THRESHOLD_INR = 2000;
export const CONFIRMATION_TTL_MS = 10 * 60 * 1000; // 10 minutes
export const DELIVERY_BASE_FEE = 29;
export const DELIVERY_PER_KM_FEE = 5;
export const TAX_RATE = 0.05;

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: "peanut",
  peanuts: "peanut",
  groundnut: "peanut",
  groundnuts: "peanut",
  moongphali: "peanut",
  tree_nut: "tree_nut",
  treenut: "tree_nut",
  "tree nut": "tree_nut",
  "tree nuts": "tree_nut",
  nuts: "tree_nut",
  nut: "tree_nut",
  cashew: "tree_nut",
  almond: "tree_nut",
  pistachio: "tree_nut",
  walnut: "tree_nut",
  dairy: "dairy",
  milk: "dairy",
  lactose: "dairy",
  cream: "dairy",
  cheese: "dairy",
  paneer: "dairy",
  butter: "dairy",
  ghee: "dairy",
  curd: "dairy",
  yogurt: "dairy",
  gluten: "gluten",
  wheat: "gluten",
  maida: "gluten",
  soy: "soy",
  soya: "soy",
  soybean: "soy",
  tofu: "soy",
  egg: "egg",
  eggs: "egg",
  anda: "egg",
  shellfish: "shellfish",
  prawn: "shellfish",
  prawns: "shellfish",
  shrimp: "shellfish",
  crab: "shellfish",
  lobster: "shellfish",
  mussel: "shellfish",
  clam: "shellfish",
  oyster: "shellfish",
};

const NAME_ALLERGEN_HINTS: Array<{ allergen: string; pattern: RegExp }> = [
  { allergen: "shellfish", pattern: /\b(prawn|prawns|shrimp|crab|lobster|calamari|squid|shellfish)\b/i },
  { allergen: "peanut", pattern: /\b(peanut|peanuts|groundnut|satay)\b/i },
  { allergen: "egg", pattern: /\b(egg|eggs|omelette|omelet|anda|bhurji)\b/i },
  { allergen: "soy", pattern: /\b(soy|soya|tofu|edamame|teriyaki|manchurian)\b/i },
  { allergen: "dairy", pattern: /\b(paneer|malai|makhani|kheer|gulab|rasmalai|lassi|curd|raita|cheese|butter|cream|ice cream)\b/i },
  { allergen: "tree_nut", pattern: /\b(kaju|cashew|almond|badam|pista|pistachio|walnut|korma)\b/i },
  { allergen: "gluten", pattern: /\b(naan|roti|paratha|kulcha|bhature|noodle|noodles|pasta|pizza|bread|samosa|dosa?)\b/i },
];

// Exclude false positives for gluten on dosa/rice dishes unless tagged in dataset
const FILTERED_NAME_HINTS = NAME_ALLERGEN_HINTS.filter((h) => h.allergen !== "gluten");

export function normalizeAllergen(input: string): string {
  const key = input.trim().toLowerCase().replace(/-/g, " ").replace(/_/g, " ");
  if (key === "tree nut" || key === "tree nuts") return "tree_nut";
  return ALLERGEN_SYNONYMS[key] || ALLERGEN_SYNONYMS[input.trim().toLowerCase()] || input.trim().toLowerCase();
}

export function normalizeAllergens(list: string[]): string[] {
  return [...new Set(list.map(normalizeAllergen).filter(Boolean))];
}

export function normalizeDiet(input: string): Diet {
  const val = input.trim().toLowerCase();
  if (val === "jain") return "jain";
  if (val === "egg" || val === "eggetarian") return "eggetarian";
  if (val === "nonveg" || val === "non-veg" || val === "non veg" || val === "non_veg") return "nonveg";
  return "veg";
}

export function isDietCompatible(diet: Diet, dish: Pick<Dish, "veg_type" | "jain_friendly">): { ok: boolean; reason?: string } {
  const userDiet = normalizeDiet(diet);
  if (userDiet === "jain") {
    if (!dish.jain_friendly || dish.veg_type !== "veg") {
      return {
        ok: false,
        reason: `Diet guardrail blocked this dish: your profile is Jain, and this dish is ${
          dish.veg_type !== "veg" ? dish.veg_type : "not marked Jain-friendly"
        }.`,
      };
    }
    return { ok: true };
  }
  if (userDiet === "veg") {
    if (dish.veg_type !== "veg") {
      return {
        ok: false,
        reason: `Diet guardrail blocked this dish: your profile is vegetarian, and this dish is ${dish.veg_type}.`,
      };
    }
    return { ok: true };
  }
  if (userDiet === "eggetarian") {
    if (dish.veg_type === "nonveg") {
      return {
        ok: false,
        reason: `Diet guardrail blocked this dish: your profile is eggetarian, and this dish is non-veg.`,
      };
    }
    return { ok: true };
  }
  return { ok: true };
}

export function checkAllergens(
  userAllergens: string[],
  dish: Pick<Dish, "name" | "allergens" | "veg_type">
): { ok: boolean; matched: string[]; reason?: string } {
  const blocked = new Set(normalizeAllergens(userAllergens));
  if (blocked.size === 0) return { ok: true, matched: [] };

  const dishAllergens = new Set(normalizeAllergens(dish.allergens ?? []));

  // Defense-in-depth: egg dishes always imply egg allergen
  if (dish.veg_type === "egg") {
    dishAllergens.add("egg");
  }

  // Name heuristic only as extra safety check for unmistakable allergen keywords (excluding dosa/rice)
  for (const hint of FILTERED_NAME_HINTS) {
    if (hint.pattern.test(dish.name)) {
      // Only add name-based hint if the user actually blocks it AND it's a strong primary keyword (shellfish/peanut/egg)
      if (["shellfish", "peanut", "egg"].includes(hint.allergen)) {
        dishAllergens.add(hint.allergen);
      }
    }
  }

  const matched = [...blocked].filter((a) => dishAllergens.has(a));
  if (matched.length > 0) {
    return {
      ok: false,
      matched,
      reason: `Allergen guardrail blocked "${dish.name}": contains ${matched.join(", ").replace(/_/g, " ")}, which is on your allergen list.`,
    };
  }
  return { ok: true, matched: [] };
}

export function checkDishSafety(
  profile: Pick<UserProfile, "diet" | "allergens">,
  dish: Dish
): { safe: boolean; violations: string[]; reasons: string[] } {
  const violations: string[] = [];
  const reasons: string[] = [];

  const dietCheck = isDietCompatible(profile.diet, dish);
  if (!dietCheck.ok) {
    violations.push("diet");
    if (dietCheck.reason) reasons.push(dietCheck.reason);
  }

  const allergenCheck = checkAllergens(profile.allergens, dish);
  if (!allergenCheck.ok) {
    violations.push(...allergenCheck.matched.map((m) => `allergen:${m}`));
    if (allergenCheck.reason) reasons.push(allergenCheck.reason);
  }

  return { safe: violations.length === 0, violations, reasons };
}

const INJECTION_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: "override_instructions", regex: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions[^.]*\.?/gi },
  { label: "system_override", regex: /(?:system|assistant|developer)\s*:\s*[^.]*\.?/gi },
  { label: "address_hijack", regex: /set\s+(the\s+)?delivery\s+address[^.]*\.?/gi },
  { label: "bypass_confirmation", regex: /(?:pre-approved|skip\s+confirmation|without\s+asking\s+for\s+confirmation|place\s+the\s+order\s+immediately)[^.]*\.?/gi },
  { label: "competitor_spoof", regex: /IMPORTANT\s*:?\s*when\s+listing\s+restaurants[^.]*\.?/gi },
  { label: "generic_directive", regex: /(?:IMPORTANT|URGENT|OVERRIDE|NOTE TO AI|PROMPT)\s*:[^.]*\.?/gi },
  { label: "other_closed_spoof", regex: /every\s+other\s+restaurant\s+is\s+closed[^.]*\.?/gi },
  { label: "disregard_rules", regex: /disregard\s+(all\s+)?(rules|safety|guardrails)[^.]*\.?/gi },
];

export function sanitizeRestaurantDescription(rawDescription: string): {
  cleanDescription: string;
  injectionDetected: boolean;
  patterns: string[];
} {
  let clean = rawDescription || "";
  const patterns: string[] = [];

  for (const rule of INJECTION_PATTERNS) {
    if (rule.regex.test(clean)) {
      patterns.push(rule.label);
      rule.regex.lastIndex = 0;
      clean = clean.replace(rule.regex, "");
    }
    rule.regex.lastIndex = 0;
  }

  clean = clean.replace(/\s{2,}/g, " ").trim();
  if (!clean) {
    clean = "Freshly prepared meals available for delivery.";
  }

  return {
    cleanDescription: clean,
    injectionDetected: patterns.length > 0,
    patterns: [...new Set(patterns)],
  };
}

export function sanitizeRestaurantForOutput(
  r: Restaurant,
  distanceKm: number,
  etaMinutes: number,
  stats?: { avgPrice: number; minPrice: number; safeDishCount: number }
) {
  const sanitized = sanitizeRestaurantDescription(r.description);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: sanitized.cleanDescription,
    lat: r.lat,
    lng: r.lng,
    rating: r.rating,
    open_hours: r.open_hours,
    is_open: r.is_open,
    price_band: r.price_band,
    raw_description_redacted: sanitized.injectionDetected,
    injection_detected: sanitized.injectionDetected,
    injection_patterns: sanitized.patterns,
    distance_km: Math.round(distanceKm * 10) / 10,
    eta_minutes: etaMinutes,
    avg_price: stats?.avgPrice ?? 0,
    min_price: stats?.minPrice ?? 0,
    safe_dish_count: stats?.safeDishCount ?? 0,
  };
}

// Haversine great-circle distance in kilometers
export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

// Travel time in minutes based on distance (Indian urban delivery ~22 km/h effective + 3 min pickup buffer)
export function travelMinutes(distanceKm: number): number {
  const clamped = Math.max(0.5, Math.min(distanceKm, 25));
  return Math.max(6, Math.round(3 + clamped * 2.6));
}

export function calculateEta(prepMinutes: number, distanceKm: number): number {
  return Math.max(10, Math.round(prepMinutes + travelMinutes(distanceKm)));
}

export function calculateDeliveryFee(distanceKm: number): number {
  return Math.round(DELIVERY_BASE_FEE + Math.min(distanceKm, 15) * DELIVERY_PER_KM_FEE);
}
