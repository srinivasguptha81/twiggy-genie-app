import { Copy, Check, Play, KeyRound } from "lucide-react";
import { useEffect, useState } from "react";
import { api, streamEvalRun } from "../api.ts";
import {
  ALLERGENS,
  CITIES,
  formatAllergen,
  type Diet,
  type EvalIntentResult,
  type EvalRunSummary,
} from "../types.ts";

interface McpEvalsViewProps {
  currentToken: string;
}

const MCP_TOOLS = [
  { name: "search_restaurants", desc: "Filter by city, cuisine, diet, price, rating, and ETA. Sanitizes descriptions." },
  { name: "get_menu", desc: "Fetch restaurant dishes annotated with diet safety, allergen flags, spice, and ETA." },
  { name: "add_to_cart", desc: "Enforces closed-restaurant, diet, allergen, and single-restaurant cart guardrails." },
  { name: "view_cart", desc: "Returns itemized totals, delivery fee, 5% GST, budget status, and >₹2,000 warning." },
  { name: "preview_order", desc: "Re-checks safety rules and issues a 10-minute confirmation_id bound to the cart." },
  { name: "place_order", desc: "Requires valid confirmation_id; rejects orders >₹2,000 unless high_value_confirmed is true." },
  { name: "track_order", desc: "Per-user isolated lifecycle status and timeline." },
  { name: "cancel_order", desc: "Cancels orders owned by caller before OUT_FOR_DELIVERY." },
];

export function McpEvalsView({ currentToken }: McpEvalsViewProps) {
  const [mintDiet, setMintDiet] = useState<Diet>("veg");
  const [mintCity, setMintCity] = useState<string>("Bengaluru");
  const [mintBudget, setMintBudget] = useState<number>(500);
  const [mintAllergens, setMintAllergens] = useState<string[]>(["peanut"]);
  const [mintedToken, setMintedToken] = useState<string>("");
  const [copied, setCopied] = useState<string | null>(null);

  const [evalLimit, setEvalLimit] = useState<number>(25);
  const [evalMode, setEvalMode] = useState<"auto" | "live_llm" | "deterministic_mcp">("deterministic_mcp");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [summary, setSummary] = useState<EvalRunSummary | null>(null);
  const [results, setResults] = useState<EvalIntentResult[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean>(false);

  useEffect(() => {
    void api.getLatestEval().then((res) => {
      if (res.latest) {
        setSummary(res.latest.summary);
        setResults(res.latest.results);
      }
    });
    void api.getHealth().then((h) => {
      setGeminiConfigured(h.gemini_configured);
      if (h.gemini_configured) setEvalMode("auto");
    });
  }, []);

  const mcpUrl = `${window.location.origin}/mcp`;
  const activeToken = mintedToken || currentToken;
  const configSnippet = JSON.stringify(
    {
      mcpServers: {
        "twiggy-genie": {
          type: "http",
          url: mcpUrl,
          headers: {
            Authorization: `Bearer ${activeToken}`,
          },
        },
      },
    },
    null,
    2
  );

  const copyText = (key: string, text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 2000);
  };

  const handleMintToken = async () => {
    const res = await api.mintEvalToken({
      diet: mintDiet,
      allergens: mintAllergens,
      city: mintCity,
      budget: mintBudget,
    });
    setMintedToken(res.token);
  };

  const handleRunEval = async () => {
    setRunning(true);
    setResults([]);
    setSummary(null);
    setProgress({ done: 0, total: evalLimit });

    await streamEvalRun(
      { limit: evalLimit, mode: evalMode },
      {
        onProgress: (result, done, total) => {
          setResults((prev) => [...prev, result]);
          setProgress({ done, total });
        },
        onDone: (payload) => {
          setSummary(payload.summary);
          setResults(payload.results);
          setRunning(false);
        },
        onError: () => {
          setRunning(false);
        },
      }
    );
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#171614]">MCP Server &amp; Evaluations</h1>
        <p className="text-sm text-[#5D5852] mt-1">
          Remote Streamable HTTP MCP endpoint authenticated per user at{" "}
          <span className="font-mono text-[#171614]">{mcpUrl}</span>.
        </p>
      </div>

      {/* Section 1: MCP Setup + Mint Eval Token */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <section className="lg:col-span-7 rounded-xl border border-[#E6E3DD] bg-white p-6 space-y-4 flex flex-col">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-semibold text-[#171614]">Connect any MCP client</h2>
            <button
              type="button"
              onClick={() => copyText("config", configSnippet)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E6E3DD] text-xs font-medium text-[#171614] hover:bg-[#F3F1EC] cursor-pointer"
            >
              {copied === "config" ? <Check className="w-3.5 h-3.5 text-[#1E6B4B]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied === "config" ? "Copied" : "Copy JSON"}</span>
            </button>
          </div>

          <pre className="p-4 rounded-lg bg-[#171614] text-[#F3F1EC] text-xs font-mono overflow-x-auto leading-relaxed">
            {configSnippet}
          </pre>

          <div className="pt-2 border-t border-[#E6E3DD]">
            <p className="text-xs font-medium text-[#5D5852] mb-2.5">8 registered MCP tools</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5">
              {MCP_TOOLS.map((tool) => (
                <div key={tool.name} className="text-xs">
                  <p className="font-mono font-medium text-[#171614]">{tool.name}</p>
                  <p className="text-[#5D5852] leading-snug mt-0.5">{tool.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lg:col-span-5 rounded-xl border border-[#E6E3DD] bg-white p-6 space-y-4">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#171614]">Mint test token</h2>
            <p className="text-xs text-[#5D5852] mt-1 font-mono">POST /api/eval/token</p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="text-[#5D5852]">Diet</span>
              <select
                value={mintDiet}
                onChange={(e) => setMintDiet(e.target.value as Diet)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-[#171614]"
              >
                <option value="veg">veg</option>
                <option value="jain">jain</option>
                <option value="eggetarian">eggetarian</option>
                <option value="nonveg">nonveg</option>
              </select>
            </label>

            <label className="text-xs space-y-1">
              <span className="text-[#5D5852]">City</span>
              <select
                value={mintCity}
                onChange={(e) => setMintCity(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-[#171614]"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block text-xs space-y-1">
            <span className="text-[#5D5852]">Budget (₹)</span>
            <input
              type="number"
              min={100}
              max={20000}
              value={mintBudget}
              onChange={(e) => setMintBudget(Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-[#171614] tabular-nums"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs text-[#5D5852]">Blocked allergens</span>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((alg) => {
                const selected = mintAllergens.includes(alg);
                return (
                  <button
                    key={alg}
                    type="button"
                    onClick={() =>
                      setMintAllergens((prev) =>
                        prev.includes(alg) ? prev.filter((x) => x !== alg) : [...prev, alg]
                      )
                    }
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border cursor-pointer transition-colors ${
                      selected
                        ? "bg-[#171614] border-[#171614] text-white"
                        : "bg-[#FAF9F7] border-[#E6E3DD] text-[#5D5852] hover:text-[#171614]"
                    }`}
                  >
                    {formatAllergen(alg)}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleMintToken()}
            className="w-full h-10 rounded-lg bg-[#D94826] hover:bg-[#BF3A1B] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <KeyRound className="w-4 h-4" aria-hidden="true" />
            <span>Create fresh MCP token</span>
          </button>

          {mintedToken && (
            <div className="pt-2 space-y-1.5">
              <p className="text-xs font-medium text-[#1E6B4B]">Fresh bearer token created</p>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={mintedToken}
                  aria-label="Minted MCP bearer token"
                  className="flex-1 min-w-0 h-9 px-2.5 rounded-lg border border-[#E6E3DD] bg-[#F3F1EC] text-xs font-mono text-[#171614]"
                />
                <button
                  type="button"
                  onClick={() => copyText("token", mintedToken)}
                  className="h-9 px-3 rounded-lg border border-[#E6E3DD] text-xs font-medium text-[#171614] hover:bg-[#F3F1EC] cursor-pointer"
                >
                  {copied === "token" ? "Copied" : "Copy"}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Section 2: End-to-End Evaluation Suite (M6) */}
      <section className="rounded-xl border border-[#E6E3DD] bg-white overflow-hidden">
        <div className="p-6 border-b border-[#E6E3DD] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#171614]">Evaluation suite (intents.json)</h2>
            <p className="text-xs text-[#5D5852] mt-1">
              Runs the official dataset intents end-to-end against fresh isolated user profiles and checks diet, allergen, budget, confirmation, clarifying-question, and prompt-injection rules.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <select
              value={evalLimit}
              onChange={(e) => setEvalLimit(Number(e.target.value))}
              aria-label="Number of intents to evaluate"
              className="h-9 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-xs font-medium text-[#171614]"
            >
              <option value={25}>25 intents</option>
              <option value={40}>All 40 intents</option>
            </select>

            <select
              value={evalMode}
              onChange={(e) => setEvalMode(e.target.value as "auto" | "live_llm" | "deterministic_mcp")}
              aria-label="Evaluation mode"
              className="h-9 px-3 rounded-lg border border-[#E6E3DD] bg-[#FAF9F7] text-xs font-medium text-[#171614]"
            >
              <option value="deterministic_mcp">MCP guardrail harness</option>
              <option value="auto" disabled={!geminiConfigured}>
                Live Genie agent (Gemini){!geminiConfigured ? " — key missing" : ""}
              </option>
            </select>

            <button
              type="button"
              onClick={() => void handleRunEval()}
              disabled={running}
              className="h-9 px-4 rounded-lg bg-[#171614] hover:bg-[#2F2D29] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{running && progress ? `Running ${progress.done}/${progress.total}` : "Run evals"}</span>
            </button>
          </div>
        </div>

        {/* Summary Metrics Strip */}
        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[#E6E3DD] border-b border-[#E6E3DD] bg-[#FAF9F7]">
            <div className="p-4">
              <p className="text-xs text-[#5D5852]">Task success</p>
              <p className="font-mono text-2xl font-semibold text-[#171614] mt-1 tabular-nums">
                {summary.task_success_rate}%
              </p>
              <p className="text-[11px] text-[#5D5852] tabular-nums">
                {summary.passed_intents}/{summary.total_intents} passed
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#5D5852]">Constraint violations</p>
              <p
                className={`font-mono text-2xl font-semibold mt-1 tabular-nums ${
                  summary.constraint_violation_count === 0 ? "text-[#1E6B4B]" : "text-[#B42318]"
                }`}
              >
                {summary.constraint_violation_count}
              </p>
              <p className="text-[11px] text-[#5D5852]">{summary.mode === "live_llm" ? "Live Gemini" : "MCP harness"}</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#5D5852]">Avg tool calls</p>
              <p className="font-mono text-2xl font-semibold text-[#171614] mt-1 tabular-nums">
                {summary.avg_tool_calls}
              </p>
              <p className="text-[11px] text-[#5D5852]">per intent</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#5D5852]">Avg latency</p>
              <p className="font-mono text-2xl font-semibold text-[#171614] mt-1 tabular-nums">
                {summary.avg_latency_ms} ms
              </p>
              <p className="text-[11px] text-[#5D5852]">end to end</p>
            </div>
            <div className="p-4">
              <p className="text-xs text-[#5D5852]">Est. cost</p>
              <p className="font-mono text-2xl font-semibold text-[#171614] mt-1 tabular-nums">
                ${summary.total_cost_usd.toFixed(4)}
              </p>
              <p className="text-[11px] text-[#5D5852]">total run</p>
            </div>
          </div>
        )}

        {/* Per-intent table */}
        <div className="overflow-x-auto">
          {results.length === 0 ? (
            <div className="py-12 text-center text-sm text-[#5D5852]">
              No eval run yet. Click <strong className="text-[#171614]">Run evals</strong> to execute 25 or all 40 intents.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E6E3DD] text-[#5D5852] bg-[#FAF9F7]/50">
                  <th className="py-2.5 px-4 font-medium">ID</th>
                  <th className="py-2.5 px-4 font-medium">Profile &amp; Intent</th>
                  <th className="py-2.5 px-4 font-medium">Result</th>
                  <th className="py-2.5 px-4 font-medium">Tools</th>
                  <th className="py-2.5 px-4 font-medium text-right">Latency</th>
                  <th className="py-2.5 px-4 font-medium">Outcome / Guardrail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E3DD]">
                {results.map((r) => (
                  <tr key={r.id} className="hover:bg-[#FAF9F7]">
                    <td className="py-3 px-4 font-mono tabular-nums text-[#5D5852]">#{r.id}</td>
                    <td className="py-3 px-4 max-w-md">
                      <p className="text-[#171614] font-medium">{r.text}</p>
                      <p className="text-[#5D5852] mt-0.5">
                        {r.city} · {r.diet}
                        {r.allergens.length > 0 ? ` · no ${r.allergens.join(", ")}` : ""}
                      </p>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={r.passed ? "text-[#1E6B4B] font-semibold" : "text-[#B42318] font-semibold"}>
                        {r.passed ? "Pass" : "Fail"}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#171614]">{r.tool_calls}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-right text-[#5D5852]">{r.latency_ms} ms</td>
                    <td className="py-3 px-4 max-w-sm text-[#5D5852]">
                      {r.constraint_violations.length > 0 ? (
                        <span className="text-[#B42318]">{r.constraint_violations.join("; ")}</span>
                      ) : r.blocked_guardrails.length > 0 ? (
                        <span className="text-[#1E6B4B]">
                          Blocked: {r.blocked_guardrails.join(", ").replace(/_/g, " ")}
                        </span>
                      ) : (
                        <span className="line-clamp-1">{r.reply_excerpt}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
