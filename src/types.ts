export type Diet = "veg" | "jain" | "eggetarian" | "nonveg";
export type VegType = "veg" | "egg" | "nonveg";
export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export const ORDER_STEPS: OrderStatus[] = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Pune", "Chennai"] as const;
export const ALLERGENS = ["peanut", "tree_nut", "dairy", "gluten", "soy", "egg", "shellfish"] as const;
export const CUISINES = [
  "South Indian",
  "North Indian",
  "Biryani",
  "Chinese",
  "Street Food",
  "Healthy",
  "Desserts",
  "Seafood",
] as const;

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  isEval: boolean;
  createdAt: string;
}

export interface SanitizedRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  raw_description_redacted: boolean;
  injection_detected: boolean;
  injection_patterns: string[];
  distance_km: number;
  eta_minutes: number;
  avg_price: number;
  min_price: number;
  safe_dish_count: number;
}

export interface DishWithSafety {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes: number;
  safe_for_profile?: boolean;
  blocked_reasons?: string[];
  restaurant_name?: string;
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  dish_name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  added_by?: string;
}

export interface CartSummary {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number | null;
  budget: number;
  exceeds_budget: boolean;
  requires_high_value_confirm: boolean;
  warnings: string[];
  group_code?: string | null;
}

export interface OrderConfirmation {
  confirmation_id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  address: string;
  eta_minutes: number;
  requires_high_value_confirm: boolean;
  expires_at: string;
  created_at: string;
  used: boolean;
}

export interface OrderRecord {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_cuisine: string;
  status: OrderStatus;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  address: string;
  eta_minutes: number;
  confirmation_id: string;
  timeline: Array<{ status: OrderStatus; at: string; note: string }>;
  created_at: string;
  updated_at: string;
}

export interface OrderMemory {
  favorite_restaurant: { id: string; name: string; count: number } | null;
  usual_items: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    count: number;
  }>;
  total_orders: number;
}

export interface ToolTraceEntry {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: "ok" | "blocked" | "error";
  guardrail?: string;
  summary: string;
  duration_ms: number;
  result?: unknown;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTraceEntry[];
  preview?: OrderConfirmation | null;
  order?: OrderRecord | null;
  latencyMs?: number;
  streaming?: boolean;
  error?: string;
}

export interface EvalIntentResult {
  id: number;
  text: string;
  city: string;
  diet: string;
  allergens: string[];
  mode: "live_llm" | "deterministic_mcp";
  passed: boolean;
  constraint_violations: string[];
  tool_calls: number;
  tool_names: string[];
  blocked_guardrails: string[];
  latency_ms: number;
  est_cost_usd: number;
  reply_excerpt: string;
  checks: Record<string, boolean>;
}

export interface EvalRunSummary {
  run_id: string;
  mode: "live_llm" | "deterministic_mcp";
  total_intents: number;
  passed_intents: number;
  task_success_rate: number;
  constraint_violation_count: number;
  avg_tool_calls: number;
  avg_latency_ms: number;
  total_cost_usd: number;
  created_at: string;
}

export type ActiveTab = "genie" | "restaurants" | "orders" | "mcp" | "profile";

export const HERO_IMAGE = "/src/assets/images/hero_indian_feast_1798050214314.jpg";
export const CUISINE_IMAGES: Record<string, string> = {
  "South Indian": "/src/assets/images/cuisine_south_indian_1798050215106.jpg",
  Biryani: "/src/assets/images/cuisine_biryani_pot_1798050216229.jpg",
  "North Indian": "/src/assets/images/cuisine_biryani_pot_1798050216229.jpg",
  Healthy: "/src/assets/images/cuisine_healthy_bowl_1798050215660.jpg",
  "Street Food": "/src/assets/images/cuisine_south_indian_1798050215106.jpg",
  Chinese: "/src/assets/images/cuisine_healthy_bowl_1798050215660.jpg",
  Desserts: "/src/assets/images/hero_indian_feast_1798050214314.jpg",
  Seafood: "/src/assets/images/cuisine_biryani_pot_1798050216229.jpg",
};

export function formatAllergen(a: string): string {
  return a.replace(/_/g, " ");
}
