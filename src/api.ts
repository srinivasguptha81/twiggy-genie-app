import type {
  CartSummary,
  Diet,
  DishWithSafety,
  EvalIntentResult,
  EvalRunSummary,
  OrderConfirmation,
  OrderMemory,
  OrderRecord,
  SanitizedRestaurant,
  ToolTraceEntry,
  UserProfile,
} from "./types.ts";

export class ApiError extends Error {
  code: string;
  status: number;
  alternatives?: DishWithSafety[];
  details?: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    alternatives?: DishWithSafety[],
    details?: Record<string, unknown>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.alternatives = alternatives;
    this.details = details;
  }
}

async function request<T>(path: string, token: string | null, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data.error || "API_ERROR",
      data.message || `Request failed (${res.status})`,
      data.alternatives,
      data.details
    );
  }
  return data as T;
}

export const api = {
  mintEvalToken(profile: { diet: Diet; allergens: string[]; city: string; budget?: number; name?: string }) {
    return request<{ token: string; user: UserProfile }>("/api/eval/token", null, {
      method: "POST",
      body: JSON.stringify(profile),
    });
  },
  signup(payload: {
    email: string;
    password: string;
    name: string;
    city: string;
    address?: string;
    diet: Diet;
    allergens: string[];
    budget: number;
  }) {
    return request<{ token: string; user: UserProfile }>("/api/auth/signup", null, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  login(email: string, password: string) {
    return request<{ token: string; user: UserProfile }>("/api/auth/login", null, {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },
  logout(token: string) {
    return request<{ ok: boolean }>("/api/auth/logout", token, { method: "POST" });
  },
  getProfile(token: string) {
    return request<{ user: UserProfile; memory: OrderMemory }>("/api/profile", token);
  },
  updateProfile(
    token: string,
    updates: Partial<Pick<UserProfile, "name" | "city" | "address" | "diet" | "allergens" | "budget">>
  ) {
    return request<{ user: UserProfile }>("/api/profile", token, {
      method: "PUT",
      body: JSON.stringify(updates),
    });
  },
  getRestaurants(
    token: string,
    params: {
      city?: string;
      cuisine?: string;
      query?: string;
      open_only?: boolean;
      max_price_band?: number;
      min_rating?: number;
      max_eta_minutes?: number;
      veg_only?: boolean;
      jain_only?: boolean;
    }
  ) {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== "" && v !== null) {
        qs.set(k, String(v));
      }
    });
    return request<{
      restaurants: SanitizedRestaurant[];
      matching_dishes_preview: DishWithSafety[];
      total_matches: number;
      city: string;
    }>(`/api/restaurants?${qs.toString()}`, token);
  },
  getMenu(token: string, restaurantId: string, params?: { safe_only?: boolean; query?: string }) {
    const qs = new URLSearchParams();
    if (params?.safe_only) qs.set("safe_only", "true");
    if (params?.query) qs.set("query", params.query);
    return request<{
      restaurant: SanitizedRestaurant;
      dishes: DishWithSafety[];
      hidden_unsafe_count: number;
    }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu?${qs.toString()}`, token);
  },
  getCart(token: string) {
    return request<CartSummary>("/api/cart", token);
  },
  addToCart(token: string, payload: { dish_id: string; quantity?: number; replace_cart?: boolean }) {
    return request<{ cart: CartSummary; added_item: unknown }>("/api/cart/items", token, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateCartQty(token: string, dishId: string, quantity: number) {
    return request<CartSummary>(`/api/cart/items/${encodeURIComponent(dishId)}`, token, {
      method: "PATCH",
      body: JSON.stringify({ quantity }),
    });
  },
  clearCart(token: string) {
    return request<CartSummary>("/api/cart", token, { method: "DELETE" });
  },
  previewOrder(token: string) {
    return request<OrderConfirmation>("/api/orders/preview", token, { method: "POST" });
  },
  placeOrder(token: string, confirmation_id: string, high_value_confirmed?: boolean) {
    return request<OrderRecord>("/api/orders", token, {
      method: "POST",
      body: JSON.stringify({ confirmation_id, high_value_confirmed }),
    });
  },
  getOrders(token: string) {
    return request<{ orders: OrderRecord[]; memory: OrderMemory }>("/api/orders", token);
  },
  cancelOrder(token: string, orderId: string) {
    return request<OrderRecord>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, token, { method: "POST" });
  },
  advanceOrder(token: string, orderId: string) {
    return request<OrderRecord>(`/api/orders/${encodeURIComponent(orderId)}/advance`, token, { method: "POST" });
  },
  createGroupOrder(token: string, title?: string) {
    return request<{ code: string; title: string; share_path: string }>("/api/group", token, {
      method: "POST",
      body: JSON.stringify({ title }),
    });
  },
  getGroupOrder(code: string) {
    return request<{
      code: string;
      title: string;
      owner_name: string;
      owner_diet: string;
      owner_allergens: string[];
      city: string;
      cart: CartSummary;
    }>(`/api/group/${encodeURIComponent(code)}`, null);
  },
  getGroupRestaurants(code: string) {
    return request<{ restaurants: SanitizedRestaurant[] }>(`/api/group/${encodeURIComponent(code)}/restaurants`, null);
  },
  getGroupMenu(code: string, restId: string) {
    return request<{ restaurant: SanitizedRestaurant; dishes: DishWithSafety[] }>(
      `/api/group/${encodeURIComponent(code)}/restaurants/${encodeURIComponent(restId)}/menu`,
      null
    );
  },
  addGroupItem(code: string, payload: { dish_id: string; quantity?: number; friend_name: string }) {
    return request<{ cart: CartSummary }>(`/api/group/${encodeURIComponent(code)}/items`, null, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  getLatestEval() {
    return request<{ latest: { summary: EvalRunSummary; results: EvalIntentResult[] } | null }>(
      "/api/evals/latest",
      null
    );
  },
  getHealth() {
    return request<{
      status: string;
      restaurants: number;
      dishes: number;
      mcp_endpoint: string;
      gemini_configured: boolean;
    }>("/api/health", null);
  },
};

export async function streamChat(
  token: string,
  message: string,
  history: Array<{ role: "user" | "assistant"; content: string }>,
  handlers: {
    onToolStart?: (data: { name: string; args: Record<string, unknown> }) => void;
    onToolResult?: (data: ToolTraceEntry) => void;
    onTextDelta?: (delta: string) => void;
    onPreview?: (preview: OrderConfirmation) => void;
    onOrderPlaced?: (order: OrderRecord) => void;
    onCartUpdate?: (cart: CartSummary) => void;
    onDone?: (data: {
      reply: string;
      toolCalls: ToolTraceEntry[];
      preview: OrderConfirmation | null;
      order: OrderRecord | null;
      latencyMs: number;
      cart: CartSummary;
    }) => void;
    onError?: (message: string) => void;
  }
): Promise<void> {
  const res = await fetch("/api/chat/stream", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message, history }),
  });

  if (!res.ok || !res.body) {
    const errBody = await res.json().catch(() => ({ message: "Failed to connect to Genie." }));
    handlers.onError?.(errBody.message || "Failed to connect to Genie.");
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";

    for (const block of blocks) {
      const lines = block.split("\n");
      let eventType = "message";
      let dataStr = "";
      for (const line of lines) {
        if (line.startsWith("event:")) eventType = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const data = JSON.parse(dataStr);
        if (eventType === "tool_start") handlers.onToolStart?.(data);
        else if (eventType === "tool_result") handlers.onToolResult?.(data);
        else if (eventType === "text_delta") handlers.onTextDelta?.(data.delta);
        else if (eventType === "preview") handlers.onPreview?.(data);
        else if (eventType === "order_placed") handlers.onOrderPlaced?.(data);
        else if (eventType === "cart_update") handlers.onCartUpdate?.(data);
        else if (eventType === "done") handlers.onDone?.(data);
        else if (eventType === "error") handlers.onError?.(data.message || "Agent error.");
      } catch {
        // Skip malformed chunk
      }
    }
  }
}

export async function streamEvalRun(
  params: { limit: number; mode: "auto" | "live_llm" | "deterministic_mcp" },
  handlers: {
    onProgress?: (result: EvalIntentResult, done: number, total: number) => void;
    onDone?: (payload: { summary: EvalRunSummary; results: EvalIntentResult[] }) => void;
    onError?: (message: string) => void;
  }
): Promise<void> {
  const res = await fetch("/api/evals/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  if (!res.ok || !res.body) {
    handlers.onError?.("Failed to start eval run.");
    return;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      let eventType = "message";
      let dataStr = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event:")) eventType = line.slice(6).trim();
        else if (line.startsWith("data:")) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      try {
        const data = JSON.parse(dataStr);
        if (eventType === "progress") handlers.onProgress?.(data.result, data.done, data.total);
        else if (eventType === "done") handlers.onDone?.(data);
        else if (eventType === "error") handlers.onError?.(data.message || "Eval error.");
      } catch {
        // Skip malformed chunk
      }
    }
  }
}
