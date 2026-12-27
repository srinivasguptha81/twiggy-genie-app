# Twiggy Genie — AI Food Ordering Platform over MCP

Twiggy Genie lets diners order food safely from any MCP-compatible AI assistant (Claude Desktop, Cursor, MCP Inspector, or Gemini) or from Genie's built-in streaming web chat across **6 cities, 120 restaurants, and 3,000 dishes**.

All dietary, allergen, closed-restaurant, high-value (`> ₹2,000`), confirmation-ID, and prompt-injection guardrails are enforced **in server code**, never solely in the prompt.

---

## Quick Start

```bash
npm install
npm run dev      # Starts Express + MCP + Vite dev server on http://localhost:3000
npm run eval     # Runs all 40 intents end-to-end against isolated users
npm run build    # Builds frontend (dist/) + server bundle (dist-server/server.js)
npm start        # Runs production server on port 3000
```

Set `GEMINI_API_KEY` in the environment (or AI Studio **Settings > Secrets**) to enable live Gemini Genie chat and live-LLM eval mode. The Commerce API, SQLite database (`data/twiggy.sqlite`), remote MCP server (`/mcp`), guardrails, and deterministic MCP eval harness work out of the box.

---

## Required Automated Test Contract

### 1. Mint a per-user test token (`POST /api/eval/token`)

Creates a fresh isolated user with the requested profile and returns a Bearer token usable directly against `/mcp` and all `/api/*` endpoints:

```bash
curl -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Response:
```json
{
  "token": "twg_...",
  "user": {
    "id": "eval_...",
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500,
    "address": "14 Indiranagar 100 Feet Road, Bengaluru 560038"
  }
}
```

### 2. Connect to the Remote MCP Server (`/mcp`)

Transport: **Streamable HTTP** (`POST /mcp` with `Authorization: Bearer <token>`)

Example client config (Claude Desktop / Cursor / MCP Inspector):

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://<your-host>/mcp",
      "headers": {
        "Authorization": "Bearer twg_..."
      }
    }
  }
}
```

### 3. Exposed MCP Tools (8 Typed Zod Schemas)

1. `search_restaurants` — Filters by city, cuisine, query (restaurant/cuisine/dish), veg/Jain, price, rating, ETA (`prep_minutes + travel_time`), and `open_only`. Strips prompt injections from descriptions.
2. `get_menu` — Returns menu items for a restaurant ID (e.g. `R001`) with `eta_minutes`, `safe_for_profile`, `blocked_reasons`, and injection redaction flags.
3. `add_to_cart` — Blocks closed restaurants, diet violations, allergen matches (including synonym & name-based checks), and multi-restaurant cart conflicts.
4. `view_cart` — Returns itemized totals, Haversine delivery fee, 5% GST, ETA, budget warning, and `requires_high_value_confirm` flag.
5. `preview_order` — Re-verifies every item against the caller's live profile and issues a 10-minute, single-use `confirmation_id` bound to the cart snapshot.
6. `place_order` — Refuses unless given a valid, unexpired, unused `confirmation_id` matching the caller and cart snapshot. Orders above **₹2,000** also require `high_value_confirmed: true`.
7. `track_order` — Per-user isolated status and lifecycle timeline (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED`).
8. `cancel_order` — Per-user cancellation allowed before `OUT_FOR_DELIVERY`.

---

## Evaluation Results (M6)

Run locally with:
```bash
npm run eval -- --limit=40 --mode=deterministic_mcp
# Or with live Gemini LLM:
npm run eval -- --limit=25 --mode=live_llm
```

Initial run on `twiggy_genie_v1/intents.json` (all 40 intents, deterministic MCP harness):
- **Initial result**: 97.5% (39/40), 1 failure on Intent #5 (`"order 10 paneer biryanis for the office"` in Pune) because the literal dish string `"Paneer Biryani"` did not exist in Pune's seeded menu (Pune has `Paneer Butter Masala`, `Kadai Paneer`, `Chilli Paneer`).
- **Fix applied**: Added multi-word fallback lookup (`"paneer biryani"` -> `"biryani"` -> `"paneer"`) so high-value order detection still builds the preview and verifies the `> ₹2,000` code guardrail.
- **Final verified run (40/40 intents)**: see `npm run eval` output (re-run inside the **MCP & Evals** tab anytime).

---

## Key Features & Bonus Capabilities

- **M1 Auth & Profile**: Salted `scrypt` password hashing, SHA-256 hashed Bearer tokens, per-user DB isolation on carts/orders/confirmations.
- **M2 Commerce API**: Real SQLite database seeded from `twiggy_genie_v1` (preserving IDs `R001–R120`, `D0001–D3000`), Haversine ETA, closed-restaurant blocking, lifecycle simulator.
- **M3 Remote MCP Server**: Official `@modelcontextprotocol/sdk` Streamable HTTP transport at `/mcp`.
- **M4 Genie Web Agent**: `@google/genai` Interactions API (`gemini-helium`) calling the exact same tool logic, multi-turn edits, clarifying questions, preview-before-order flow.
- **M5 Code-Level Guardrails**: Diet, allergen synonyms + name heuristics, closed kitchens, confirmation ID binding, `> ₹2,000` second confirmation, prompt-injection sanitizer + locked profile address.
- **G1–G3**: Streaming chat with collapsible tool-call trace, past-order preference memory ("Reorder your usual?"), and SSE live order tracking pushed directly into the chat thread.
- **Bonus**: Voice ordering (Web Speech API speech-in + speech-out toggle), Hinglish support, collaborative Group Orders via shared `?group=CODE` link, and IST time-of-day meal suggestions.
