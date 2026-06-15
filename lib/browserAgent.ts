import { chromium, type Page } from "playwright";
import OpenAI from "openai";
import type { ExecutionLogEntry } from "./types";
import type { VendorCredentials } from "./agentCredentials";

// ─── Azure OpenAI client ──────────────────────────────────────────────────────

function getOpenAIClient(): OpenAI {
  return new OpenAI({
    apiKey: process.env.AZURE_OPENAI_KEY!,
    baseURL: `${process.env.AZURE_OPENAI_ENDPOINT}/openai/deployments/${process.env.AZURE_OPENAI_VISION_DEPLOYMENT}`,
    defaultQuery: { "api-version": "2024-08-01-preview" },
    defaultHeaders: { "api-key": process.env.AZURE_OPENAI_KEY! },
  });
}

// ─── Public types ─────────────────────────────────────────────────────────────

export interface OrderItem {
  name: string;
  quantity: number;
  unit: string;
}

export interface BrowserAgentContext {
  vendorUrl: string;
  vendorName: string;
  items: OrderItem[];
  credentials?: VendorCredentials;
}

export interface ExecutionOptions {
  onStep: (entry: ExecutionLogEntry) => void;
  pauseSignal: () => boolean;
  maxSteps?: number;
}

export interface ExecutionResult {
  success: boolean;
  confirmationNumber?: string;
  error?: string;
  log: ExecutionLogEntry[];
}

// ─── Internal action schema ───────────────────────────────────────────────────

interface AgentAction {
  action: "click" | "fill" | "select" | "key" | "navigate" | "scroll" | "wait" | "done";
  description: string;
  /** CSS selector — preferred when the AI can provide a stable one */
  selector?: string;
  /** Visible text of the element as a fallback when selector is unreliable */
  text?: string;
  /** Text to type (fill/key) or option value (select); order summary for done */
  value?: string;
  /** Target URL for navigate actions */
  url?: string;
  reason: string;
}

// ─── Page status check ───────────────────────────────────────────────────────

interface PageStatus {
  outOfStock: boolean;
  hasAddToCart: boolean;
  url: string;
}

async function checkPageStatus(page: Page): Promise<PageStatus> {
  try {
    const url = page.url();
    const bodyText = await page.evaluate(() => document.body.innerText?.slice(0, 8000) ?? "");
    const lower = bodyText.toLowerCase();
    const hasAddToCart = lower.includes("add to cart") || lower.includes("add to bag");

    // On search/listing pages a single OOS card doesn't mean everything is OOS.
    // Only raise outOfStock on individual product pages.
    const isListingPage =
      /\/(search|category|products|browse|catalog|shop)\//i.test(url) ||
      /[?&](q|query|search|searchval|keyword)=/i.test(url) ||
      /\.html$/.test(url.split("?")[0]) && hasAddToCart;

    return {
      outOfStock: isListingPage
        ? false
        : lower.includes("notify me") ||
          lower.includes("out of stock") ||
          lower.includes("currently unavailable") ||
          lower.includes("temporarily unavailable"),
      hasAddToCart,
      url,
    };
  } catch {
    return { outOfStock: false, hasAddToCart: false, url: page.url() };
  }
}

// ─── DOM element extraction ───────────────────────────────────────────────────

async function getInteractiveElements(page: Page): Promise<string> {
  try {
    return await page.evaluate(() => {
      // Form controls — buttons, inputs, selects (capped at 20)
      const formEls = document.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [role="button"]',
      );
      const formLines = Array.from(formEls)
        .slice(0, 20)
        .map((el) => {
          const text = el.innerText?.trim().slice(0, 60) ?? "";
          const placeholder = el.getAttribute("placeholder") ?? "";
          const id = el.id ? `#${el.id}` : "";
          const type = el.getAttribute("type") ?? "";
          const role = el.getAttribute("role") ?? "";
          const tag = el.tagName.toLowerCase();
          return `${tag}${id} [${type || role || tag}] "${text || placeholder}"`;
        })
        .filter(Boolean);

      // Anchor links with their real hrefs — so the AI can navigate directly (capped at 20)
      const linkEls = document.querySelectorAll<HTMLAnchorElement>("a[href]");
      const linkLines = Array.from(linkEls)
        .slice(0, 20)
        .map((el) => {
          const text = el.innerText?.trim().slice(0, 60) ?? "";
          const href = el.getAttribute("href") ?? "";
          if (!text && !href) return "";
          return `a href="${href}" "${text}"`;
        })
        .filter(Boolean);

      return [...formLines, ...linkLines].join("\n");
    });
  } catch {
    return "";
  }
}

// ─── AI decision ─────────────────────────────────────────────────────────────

async function decideAction(
  client: OpenAI,
  ctx: BrowserAgentContext,
  screenshotB64: string,
  interactiveElements: string,
  history: string[],
  outOfStockUrls: Set<string>,
): Promise<AgentAction> {
  const itemList = ctx.items
    .map((i) => `- ${i.quantity} ${i.unit} of ${i.name}`)
    .join("\n");

  const historyText =
    history.length > 0
      ? `Actions taken so far:\n${history.map((h, i) => `${i + 1}. ${h}`).join("\n")}`
      : "No actions taken yet — this is the first step.";

  const blacklistText =
    outOfStockUrls.size > 0
      ? `\nBLACKLISTED (out of stock — do NOT visit again):\n${[...outOfStockUrls].map((u) => `- ${u}`).join("\n")}`
      : "";

  const systemPrompt = `You are a browser automation agent for a café inventory ordering system.

TASK: Place a purchase order on ${ctx.vendorName}'s website.
VENDOR URL: ${ctx.vendorUrl}

ITEMS TO ORDER:
${itemList}

${
  ctx.credentials
    ? `CREDENTIALS: email="${ctx.credentials.username}", password="${ctx.credentials.password}"`
    : "Use guest checkout if login is required."
}

STANDING RULE — applies at every single step throughout the entire session:
If a popup, cookie banner, age gate, newsletter overlay, or any modal is blocking the page, dismiss it FIRST before taking any other action. This rule overrides all phases below.

THINKING CYCLE — follow these phases in order:

PHASE 1 — LOGIN
${ctx.credentials
  ? `Credentials are available. Look for a "Sign In", "Log In", or "Login" link. If you see one, click it and log in with email: "${ctx.credentials.username}" and password: "${ctx.credentials.password}". If you already see a user account name, profile icon, or "Sign Out", you are logged in — skip to Phase 2.`
  : `No credentials provided. Do NOT attempt to log in. If the site requires an account to check out, look for "Guest Checkout", "Continue as Guest", or "Check out as guest" and use that path.`}

PHASE 2 — FIND THE PRODUCT
Use the site's search bar to search for the product by name. Type the name, then press Enter (action="key", value="Enter" on the search input).
On the search results page, look at the product cards. If you can see "Add to Cart" buttons directly on the cards, click one immediately — you do NOT need to navigate to the product detail page first. Only navigate into a product detail page if you need to pick a variant or if no "Add to Cart" is visible on the results page itself.

PRODUCT MATCH RULE — this is critical:
Only select a product if the requested name appears somewhere within the product's title. The product title does not need to be identical, but the key words must be present.
Examples of ACCEPTABLE matches: "Organic Almond Milk 1 Gallon" for "Almond Milk", "Fresh Whole Milk Half Gallon" for "Whole Milk".
Examples of WRONG matches: "Alternate Milk" for "Almond Milk" ("Almond Milk" does not appear in "Alternate Milk"), "Plant Milk" for "Oat Milk", "Dairy Blend" for "Whole Milk".
If the search results do not contain any product whose title includes the requested name, return action="done" with value="PRODUCT_NOT_FOUND: [requested product name]". Do not click anything else.

PHASE 3 — CHECK STOCK
Skip unavailable products. If a product card or detail page shows "Notify Me", "Out of Stock", or "Temporarily Unavailable" instead of "Add to Cart", that product is unavailable — move on to the next one. NEVER click "Notify Me".

PHASE 4 — CONFIGURE
Select the correct quantity and any relevant variant (size, type, grind, flavour) if the page shows options for them.

PHASE 5 — ADD TO CART
Click the "Add to Cart" button.

PHASE 6 — CHECKOUT
Navigate to cart, then proceed to checkout. If prompted to log in, look for "Guest Checkout" or "Continue as Guest" and use that. Fill in any required shipping address and contact info fields.

PHASE 7 — DONE
Return action="done" when you are on the order review or payment page with all required info filled — BEFORE the final "Place Order", "Pay Now", or "Complete Purchase" button. Never click that button.

SELECTOR RULES (critical):
- Use only standard CSS: tag, #id, .class, [attribute="value"]. NEVER use :contains(), :has-text(), or jQuery/XPath.
- To click by visible label, leave "selector" empty and use the "text" field instead.
- After filling a search input, use action="key" with that input's selector and value="Enter" — do not look for a submit button.

${historyText}
${blacklistText}

INTERACTIVE ELEMENTS ON CURRENT PAGE:
${interactiveElements || "(none detected)"}

Respond with ONLY valid JSON — no markdown, no explanation:
{
  "action": "click" | "fill" | "select" | "key" | "navigate" | "scroll" | "wait" | "done",
  "description": "concise human-readable description of what this step does",
  "selector": "standard CSS selector for the element, OR omit if using text-based click",
  "text": "visible button/link text for text-based click (use instead of :contains())",
  "value": "text to type (fill) | key to press e.g. 'Enter' (key) | option value (select) | order summary (done)",
  "url": "full URL to navigate to (navigate only)",
  "reason": "one-line explanation"
}`;

  const response = await client.chat.completions.create({
    model: process.env.AZURE_OPENAI_VISION_DEPLOYMENT ?? "gpt-4o",
    temperature: 0.3,
    max_tokens: 400,
    messages: [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: { url: `data:image/jpeg;base64,${screenshotB64}` },
          },
          { type: "text", text: "What is the next single action to take?" },
        ],
      },
    ],
  });

  const raw = response.choices[0]?.message?.content ?? "{}";
  const json = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();
  return JSON.parse(json) as AgentAction;
}

// ─── Action execution ─────────────────────────────────────────────────────────

async function executeAction(page: Page, action: AgentAction): Promise<void> {
  switch (action.action) {
    case "click": {
      // Try CSS selector first — catch SyntaxError for invalid selectors (e.g. :contains())
      if (action.selector) {
        try {
          const loc = page.locator(action.selector).first();
          if ((await loc.count()) > 0) {
            await loc.click({ timeout: 8000 });
            await page.waitForTimeout(800);
            return;
          }
        } catch {
          // Invalid or unsupported selector — fall through to text-based approach
        }
      }
      // Fall back to visible text match
      if (action.text) {
        await page.getByText(action.text, { exact: false }).first().click({ timeout: 8000 });
        await page.waitForTimeout(800);
        return;
      }
      throw new Error(
        `No target for click — selector: "${action.selector ?? ""}", text: "${action.text ?? ""}"`,
      );
    }

    case "fill": {
      if (!action.selector) throw new Error("fill requires a selector");
      await page.locator(action.selector).first().fill(action.value ?? "", { timeout: 8000 });
      await page.waitForTimeout(400);
      break;
    }

    case "select": {
      if (!action.selector) throw new Error("select requires a selector");
      await page
        .locator(action.selector)
        .first()
        .selectOption(action.value ?? "", { timeout: 8000 });
      await page.waitForTimeout(400);
      break;
    }

    case "key": {
      const key = action.value ?? "Enter";
      if (action.selector) {
        await page.locator(action.selector).first().press(key, { timeout: 5000 });
      } else {
        await page.keyboard.press(key);
      }
      await page.waitForTimeout(1000);
      break;
    }

    case "navigate": {
      const target = action.url ?? action.value ?? "";
      if (!target) throw new Error("navigate requires a url");
      await page.goto(target, { waitUntil: "domcontentloaded", timeout: 20000 });
      await page.waitForTimeout(1200);
      break;
    }

    case "scroll": {
      await page.evaluate(() => window.scrollBy(0, 400));
      await page.waitForTimeout(300);
      break;
    }

    case "wait": {
      await page.waitForTimeout(2000);
      break;
    }
  }
}

// ─── Main entry point ─────────────────────────────────────────────────────────

export async function runOrder(
  ctx: BrowserAgentContext,
  options: ExecutionOptions,
): Promise<ExecutionResult> {
  const { onStep, pauseSignal, maxSteps = 30 } = options;
  const client = getOpenAIClient();
  const log: ExecutionLogEntry[] = [];
  const history: string[] = [];
  let lastFailDesc = "";
  let consecutiveFails = 0;
  const outOfStockUrls = new Set<string>();

  // URL-based stuck detection — reliable regardless of how the AI words its descriptions
  const recentUrls: string[] = [];
  function recordUrl(url: string) {
    recentUrls.push(url);
    if (recentUrls.length > 6) recentUrls.shift();
  }
  function checkUrlStuck(): string | null {
    if (recentUrls.length < 4) return null;
    const last4 = recentUrls.slice(-4);
    const allSame = last4.every((u) => u === last4[0]);
    if (allSame) {
      return (
        `STUCK ON SAME PAGE: The URL has not changed for the last 4 steps (${last4[0]}). ` +
        `Your actions are not working on this page. You MUST try a different approach:\n` +
        `1. If there is a search bar, use it to find the product.\n` +
        `2. If you need to log in, look for a Sign In link.\n` +
        `3. Navigate directly to a product or category page using action="navigate".\n` +
        `4. If none of the above apply, this vendor's site may not support ordering without an account.`
      );
    }
    return null;
  }

  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });

  try {
    await page.goto(ctx.vendorUrl, { waitUntil: "domcontentloaded", timeout: 20000 });
    await page.waitForTimeout(1500);

    for (let step = 0; step < maxSteps; step++) {
      if (pauseSignal()) {
        return { success: false, error: "Cancelled by user", log };
      }

      // Capture page state before deciding the next action
      const [screenshotBuf, interactiveElements] = await Promise.all([
        page.screenshot({ type: "jpeg", quality: 65, fullPage: false }),
        getInteractiveElements(page),
      ]);
      const screenshotB64 = screenshotBuf.toString("base64");

      // Record current URL and inject a stuck warning if the page hasn't changed
      recordUrl(page.url());
      const stuckWarning = checkUrlStuck();
      if (stuckWarning) history.push(stuckWarning);

      let agentAction: AgentAction;
      try {
        agentAction = await decideAction(client, ctx, screenshotB64, interactiveElements, history, outOfStockUrls);
      } catch (err) {
        return { success: false, error: `AI decision failed: ${String(err)}`, log };
      }

      // Agent signals it has finished — stop before final payment
      if (agentAction.action === "done") {
        const val = agentAction.value ?? "";
        // Agent couldn't find the exact product — treat as failure
        if (val.startsWith("PRODUCT_NOT_FOUND:")) {
          const missing = val.replace("PRODUCT_NOT_FOUND:", "").trim();
          const entry: ExecutionLogEntry = {
            stepIndex: step,
            action: "done",
            description: agentAction.description,
            status: "failed",
            screenshotBase64: screenshotB64,
            timestamp: new Date().toISOString(),
            error: `Product not found on ${ctx.vendorName}: ${missing}. Only exact matches are acceptable — do not substitute.`,
          };
          log.push(entry);
          onStep(entry);
          return {
            success: false,
            error: `Product not found on ${ctx.vendorName}: ${missing}`,
            log,
          };
        }

        const entry: ExecutionLogEntry = {
          stepIndex: step,
          action: "done",
          description: agentAction.description,
          status: "success",
          screenshotBase64: screenshotB64,
          timestamp: new Date().toISOString(),
        };
        log.push(entry);
        onStep(entry);
        return {
          success: true,
          confirmationNumber: val || undefined,
          log,
        };
      }

      // Emit the step as in-progress, including the current screenshot for live preview
      const runningEntry: ExecutionLogEntry = {
        stepIndex: step,
        action: agentAction.action,
        description: agentAction.description,
        status: "running",
        screenshotBase64: screenshotB64,
        timestamp: new Date().toISOString(),
      };
      onStep(runningEntry);

      try {
        await executeAction(page, agentAction);
        recordUrl(page.url());
        history.push(agentAction.description);
        consecutiveFails = 0;
        lastFailDesc = "";
        const successEntry: ExecutionLogEntry = { ...runningEntry, status: "success" };
        log.push(successEntry);
        onStep(successEntry);

        // After every action, check the page status and inject hard facts into history
        const status = await checkPageStatus(page);
        if (status.outOfStock && !status.hasAddToCart) {
          outOfStockUrls.add(status.url);

          // Early exit: if 3+ unique products are all out of stock, the item isn't
          // available from this vendor right now (or requires login to see Add to Cart)
          if (outOfStockUrls.size >= 3) {
            const hint = !ctx.credentials
              ? " Note: this vendor may require an account login to show 'Add to Cart'. Try saving credentials in the vendor settings."
              : "";
            return {
              success: false,
              error: `All available ${ctx.items.map((i) => i.name).join(", ")} products at ${ctx.vendorName} appear to be out of stock.${hint}`,
              log,
            };
          }

          const blacklisted = [...outOfStockUrls].map((u) => new URL(u).pathname).join(", ");
          history.push(
            `⚠ PAGE STATUS: This product is OUT OF STOCK — no "Add to Cart" button exists. ` +
            `Do NOT click "Notify Me". Go BACK to search results and choose a DIFFERENT product. ` +
            `Already tried (do not revisit): ${blacklisted}`,
          );
        } else if (status.hasAddToCart) {
          // Distinguish listing pages (multiple Add to Cart buttons) from product pages
          const onProductPage = /\/product[s]?\//i.test(status.url) ||
            (!status.url.includes("/search") && !status.url.includes("searchval") && status.url !== ctx.vendorUrl);
          if (onProductPage) {
            history.push(`✓ PAGE STATUS: This product has an "Add to Cart" button. Click it now.`);
          } else {
            history.push(`✓ PAGE STATUS: Search results are showing — some products have "Add to Cart" buttons visible directly on this page. Click "Add to Cart" on one of the available products right now, without navigating to its detail page.`);
          }
        }
      } catch (err) {
        const failEntry: ExecutionLogEntry = {
          ...runningEntry,
          status: "failed",
          error: String(err),
        };
        log.push(failEntry);
        onStep(failEntry);

        // Track consecutive failures on the same action to break loops
        if (agentAction.description === lastFailDesc) {
          consecutiveFails++;
        } else {
          consecutiveFails = 1;
          lastFailDesc = agentAction.description;
        }

        if (consecutiveFails >= 2) {
          history.push(
            `STUCK (${consecutiveFails} failures): "${agentAction.description}". ` +
            `You MUST switch strategy. Preferred alternatives in order:\n` +
            `1. action="navigate" using a real href from the INTERACTIVE ELEMENTS list\n` +
            `2. action="click" with only the "text" field (product name, no selector)\n` +
            `3. action="navigate" to a direct search URL on this site\n` +
            `Do NOT retry the same selector.`,
          );
        } else {
          history.push(`FAILED: ${agentAction.description} — ${String(err)}`);
        }
      }
    }

    return { success: false, error: "Reached maximum steps without completing the order", log };
  } catch (err) {
    return { success: false, error: String(err), log };
  } finally {
    await browser.close();
  }
}
