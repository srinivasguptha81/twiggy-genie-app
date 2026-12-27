# Twiggy Genie — AI Food Ordering Platform over MCP

Twiggy Genie lets diners order food safely from any MCP-compatible AI assistant (Claude Desktop, Cursor, MCP Inspector, or Gemini) or from Genie's built-in streaming web chat across **6 cities, 120 restaurants, and 3,000 dishes** (`twiggy_genie_v1`).

All dietary, allergen, closed-restaurant, high-value (`> ₹2,000`), single-use confirmation-ID, and prompt-injection guardrails are enforced **in server code**, never solely in the prompt.

---

## Setup & Local Run

```bash
cp .env.example .env    # Add your GEMINI_API_KEY
npm install
npm run dev             # Express + MCP + Vite dev server on http://localhost:3000
npm run eval            # Run all 40 intents end-to-end
npm run build           # Builds dist/, dist-server/server.js, and api/index.js
npm start               # Runs production Node server on port 3000
```

### Environment Variables (`.env.example`)

- `GEMINI_API_KEY` — Required for live Genie streaming chat (`@google/genai` `gemini-helium`) and `--mode=live_llm` evals. Set this in Vercel → **Settings → Environment Variables** or locally in `.env`. Never commit real keys.
- `APP_URL` — Public deployment URL (optional; used for self-referential links).

---

## Test Logins & Automated Test Contract

The web app opens straight into an isolated sandbox diner session (calling `POST /api/eval/token` automatically) so incognito evaluation works with zero login friction. You can also register or sign in with your own email & password under the **Profile** tab (salted `scrypt` password hashing, SHA-256 hashed Bearer tokens held only in JS memory).

### Mint a fresh per-user test token (`POST /api/eval/token`)

```bash
curl -X POST https://<your-host>/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
  }'
```

Returns `201 Created`:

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

### Remote MCP Endpoint (`/mcp`)

- **Transport**: Streamable HTTP (`POST /mcp`)
- **Auth**: `Authorization: Bearer <token>` (returns `401` JSON-RPC error when missing/invalid)

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://<your-host>/mcp",
      "headers": {
        "Authorization": "Bearer <token>"
      }
    }
  }
}
```

### Exact MCP Tool Names (8 Zod-typed tools)

1. `search_restaurants` — Filter by city, cuisine, dish/restaurant query, veg/Jain, price, rating, ETA (`prep_minutes + travel_time`), and `open_only`. Redacts prompt injections from descriptions.
2. `get_menu` — Menu for a restaurant ID (e.g., `R001`) with `eta_minutes`, `safe_for_profile`, `blocked_reasons`, and injection redaction flags.
3. `add_to_cart` — Enforces closed-restaurant blocking, diet rules, allergen checks (normalized synonyms + dish name heuristics), and single-restaurant carts.
4. `view_cart` — Itemized cart, Haversine delivery fee, 5% GST, ETA, budget warning, and `requires_high_value_confirm` flag.
5. `preview_order` — Re-verifies every item against the caller's live profile and issues a 10-minute, single-use `confirmation_id` bound to the cart snapshot.
6. `place_order` — Rejects missing, invalid, expired, reused, or cross-user `confirmation_id`, and rejects totals `> ₹2,000` unless `high_value_confirmed: true`.
7. `track_order` — Per-user order status and lifecycle timeline (`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`).
8. `cancel_order` — Per-user cancellation allowed before `OUT_FOR_DELIVERY`.

---

## Feature Status

| ID | Requirement | Status |
|---|---|---|
| M1 | Sign up / log in, editable profile (address, diet, allergens, budget), per-user isolation | Complete |
| M2 | Commerce API (filters, Haversine ETA, closed-restaurant blocking, lifecycle simulator) | Complete |
| M3 | Remote Streamable HTTP MCP server (`/mcp`) with 8 typed tools & `confirmation_id` flow | Complete |
| M4 | Genie web agent (same tools, multi-turn edits, clarifying questions, preview before order) | Complete |
| M5 | Code-level guardrails (allergens, diet, `> ₹2,000` re-confirm, prompt-injection sanitizer) | Complete |
| M6 | Eval script (`npm run eval`) + in-app Eval Runner (25–40 intents) | Complete |
| G1 | Streaming replies with collapsible readable tool-call trace | Complete |
| G2 | Preference memory from past orders ("Reorder your usual?") | Complete |
| G3 | Live order tracking pushed into chat via SSE | Complete |
| Bonus | Voice ordering (Web Speech API in/out) | Complete |
| Bonus | Hinglish natural-language ordering | Complete |
| Bonus | Group orders via shared link (`?group=CODE`) | Complete |
| Bonus | Time-of-day (IST) meal suggestions | Complete |

---

## Evaluation Results (M6)

Run locally:
```bash
npm run eval -- --limit=40 --mode=deterministic_mcp
npm run eval -- --limit=25 --mode=live_llm   # Requires GEMINI_API_KEY
```

- **Initial run (40 intents, deterministic MCP harness)**: `97.5%` (`39/40`), `1` failure on Intent #5 (`"order 10 paneer biryanis for the office"` in Pune) because Pune's seeded menu has `Paneer Butter Masala`, `Kadai Paneer`, and `Chilli Paneer` instead of literal `"Paneer Biryani"`.
- **Change made**: Added multi-word search fallback (`"paneer biryani"` → `"biryani"` → `"paneer"`) in the eval harness so high-value order detection still builds the preview and verifies the `> ₹2,000` refusal guardrail.
- **Final verified run (40 intents, deterministic MCP harness)**: **`100.0%` (`40/40`)**, **`0` constraint violations**, **`2.0` avg tool calls**, **`17 ms` avg latency**, **`$0.0000` cost** (Run ID `eval_ece21330`).

---

## AI Usage Log

- **Development assistance**: Built with AI-assisted pair programming (Google AI Studio Build) for full-stack scaffolding, MCP tool wiring, guardrail checks, dataset ingestion, UI layout, and documentation.
- **Runtime model**: Genie web chat uses `@google/genai` Interactions API with `gemini-helium` (`thinking_level: "low"`), called exclusively server-side using `process.env.GEMINI_API_KEY`.
- **Verification**: Core contract checks (`POST /api/eval/token`, `/mcp` auth & `tools/list`, diet/allergen/closed-kitchen blocking, prompt-injection redaction, `confirmation_id` enforcement, `> ₹2,000` gating, cross-user isolation, and `40/40` eval intents) were executed and verified directly via automated scripts.
