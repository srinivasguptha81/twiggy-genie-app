import "dotenv/config";
import { runEvalSuite } from "../server/evals.ts";

const args = process.argv.slice(2);
const limitArg = args.find((a) => a.startsWith("--limit="));
const modeArg = args.find((a) => a.startsWith("--mode="));

const limit = limitArg ? Number(limitArg.split("=")[1]) : 40;
const mode = (modeArg ? modeArg.split("=")[1] : "auto") as "auto" | "live_llm" | "deterministic_mcp";

async function main() {
  console.log(`\nRunning Twiggy Genie Eval Suite (limit=${limit}, mode=${mode})...\n`);
  const { summary, results } = await runEvalSuite({
    limit,
    mode,
    onProgress: (r, done, total) => {
      const flag = r.passed ? "PASS" : "FAIL";
      const guard = r.blocked_guardrails.length > 0 ? ` [guardrails: ${r.blocked_guardrails.join(",")}]` : "";
      console.log(
        `[${String(done).padStart(2)}/${total}] #${String(r.id).padEnd(2)} ${flag} | tools=${r.tool_calls} | ${r.latency_ms}ms | ${r.text.slice(0, 60)}${guard}`
      );
      if (r.constraint_violations.length > 0) {
        console.log(`       Violations: ${r.constraint_violations.join("; ")}`);
      }
    },
  });

  console.log("\n=== SUMMARY ===");
  console.log(`Run ID:                ${summary.run_id}`);
  console.log(`Mode:                  ${summary.mode}`);
  console.log(`Intents Evaluated:     ${summary.total_intents}`);
  console.log(`Task Success Rate:     ${summary.task_success_rate}% (${summary.passed_intents}/${summary.total_intents})`);
  console.log(`Constraint Violations: ${summary.constraint_violation_count}`);
  console.log(`Avg Tool Calls:        ${summary.avg_tool_calls}`);
  console.log(`Avg Latency:           ${summary.avg_latency_ms} ms`);
  console.log(`Total Est. Cost:       $${summary.total_cost_usd.toFixed(6)}`);
  console.log("===============\n");

  const failed = results.filter((r) => !r.passed);
  if (failed.length > 0) {
    console.log(`Failed intents (${failed.length}):`);
    for (const f of failed) {
      console.log(`  #${f.id}: ${f.constraint_violations.join(", ")} -> ${f.reply_excerpt}`);
    }
  }
}

main().catch((err) => {
  console.error("Eval failed:", err);
  process.exit(1);
});
