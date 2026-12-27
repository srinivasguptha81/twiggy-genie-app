import "dotenv/config";
import express from "express";
import { z } from "zod";
import { runGenieTurn, type ChatTurnMessage } from "./agent.ts";
import {
  type AuthenticatedRequest,
  createEvalUser,
  createUserAccount,
  getUserByToken,
  loginUser,
  requireAuth,
  revokeSessionToken,
  updateUserProfile,
} from "./auth.ts";
import {
  GuardrailError,
  addItemToGroupOrder,
  addToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  createGroupOrder,
  getGroupOrderDetails,
  getMenu,
  getUserOrderMemory,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from "./commerce.ts";
import { getDatasetIntents, getDb } from "./db.ts";
import { getLatestEvalRun, runEvalSuite } from "./evals.ts";
import { userEventBus } from "./events.ts";
import { handleMcpHttpRequest } from "./mcpServer.ts";

function sendError(res: express.Response, err: unknown) {
  if (err instanceof GuardrailError) {
    const status =
      err.code === "DISH_NOT_FOUND" ||
      err.code === "RESTAURANT_NOT_FOUND" ||
      err.code === "ORDER_NOT_FOUND" ||
      err.code === "GROUP_NOT_FOUND"
        ? 404
        : err.code === "HIGH_VALUE_CONFIRMATION_REQUIRED" ||
            err.code === "CONFIRMATION_REQUIRED" ||
            err.code === "CART_RESTAURANT_CONFLICT" ||
            err.code === "RESTAURANT_CLOSED"
          ? 409
          : 400;
    res.status(status).json({
      error: err.code,
      message: err.message,
      alternatives: err.alternatives,
      details: err.details,
    });
    return;
  }
  const message = err instanceof Error ? err.message : "Internal server error.";
  res.status(500).json({ error: "SERVER_ERROR", message });
}

export function createApp(): express.Express {
  // Initialize and seed SQLite database
  getDb();

  const app = express();
  app.use(express.json({ limit: "2mb" }));

  // ---------- Health ----------
  app.get("/api/health", (_req, res) => {
    const db = getDb();
    const restCount = (db.prepare("SELECT COUNT(*) as c FROM restaurants").get() as { c: number }).c;
    const dishCount = (db.prepare("SELECT COUNT(*) as c FROM dishes").get() as { c: number }).c;
    res.json({
      status: "ok",
      restaurants: restCount,
      dishes: dishCount,
      mcp_endpoint: "/mcp",
      gemini_configured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // ---------- REQUIRED AUTOMATED TEST CONTRACT: POST /api/eval/token ----------
  const evalTokenSchema = z.object({
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).default("veg"),
    allergens: z.array(z.string()).default([]),
    city: z.string().default("Bengaluru"),
    budget: z.number().min(50).max(50000).optional(),
    name: z.string().optional(),
    address: z.string().optional(),
  });

  app.post("/api/eval/token", (req, res) => {
    const parsed = evalTokenSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "INVALID_PROFILE", details: parsed.error.flatten() });
      return;
    }
    try {
      const { user, token } = createEvalUser(parsed.data);
      res.status(201).json({ token, user });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---------- Remote Streamable HTTP MCP Server (/mcp) ----------
  app.all("/mcp", async (req, res) => {
    await handleMcpHttpRequest(req, res);
  });

  // ---------- Auth & Profile (M1) ----------
  const signupSchema = z.object({
    email: z.string().email(),
    password: z.string().min(6),
    name: z.string().min(1).max(80),
    city: z.string().optional(),
    address: z.string().optional(),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
    allergens: z.array(z.string()).optional(),
    budget: z.number().min(100).max(50000).optional(),
  });

  app.post("/api/auth/signup", (req, res) => {
    const parsed = signupSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }
    try {
      const result = createUserAccount(parsed.data);
      res.status(201).json(result);
    } catch (err) {
      res.status(409).json({ error: "SIGNUP_FAILED", message: err instanceof Error ? err.message : "Could not sign up." });
    }
  });

  const loginSchema = z.object({
    email: z.string().email(),
    password: z.string().min(1),
  });

  app.post("/api/auth/login", (req, res) => {
    const parsed = loginSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", message: "Please enter a valid email and password." });
      return;
    }
    const result = loginUser(parsed.data.email, parsed.data.password);
    if (!result) {
      res.status(401).json({ error: "INVALID_CREDENTIALS", message: "Invalid email or password." });
      return;
    }
    res.json(result);
  });

  app.post("/api/auth/logout", requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.bearerToken) revokeSessionToken(req.bearerToken);
    res.json({ ok: true });
  });

  app.get("/api/profile", requireAuth, (req: AuthenticatedRequest, res) => {
    const memory = getUserOrderMemory(req.user!.id);
    res.json({ user: req.user, memory });
  });

  const updateProfileSchema = z.object({
    name: z.string().min(1).max(80).optional(),
    city: z.string().optional(),
    address: z.string().min(3).max(240).optional(),
    diet: z.enum(["veg", "jain", "eggetarian", "nonveg"]).optional(),
    allergens: z.array(z.string()).optional(),
    budget: z.number().min(100).max(50000).optional(),
  });

  app.put("/api/profile", requireAuth, (req: AuthenticatedRequest, res) => {
    const parsed = updateProfileSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }
    try {
      const updated = updateUserProfile(req.user!.id, parsed.data);
      res.json({ user: updated });
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---------- Commerce API (M2) ----------
  app.get("/api/restaurants", requireAuth, (req: AuthenticatedRequest, res) => {
    const q = req.query;
    try {
      const result = searchRestaurants(req.user!, {
        city: typeof q.city === "string" ? q.city : undefined,
        cuisine: typeof q.cuisine === "string" ? q.cuisine : undefined,
        query: typeof q.query === "string" ? q.query : undefined,
        veg_only: q.veg_only === "true",
        jain_only: q.jain_only === "true",
        open_only: q.open_only === "false" ? false : true,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        max_price_band: q.max_price_band ? Number(q.max_price_band) : undefined,
        min_rating: q.min_rating ? Number(q.min_rating) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        min_spice: q.min_spice ? Number(q.min_spice) : undefined,
        limit: q.limit ? Number(q.limit) : 120,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/restaurants/:id/menu", requireAuth, (req: AuthenticatedRequest, res) => {
    const q = req.query;
    try {
      const result = getMenu(req.user!, String(req.params.id), {
        safe_only: q.safe_only === "true",
        query: typeof q.query === "string" ? q.query : undefined,
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_spice: q.min_spice ? Number(q.min_spice) : undefined,
        max_spice: q.max_spice ? Number(q.max_spice) : undefined,
        veg_only: q.veg_only === "true",
        jain_only: q.jain_only === "true",
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  // Cart
  app.get("/api/cart", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(viewCart(req.user!));
  });

  app.post("/api/cart/items", requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(50).optional(),
      restaurant_id: z.string().optional(),
      replace_cart: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }
    try {
      res.json(addToCart(req.user!, parsed.data));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.patch("/api/cart/items/:dishId", requireAuth, (req: AuthenticatedRequest, res) => {
    const qty = Number(req.body?.quantity ?? 0);
    if (!Number.isFinite(qty)) {
      res.status(400).json({ error: "INVALID_QUANTITY", message: "Quantity must be a number." });
      return;
    }
    try {
      res.json(updateCartItemQuantity(req.user!, String(req.params.dishId), qty));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.delete("/api/cart", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json(clearCart(req.user!));
  });

  // Orders & Confirmation flow
  app.post("/api/orders/preview", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(previewOrder(req.user!));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/orders", requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      confirmation_id: z.string().min(1),
      high_value_confirmed: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "CONFIRMATION_REQUIRED", message: "confirmation_id is required." });
      return;
    }
    try {
      res.status(201).json(
        placeOrder(req.user!, parsed.data.confirmation_id, {
          high_value_confirmed: parsed.data.high_value_confirmed,
        })
      );
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get("/api/orders", requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({
      orders: listOrders(req.user!.id),
      memory: getUserOrderMemory(req.user!.id),
    });
  });

  app.get("/api/orders/:id", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(trackOrder(req.user!, String(req.params.id)));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/orders/:id/cancel", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(cancelOrder(req.user!, String(req.params.id)));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/orders/:id/advance", requireAuth, (req: AuthenticatedRequest, res) => {
    try {
      res.json(advanceOrderStatus(req.user!, String(req.params.id)));
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---------- Bonus: Group Orders via Shared Link ----------
  app.post("/api/group", requireAuth, (req: AuthenticatedRequest, res) => {
    const title = typeof req.body?.title === "string" ? req.body.title : undefined;
    res.status(201).json(createGroupOrder(req.user!, title));
  });

  app.get("/api/group/:code", (req, res) => {
    const details = getGroupOrderDetails(String(req.params.code));
    if (!details) {
      res.status(404).json({ error: "GROUP_NOT_FOUND", message: "Group order link not found." });
      return;
    }
    res.json(details);
  });

  app.get("/api/group/:code/restaurants", (req, res) => {
    const details = getGroupOrderDetails(String(req.params.code));
    if (!details) {
      res.status(404).json({ error: "GROUP_NOT_FOUND", message: "Group order link not found." });
      return;
    }
    const hostView = {
      id: "group_view",
      email: "",
      name: details.owner_name,
      city: details.city,
      address: "",
      lat: 12.9716,
      lng: 77.5946,
      diet: details.owner_diet as "veg" | "jain" | "eggetarian" | "nonveg",
      allergens: details.owner_allergens,
      budget: 2000,
      isEval: false,
      createdAt: "",
    };
    const list = searchRestaurants(hostView, {
      city: details.city,
      open_only: true,
      limit: 20,
    });
    res.json(list);
  });

  app.get("/api/group/:code/restaurants/:id/menu", (req, res) => {
    const details = getGroupOrderDetails(String(req.params.code));
    if (!details) {
      res.status(404).json({ error: "GROUP_NOT_FOUND", message: "Group order link not found." });
      return;
    }
    const hostView = {
      id: "group_view",
      email: "",
      name: details.owner_name,
      city: details.city,
      address: "",
      lat: 12.9716,
      lng: 77.5946,
      diet: details.owner_diet as "veg" | "jain" | "eggetarian" | "nonveg",
      allergens: details.owner_allergens,
      budget: 2000,
      isEval: false,
      createdAt: "",
    };
    try {
      res.json(getMenu(hostView, String(req.params.id), { safe_only: false }));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post("/api/group/:code/items", (req, res) => {
    const schema = z.object({
      dish_id: z.string().min(1),
      quantity: z.number().int().min(1).max(20).optional(),
      friend_name: z.string().min(1).max(40),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", details: parsed.error.flatten() });
      return;
    }
    try {
      res.json(addItemToGroupOrder(String(req.params.code), parsed.data));
    } catch (err) {
      sendError(res, err);
    }
  });

  // ---------- Live Order & Cart SSE Stream (G3) ----------
  app.get("/api/events", (req, res) => {
    const token = typeof req.query.token === "string" ? req.query.token : null;
    if (!token) {
      res.status(401).json({ error: "Missing token query param." });
      return;
    }
    const user = getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: "Invalid token." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    res.write(`data: ${JSON.stringify({ type: "connected", user_id: user.id })}\n\n`);

    const unsubscribe = userEventBus.subscribe(user.id, (event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });

    const keepAlive = setInterval(() => {
      res.write(": ping\n\n");
    }, 20000);

    req.on("close", () => {
      clearInterval(keepAlive);
      unsubscribe();
    });
  });

  // ---------- Genie Streaming Agent Chat (M4, G1) ----------
  app.post("/api/chat/stream", requireAuth, async (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      message: z.string().min(1).max(2000),
      history: z
        .array(
          z.object({
            role: z.enum(["user", "assistant"]),
            content: z.string().max(4000),
          })
        )
        .optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: "VALIDATION_ERROR", message: "Message is required." });
      return;
    }

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const writeSse = (type: string, data: unknown) => {
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const history: ChatTurnMessage[] = parsed.data.history ?? [];
      const result = await runGenieTurn(req.user!, history, parsed.data.message, (evt) => {
        writeSse(evt.type, evt.data);
      });
      writeSse("done", {
        reply: result.reply,
        toolCalls: result.toolCalls,
        preview: result.preview,
        order: result.order,
        latencyMs: result.latencyMs,
        cart: viewCart(req.user!),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Agent request failed.";
      console.error("[chat/stream] Error:", err);
      writeSse("error", { message });
    } finally {
      res.end();
    }
  });

  // ---------- Evals API (M6) ----------
  app.get("/api/evals/intents", (_req, res) => {
    res.json({ intents: getDatasetIntents() });
  });

  app.get("/api/evals/latest", (_req, res) => {
    res.json({ latest: getLatestEvalRun() });
  });

  app.post("/api/evals/run", async (req, res) => {
    const limit = Math.max(5, Math.min(Number(req.body?.limit ?? 25), 40));
    const mode =
      req.body?.mode === "live_llm" || req.body?.mode === "deterministic_mcp" ? req.body.mode : "auto";

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();

    const writeSse = (type: string, data: unknown) => {
      res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const outcome = await runEvalSuite({
        limit,
        mode,
        onProgress: (result, done, total) => {
          writeSse("progress", { result, done, total });
        },
      });
      writeSse("done", outcome);
    } catch (err) {
      writeSse("error", { message: err instanceof Error ? err.message : "Eval failed." });
    } finally {
      res.end();
    }
  });

  return app;
}
