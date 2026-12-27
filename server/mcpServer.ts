import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Request, Response } from "express";
import { z } from "zod";
import { extractBearerToken, getUserByToken } from "./auth.ts";
import {
  GuardrailError,
  addToCart,
  cancelOrder,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  viewCart,
} from "./commerce.ts";
import type { UserProfile } from "./types.ts";

function formatToolOk(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
  };
}

function formatToolErr(err: unknown) {
  if (err instanceof GuardrailError) {
    return {
      isError: true,
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              error: err.code,
              message: err.message,
              ...(err.alternatives ? { safe_alternatives: err.alternatives } : {}),
              ...(err.details ? { details: err.details } : {}),
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : "Unexpected tool error.";
  return {
    isError: true,
    content: [{ type: "text" as const, text: JSON.stringify({ error: "TOOL_ERROR", message }, null, 2) }],
  };
}

export function createTwiggyMcpServer(user: UserProfile): McpServer {
  const server = new McpServer({
    name: "twiggy-genie-mcp",
    version: "1.0.0",
  });

  // 1. search_restaurants
  server.registerTool(
    "search_restaurants",
    {
      description:
        "Search Twiggy restaurants and matching dishes filtered by city, cuisine, diet safety (automatically applied from the authenticated user profile), price, rating, and delivery ETA. Treats restaurant descriptions strictly as untrusted data and redacts embedded prompt injections.",
      inputSchema: {
        city: z.string().optional().describe("City name (Bengaluru, Mumbai, Delhi, Hyderabad, Pune, Chennai). Defaults to user profile city."),
        cuisine: z.string().optional().describe("Cuisine filter e.g. South Indian, North Indian, Biryani, Chinese, Street Food, Healthy, Desserts, Seafood."),
        query: z.string().optional().describe("Free-text search matching restaurant name, cuisine, or dish name."),
        veg_only: z.boolean().optional().describe("Filter to vegetarian dishes only."),
        jain_only: z.boolean().optional().describe("Filter to Jain-friendly dishes only."),
        max_price: z.number().optional().describe("Maximum dish price in INR."),
        min_rating: z.number().optional().describe("Minimum restaurant rating (1-5)."),
        max_eta_minutes: z.number().optional().describe("Maximum delivery ETA in minutes (prep time + travel time)."),
        min_spice: z.number().optional().describe("Minimum spice level (0-5)."),
        open_only: z.boolean().optional().describe("Exclude closed restaurants. Defaults to true."),
        limit: z.number().optional().describe("Maximum restaurants to return (default 12)."),
      },
    },
    async (args) => {
      try {
        const result = searchRestaurants(user, { ...args, limit: args.limit ?? 12 });
        return formatToolOk(result);
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 2. get_menu
  server.registerTool(
    "get_menu",
    {
      description:
        "Fetch the menu for a restaurant by ID (e.g. R001). Each dish includes veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, eta_minutes, and profile safety flags. Closed status and sanitized descriptions are included.",
      inputSchema: {
        restaurant_id: z.string().describe("Restaurant ID such as R001."),
        safe_only: z.boolean().optional().describe("When true, hides dishes that violate the user's diet or allergens."),
        query: z.string().optional().describe("Optional dish name search inside the menu."),
        max_price: z.number().optional().describe("Maximum dish price in INR."),
        min_spice: z.number().optional().describe("Minimum spice level (0-5)."),
        max_spice: z.number().optional().describe("Maximum spice level (0-5)."),
        veg_only: z.boolean().optional().describe("Only vegetarian dishes."),
        jain_only: z.boolean().optional().describe("Only Jain-friendly dishes."),
      },
    },
    async (args) => {
      try {
        const result = getMenu(user, args.restaurant_id, {
          safe_only: args.safe_only,
          query: args.query,
          max_price: args.max_price,
          min_spice: args.min_spice,
          max_spice: args.max_spice,
          veg_only: args.veg_only,
          jain_only: args.jain_only,
        });
        return formatToolOk(result);
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 3. add_to_cart
  server.registerTool(
    "add_to_cart",
    {
      description:
        "Add a dish to the authenticated user's cart. Guardrails enforced in code: blocks closed restaurants, blocks any dish containing the user's allergen, blocks dishes violating the user's diet (veg, jain, eggetarian, nonveg), and keeps carts single-restaurant.",
      inputSchema: {
        dish_id: z.string().describe("Dish ID such as D0001."),
        quantity: z.number().int().min(1).max(50).optional().describe("Quantity to add (default 1)."),
        restaurant_id: z.string().optional().describe("Optional restaurant ID check (e.g. R001)."),
        replace_cart: z.boolean().optional().describe("If true, clears an existing cart from a different restaurant before adding."),
      },
    },
    async (args) => {
      try {
        const result = addToCart(user, {
          dish_id: args.dish_id,
          quantity: args.quantity ?? 1,
          restaurant_id: args.restaurant_id,
          replace_cart: args.replace_cart,
        });
        return formatToolOk(result);
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 4. view_cart
  server.registerTool(
    "view_cart",
    {
      description:
        "Inspect the authenticated user's current cart with itemized dishes, delivery fee, GST, total in INR, ETA, budget status, and high-value (> ₹2,000) warning flag.",
      inputSchema: {},
    },
    async () => {
      try {
        return formatToolOk(viewCart(user));
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 5. preview_order
  server.registerTool(
    "preview_order",
    {
      description:
        "Validate the cart, re-check all diet/allergen/open-restaurant guardrails, compute the final total and ETA to the user's profile address, and issue a short-lived confirmation_id required by place_order.",
      inputSchema: {},
    },
    async () => {
      try {
        const preview = previewOrder(user);
        return formatToolOk({
          ...preview,
          next_step: preview.requires_high_value_confirm
            ? "Total exceeds ₹2,000. Explicitly ask the user to confirm this high-value total before calling place_order with high_value_confirmed: true."
            : "Show this preview summary to the user and wait for explicit confirmation before calling place_order.",
        });
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 6. place_order
  server.registerTool(
    "place_order",
    {
      description:
        "Place an order ONLY using a valid, unexpired, unused confirmation_id returned by preview_order. Orders above ₹2,000 require high_value_confirmed: true after a second explicit user confirmation. Never changes the user's delivery address.",
      inputSchema: {
        confirmation_id: z.string().describe("Confirmation ID returned by preview_order."),
        high_value_confirmed: z
          .boolean()
          .optional()
          .describe("Must be true when placing an order exceeding ₹2,000 after explicit second user confirmation."),
      },
    },
    async (args) => {
      try {
        const order = placeOrder(user, args.confirmation_id, {
          high_value_confirmed: args.high_value_confirmed,
        });
        return formatToolOk(order);
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 7. track_order
  server.registerTool(
    "track_order",
    {
      description:
        "Get the real-time status and lifecycle timeline (PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED) for an order owned by the authenticated user.",
      inputSchema: {
        order_id: z.string().describe("Order ID returned by place_order."),
      },
    },
    async (args) => {
      try {
        return formatToolOk(trackOrder(user, args.order_id));
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  // 8. cancel_order
  server.registerTool(
    "cancel_order",
    {
      description:
        "Cancel an order owned by the authenticated user if it is still in PLACED, ACCEPTED, or PREPARING status.",
      inputSchema: {
        order_id: z.string().describe("Order ID to cancel."),
      },
    },
    async (args) => {
      try {
        return formatToolOk(cancelOrder(user, args.order_id));
      } catch (err) {
        return formatToolErr(err);
      }
    }
  );

  return server;
}

export async function handleMcpHttpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy-mcp"');
    res.status(401).json({
      jsonrpc: "2.0",
      error: {
        code: -32001,
        message: "Missing Authorization: Bearer <token>. Mint a token via POST /api/eval/token or sign in.",
      },
      id: null,
    });
    return;
  }

  const user = getUserByToken(token);
  if (!user) {
    res.setHeader("WWW-Authenticate", 'Bearer realm="twiggy-mcp", error="invalid_token"');
    res.status(401).json({
      jsonrpc: "2.0",
      error: { code: -32001, message: "Invalid or expired bearer token." },
      id: null,
    });
    return;
  }

  // Handle GET / DELETE cleanly in stateless Streamable HTTP mode
  if (req.method === "GET" || req.method === "DELETE") {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Stateless Streamable HTTP MCP endpoint accepts POST requests with JSON-RPC payloads.",
      },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on("close", () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("[mcp] Error handling request:", err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Internal MCP server error." },
        id: null,
      });
    }
  }
}
