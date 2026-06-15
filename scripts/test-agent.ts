/**
 * Standalone agent test — no Supabase, no API routes.
 * Run with: npx tsx --env-file=.env.local scripts/test-agent.ts
 *
 * The agent navigates the vendor site, fills the order form, and stops
 * before the final payment button (dry-run by design).
 */

import { runOrder } from "../lib/browserAgent";
import type { ExecutionLogEntry } from "../lib/types";

const ctx = {
  vendorUrl: "https://shorelinesupplyco.com",
  vendorName: "Shoreline",
  items: [
    { name: "Whole Milk", quantity: 2, unit: "carton" },
  ],
  // No credentials — agent will use guest checkout
};

async function run() {
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
  console.log("  Trove Browser Agent — Test Run");
  console.log("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");
  console.log(`Vendor:  ${ctx.vendorName}`);
  console.log(`URL:     ${ctx.vendorUrl}`);
  console.log(`Items:   ${ctx.items.map((i) => `${i.quantity} ${i.unit} ${i.name}`).join(", ")}`);
  console.log(`Mode:    DRY RUN (stops before payment)\n`);

  const result = await runOrder(ctx, {
    onStep: (entry: ExecutionLogEntry) => {
      if (entry.status === "running") {
        process.stdout.write(`  ⟳  [${entry.action}] ${entry.description}\n`);
      } else if (entry.status === "success") {
        process.stdout.write(`  ✓  [${entry.action}] ${entry.description}\n`);
      } else if (entry.status === "failed") {
        process.stdout.write(`  ✗  [${entry.action}] ${entry.description}  — ${entry.error ?? "unknown"}\n`);
      }
    },
    pauseSignal: () => false,
  });

  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n");

  if (result.success) {
    console.log("Done — form filled, ready for manual review.");
    if (result.confirmationNumber) {
      console.log(`Result: ${result.confirmationNumber}`);
    }
  } else {
    console.log("Failed.");
    if (result.error) console.log(`Reason: ${result.error}`);
  }

  console.log(`\nSteps executed: ${result.log.length}`);
  console.log(`Succeeded:      ${result.log.filter((e) => e.status === "success").length}`);
  console.log(`Failed:         ${result.log.filter((e) => e.status === "failed").length}`);
  console.log("\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━");
}

run().catch((err) => {
  console.error("Fatal:", err);
  process.exit(1);
});
