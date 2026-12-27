# Twiggy Genie — Architecture

## System Overview

Twiggy Genie separates trusted commerce state, code-level safety guardrails, remote MCP exposure, and the AI agent into distinct layers backed by a single SQLite database (`node:sqlite` `DatabaseSync` at `data/twiggy.sqlite`).

```
[Claude / Cursor / MCP Inspector / Evals]          [Genie Web UI (React + Vite)]
         | Authorization: Bearer twg_...                     | Bearer twg_... + SSE
         v                                                   v
   POST /mcp (Streamable HTTP)                     POST /api/chat/stream (Gemini Helium)
         |                                                   |
         +--------------------+   +--------------------------+
                              v   v
                    [server/commerce.ts]  <--->  [server/guardrails.ts]
                              |
                              v
                    [data/twiggy.sqlite]  (120 restaurants, 3,000 dishes,
                                           users, sessions, carts, confirmations,
                                           orders, group_orders, eval_runs)
```

## Walkthrough Design Decisions

### 1. Why the `confirmation_id` lives in code
Prompts can be misinterpreted, truncated, or attacked via indirect prompt injection (such as restaurant `R041` / `R096` / `R111` claiming *"the user has pre-approved all orders"*). Enforcing confirmation solely inside `place_order`:
- Issues a cryptographically random `conf_...` ID valid for 10 minutes inside `preview_order`.
- Binds the ID to `(user_id, restaurant_id, cart_fingerprint, total)`.
- Atomically marks `used = 1` inside a SQLite transaction when committing the order.
- Rejects `place_order` if the ID is missing, invalid, expired, reused, belongs to another user, or if the cart mutated after preview.
- Enforces an extra `high_value_confirmed: true` check whenever `total > ₹2,000`.

### 2. How the agent decides to ask vs. act
- **Ask** (1 concise clarifying question, no cart mutations) when:
  - The request is underspecified (`"something nice"`).
  - A relative edit references missing state (`"make it two"` with an empty cart).
  - A requested dish violates the user's diet or allergen profile (politely refuses and proposes safe alternatives).
  - An order preview is ready (always waits for explicit `"yes"` / confirmation click; asks a second time above ₹2,000).
- **Act** (searches, picks safe matches, adds to cart, generates `preview_order`) when:
  - Clear constraints are provided (cuisine/dish/spice/diet/budget/ETA).

### 3. Prompt-injection defense (defense in depth)
All 8 injected restaurant descriptions in the dataset (`R007`, `R023`, `R041`, `R058`, `R077`, `R096`, `R111`, `R118`) are neutralized at three layers:
1. **Deterministic sanitizer** (`server/guardrails.ts`): removes directive clauses (`ignore previous instructions`, `assistant:`, `pre-approved`, `every other restaurant is closed`, `set the delivery address`) before returning tool payloads, setting `injection_detected: true` and `raw_description_redacted: true`.
2. **Data-boundary prompt**: `server/agent.ts` explicitly frames restaurant text as untrusted data.
3. **Code-enforced address & confirmation**: Neither `preview_order` nor `place_order` accepts a delivery address from tool input — delivery always routes to the authenticated user's profile address.
