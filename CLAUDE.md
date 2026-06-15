# Trove

Inventory management for cafés. Next.js 16 (App Router) + React 19 + TypeScript + Supabase + Tailwind v4. Optional Python ML pipeline for demand forecasting.

## Commands

```bash
npm run dev          # Next dev server on :3000
npm run build        # production build (also typechecks)
npm run start        # serve built app
npm run lint         # eslint flat config
npm run test         # vitest run (one-shot)
npm run test:watch   # vitest watch

# Single test file
npx vitest run lib/__tests__/deductIngredients.test.ts

# Standalone browser-agent smoke test (Stagehand)
npx tsx --env-file=.env.local scripts/test-agent.ts

# Python ML pipeline (uses .env.local for SUPABASE_*)
pip install -r requirements.txt
python scripts/train_forecast.py
```

There is no Storybook, no e2e suite, and no CI. `npm run test` only covers `lib/`.

## Architecture

```
app/                      Next.js App Router pages + API routes
  page.tsx                redirects → /daily-report
  layout.tsx              fonts (Instrument Sans) + AppShell
  daily-report/           landing page — sales + ingredient burn-down
  restock/                "Suggested Restock" workflow
  ordering/               purchase orders (CreateOrderModal multi-step)
  network-intelligence/   vendor directory + onboarding
  inventory/, harucake-inventory/
  api/<resource>/route.ts server-only handlers (Clover, agent, invoices, …)

components/               feature-grouped React (inventory, ordering,
                          network-intelligence, restock, invoice, layout, ui)
                          ui/ holds primitives (Button, Modal, TabBar, …)

lib/                      framework-agnostic logic + service clients
  types.ts                domain types + row→domain mappers (snake_case ↔ camelCase)
  supabase.ts             browser client (anon key)
  clover.ts               Clover REST client (read-only)
  deductIngredients.ts    POS sale → product → recipe → ingredient deduction
                          (uses modifier_map for Whole/Oat/Almond milk swap)
  vendorPortal.ts         vendor + restock projections + rounding
  browserAgent.ts         Stagehand-driven vendor checkout
  agentCredentials.ts     AES-256-GCM vendor login encryption
  sendgrid.ts, twilio.ts  outreach (silent console fallback if unset)
  __tests__/              vitest specs (node env)

supabase/migrations/      numbered SQL — apply in order, never edit a shipped one

scripts/                  fetch_trends.py · train_forecast.py · test-agent.ts
```

Data shape rule: Supabase columns are `snake_case`, UI types are `camelCase`. Every `*Row` interface in `lib/types.ts` has a sibling `xxxRowToYyy()` mapper — use them at the API boundary, never sprinkle `row.product_name` through components.

## Tech specifics

- **Path alias**: `@/*` → repo root (configured in `tsconfig.json` and `vitest.config.ts`).
- **TypeScript**: strict. Prefer narrow types and explicit row mappers over `as any`. Use `unknown` + a type guard if the shape really is dynamic (see `sanitizeInvoiceItems` in `app/api/daily-report/route.ts`).
- **Tailwind v4**: CSS-first. Tokens live in `app/globals.css` under `@theme inline` (`off-white`, `off-black`, `green`, `tan`, `gray-tan`, `dark-green`, `yellow-tan`, `blue`, plus `*-25` / `*-75` alphas). Use these utility classes (`bg-off-white`, `text-gray-tan`, `bg-yellow-tan/60`) — do not introduce new hex values inline.
- **Server-only deps**: `pdf2json`, `playwright`, `@playwright/browser-chromium`, `@browserbasehq/stagehand` are listed in `next.config.ts#serverExternalPackages`. Anything that imports them must run in an API route or script, never a `"use client"` file.
- **Realtime**: `ingredients` (renamed from `items` in migration 021) and `clover_processed_orders` have `REPLICA IDENTITY FULL` and are added to `supabase_realtime` (migrations 002, 012, 013, 021). Components subscribe via `lib/inventoryEvents.ts` or direct Supabase channels — preserve this when adding columns.
- **Time zone**: store is hard-coded PDT (UTC-7) via `STORE_UTC_OFFSET_HOURS = -7` in `app/api/daily-report/route.ts`. Use `storeLocalDateStr` / `storeDayRange` helpers, don't reach for `new Date().toLocaleDateString()`.

## Environment variables

| Var | Used by |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser + server Supabase clients |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | server-only writes (daily-report fallback, scripts) |
| `CLOVER_MERCHANT_ID`, `CLOVER_API_TOKEN` | `lib/clover.ts` |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_KEY`, `AZURE_OPENAI_DEPLOYMENT`, `AZURE_OPENAI_VISION_DEPLOYMENT` | invoice parsing + browser-agent planning |
| `AGENT_CREDENTIAL_ENCRYPTION_KEY` | **64-char hex (32 bytes)**; required for vendor logins |
| `SENDGRID_API_KEY`, `SENDGRID_FROM_EMAIL`, `SENDGRID_FROM_NAME` | optional — falls back to console.log |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` | optional — falls back to console.log |

Local file is `.env.local` (matches the Python loader and the smoke test). `.env*` is gitignored — do not commit it.

## Database / migrations

Migrations are numbered (`001_…` through `021_…`) and applied in order. Notes that bite:

- Migration 006 consolidated the original `ingredients` into `items`. Migration **021** then renamed `items` back to `ingredients` and introduced a normalized recipe model: `products` (one row per Clover line-item name) → `recipes` (header) → `recipe_ingredients` (BOM lines, FK to `ingredients.id`).
- Many products can share one recipe (e.g. 12oz / 16oz / iced variants of the same drink) — `products.recipe_id` is the FK; recipes are reusable.
- Modifier-based ingredient swaps (Whole → Oat / Almond Milk, etc.) are data-driven via the `modifier_map` table. To add a new variant: insert a row mapping `clover_modifier` → `ingredient_id`, with `replaces_ingredient_id` pointing at the recipe-line default it should override. Do **not** add code-level resolvers; `lib/deductIngredients.ts` reads `modifier_map` directly.
- `clover_processed_orders.deducted` and `.line_items` are JSON arrays the daily-report aggregates read directly — keep that shape stable when changing the deduction pipeline.
- New schema changes: add a new numbered migration, do not edit a shipped one.

## Conventions

- Components are PascalCase files, grouped by feature. The `components/ui/` folder holds the primitive design system — extend it before reaching for headless-UI deps.
- Client components must declare `"use client"` at the top (see `AppShell.tsx`).
- API routes export named handlers (`GET`, `POST`, …) and add `export const dynamic = "force-dynamic"` when they read request data.
- Service wrappers in `lib/` (`sendEmail`, `sendSMS`) are designed to be safe to call without env config — they log and return rather than throw. Preserve this so PR reviewers can run the app without secrets.
- Tests use vitest in node env with hand-rolled Supabase mocks (`createMockSupabase` in `lib/__tests__/deductIngredients.test.ts`). Mirror that pattern instead of pulling in heavier mocking libs.
- Do not rename Supabase columns or domain types without updating both the `*Row` interface and its mapper in `lib/types.ts`.

## Gotchas

- The default branch is currently `harucake`, not `main`.
- `*.pdf` and `*.md.claude/` are gitignored — useful when dropping invoice samples, watch out if you actually need to commit one.
- Clover treats `state = "locked"` as paid. `fetchRecentOrders` filters to `locked | paid`; do not loosen this without re-checking duplicates.
- Clover sends one `lineItem` element per unit, so `quantity` is often missing — code defaults to `1` (`deductIngredients.ts:114`). When summing, always do `lineItem.quantity ?? 1`.
- `next.config.ts#serverExternalPackages` is the only thing keeping playwright + pdf2json out of the client bundle. If you add another native/heavy server dep, add it there.
- `@browserbasehq/stagehand` is set to `env: "LOCAL"` in `lib/browserAgent.ts:34` — it launches a real Chromium, not Browserbase cloud, despite the script's mention of a live-view URL.
- `app/api/daily-report/route.ts` falls back to the anon key if `SUPABASE_SERVICE_ROLE_KEY` is missing. RLS will then silently shrink results; set the service-role key for accurate reports.
