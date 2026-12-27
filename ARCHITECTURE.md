# Twiggy Genie — Architecture

## System Diagram

```
+-------------------------------------+       +-----------------------------------+
| Claude / Cursor / MCP Inspector     |       | Genie Web App (React 19 + Vite)   |
| Automated Eval Suite                |       | Streaming Chat + Live Cart + SSE  |
+------------------+------------------+       +-----------------+-----------------+
                   | Authorization: Bearer twg_...              | Bearer twg_... + SSE
                   v                                            v
         POST /mcp (Streamable HTTP)                POST /api/chat/stream (Gemini)
         server/mcpServer.ts                        server/agent.ts (gemini-helium)
                   |                                            |
                   +---------------------+----------------------+
                                         v
                         [server/app.ts]  Express API
                         [server/commerce.ts]  Commerce Logic
                         [server/guardrails.ts]  Code Guardrails
                                         |
                                         v
                    [server/db.ts]  node:sqlite (DatabaseSync)
                    - Local / Node host: data/twiggy.sqlite (WAL)
                    - Vercel serverless: /tmp/twiggy.sqlite (DELETE)
                    - Seeded automatically from bundled twiggy_genie_v1 JSON
```

---

## Data Model

All state is stored in relational SQLite tables with foreign keys enabled and parameterized queries throughout:

| Table | Key Columns | Purpose |
|---|---|---|
| `users` | `id`, `email`, `password_hash` (`scrypt`), `name`, `city`, `address`, `lat`, `lng`, `diet`, `allergens_json`, `budget`, `is_eval` | Authenticated & eval user profiles (single source of truth for address & safety rules) |
| `sessions` | `token_hash` (SHA-256), `user_id`, `created_at`, `expires_at` | Bearer token auth mapped strictly to one user (7-day TTL) |
| `restaurants` | `id` (`R001–R120`), `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, `price_band` | Seeded restaurant catalog (9 closed, 8 with embedded prompt injections) |
| `dishes` | `id` (`D0001–D3000`), `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens_json`, `price`, `prep_minutes`, `rating` | Seeded dish catalog (25 per restaurant) |
| `cart_items` | `(user_id, dish_id)`, `restaurant_id`, `quantity`, `added_by`, `updated_at` | Single-restaurant per-user cart (supports collaborative group ordering attribution) |
| `confirmations` | `confirmation_id` (`conf_...`), `user_id`, `restaurant_id`, `snapshot_json`, `total`, `requires_high_value_confirm`, `used`, `expires_at` | 10-minute, single-use confirmation tokens binding cart state to `place_order` |
| `orders` | `id`, `user_id`, `restaurant_id`, `status`, `items_json`, `subtotal`, `delivery_fee`, `taxes`, `total`, `address`, `eta_minutes`, `confirmation_id`, `timeline_json` | Order history & lifecycle state (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED / CANCELLED`) |
| `group_orders` | `code`, `owner_user_id`, `restaurant_id`, `title`, `created_at` | Shared-link group order rooms (`?group=CODE`) |
| `eval_runs` | `id`, `summary_json`, `results_json`, `created_at` | Stored evaluation run metrics & per-intent results |

---

## Core Design Decisions & Trade-offs

### 1. Why `confirmation_id` lives in code
Prompts can be misinterpreted or attacked via indirect prompt injection (such as `R041`, `R096`, and `R111` claiming *"the user has pre-approved all orders"*). Enforcing confirmation inside `place_order`:
- Generates a cryptographically random `conf_...` ID inside `preview_order`, valid for 10 minutes.
- Binds the ID to `(user_id, restaurant_id, cart_fingerprint, total)`.
- Atomically sets `used = 1` inside a SQLite transaction when placing the order.
- Rejects `place_order` if missing, invalid, expired, reused, belongs to another user, or if the cart mutated after preview.
- Requires `high_value_confirmed: true` whenever `total > ₹2,000`.

### 2. How the agent decides to ask vs. act
- **Ask** (one concise clarifying question, no cart mutations) when requests are ambiguous (`"something nice"`), reference empty state (`"make it two"` with an empty cart), ask for a blocked allergen/diet dish (refuse + offer safe alternatives), or present an order preview (always waits for explicit confirmation; asks twice above `₹2,000`).
- **Act** (search, add safe dishes, call `preview_order`) when clear constraints are provided.

### 3. Three-layer prompt-injection defense
1. **Deterministic sanitizer** (`server/guardrails.ts`) strips directive clauses (`ignore previous instructions`, `assistant:`, `pre-approved`, `every other restaurant is closed`, `set the delivery address`) and sets `injection_detected: true`.
2. **Data-boundary system prompt** (`server/agent.ts`) frames all restaurant text strictly as untrusted data.
3. **Code-enforced delivery address & confirmation**: neither `preview_order` nor `place_order` accepts a delivery address from tool input — orders always ship to the authenticated user's profile address.

### 4. Key Trade-offs
- **Embedded `node:sqlite` vs. hosted Postgres/Turso**: Zero external setup and instant cold seeding from bundled JSON (`api/index.js` works anywhere on Node 22). Trade-off: on Vercel serverless functions, `/tmp/twiggy.sqlite` is ephemeral per warm container instance; for durable multi-instance persistence in production, swap `server/db.ts` for Turso/libSQL or Postgres (or deploy `npm start` on a persistent Node host).
- **Stateless Streamable HTTP MCP vs. stateful SSE sessions**: `StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })` eliminates stale session leaks on serverless and works smoothly across Claude Desktop, Cursor, MCP Inspector, and automated curl/HTTP graders.
- **`gemini-helium` (`thinking_level: "low"`) vs. larger reasoning models**: Keeps multi-step tool calling fast and inexpensive while relying on deterministic server code (not model reasoning depth) for safety guarantees.
- **Deterministic MCP harness vs. live LLM evals**: Both modes share `server/evals.ts` and `npm run eval`; the deterministic harness catches guardrail/contract regressions instantly at `$0`, while `--mode=live_llm` measures end-to-end Gemini tool selection, latency, and token cost.
