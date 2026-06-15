# Architecture

## Overview

Trove is a full-stack Next.js application backed by Supabase. The core loop is:

1. **Clover POS** pushes sales to Supabase via a sync endpoint
2. Each sale is matched against `products → recipes → recipe_ingredients` to deduct ingredient stock
3. The **daily report** aggregates sales and ingredient burn-down for the day
4. **Demand forecasts** (trained offline via Python) drive suggested restock quantities
5. **Purchase orders** are created in-app; the **browser agent** can automate checkout on vendor websites

```
┌─────────────┐     sync      ┌──────────────────┐     realtime     ┌─────────────┐
│  Clover POS │ ────────────► │    Supabase DB    │ ───────────────► │  Browser UI │
└─────────────┘               │                  │                  └─────────────┘
                               │  ingredients     │
┌─────────────┐   deduction   │  products        │
│  API Routes │ ◄──────────── │  recipes         │
│  (Next.js)  │               │  recipe_ingreds  │
└─────────────┘               │  clover_orders   │
       │                      │  demand_forecasts│
       │ invoice parse         │  vendors         │
       ▼                      │  agent_sessions  │
┌─────────────┐               └──────────────────┘
│  Azure      │
│  OpenAI     │                ┌──────────────────┐
└─────────────┘                │  Python ML       │
                               │  train_forecast  │
┌─────────────┐                │  XGBoost/Prophet │
│  Browser    │                └──────────────────┘
│  Agent      │
│  Playwright │
└─────────────┘
```

## Directory Structure

```
app/
  page.tsx                  Home dashboard — restock preview + daily report
  layout.tsx                Root layout, fonts, AppShell wrapper
  daily-report/             Standalone daily report view
  restock/                  Suggested restock workflow
  ordering/                 Purchase orders + browser agent
  vendors/                  Vendor directory + onboarding
  inventory/                Inventory management + invoice upload
  api/
    daily-report/           Aggregated sales + ingredient burn-down
    clover/                 POS sync, backfill, verify
    ordering/               Suggested orders, order creation
    forecast/               Train, seed, list demand forecasts
    inventory/              Items, summary, invoice application
    agent/                  Browser agent plan/execute/status
    store/                  Store settings
    vendors/                Vendor credentials (AES-256-GCM encrypted)
    parse-invoice/          PDF/image invoice parsing via Azure OpenAI

components/
  inventory/   ordering/   vendors/   restock/
  invoice/     reports/    layout/    ui/

lib/
  types.ts                  Domain types + snake_case ↔ camelCase mappers
  supabase.ts               Browser Supabase client (anon key)
  supabaseServer.ts         Server Supabase client (service role)
  clover.ts                 Clover REST client (read-only)
  deductIngredients.ts      POS sale → recipe → ingredient deduction
  vendorPortal.ts           Vendor projections + rounding
  browserAgent.ts           Stagehand-driven vendor checkout automation
  agentCredentials.ts       AES-256-GCM vendor login encryption
  storeConfig.ts            Store settings from environment variables
  sendgrid.ts               Email (silent console fallback if unconfigured)
  twilio.ts                 SMS (silent console fallback if unconfigured)
  __tests__/                Vitest unit tests

scripts/
  train_forecast.py         Trains XGBoost/Prophet models from Clover history
  fetch_trends.py           Pulls Google Trends data into Supabase
  test-agent.ts             Browser agent smoke test

supabase/migrations/        Numbered SQL migrations (apply in order)
```

## Key Data Flow: Sale → Ingredient Deduction

1. `GET /api/clover/sync` fetches recent Clover orders
2. Each order's line items are matched to `products` by name
3. `lib/deductIngredients.ts` resolves `product → recipe → recipe_ingredients`
4. Modifier overrides (e.g. oat milk swap) are resolved via the `modifier_map` table
5. Deducted quantities are written back to `ingredients.quantity`
6. `clover_processed_orders` records the deduction so it isn't applied twice

## Key Data Flow: Invoice → Inventory

1. User uploads a PDF or image invoice via the inventory page
2. `POST /api/parse-invoice` sends it to Azure OpenAI vision
3. Parsed line items are returned to the UI for user confirmation
4. `POST /api/inventory/apply-invoice` updates `ingredients.quantity` and logs the invoice

## Realtime

`ingredients` and `clover_processed_orders` have `REPLICA IDENTITY FULL` and are subscribed to Supabase Realtime. UI components receive live updates via `lib/inventoryEvents.ts` without polling.

## Browser Agent

The browser agent (`lib/browserAgent.ts`) uses [Stagehand](https://github.com/browserbase/stagehand) with a local Playwright Chromium instance (not Browserbase cloud) to automate vendor website checkout. Vendor credentials are stored AES-256-GCM encrypted in Supabase via `lib/agentCredentials.ts`.

## ML Pipeline

`scripts/train_forecast.py` loads Clover order history and Google Trends signals from Supabase, trains per-ingredient XGBoost and Prophet models, and upserts forecasts to `demand_forecasts`. The `/api/forecast/train` route triggers this pipeline on-demand.

## Conventions

- **Types**: Supabase rows are `snake_case`; UI types are `camelCase`. Every `*Row` interface in `lib/types.ts` has a `xxxRowToYyy()` mapper — use it at the API boundary.
- **Server deps**: `pdf2json`, `playwright`, `@playwright/browser-chromium`, `@browserbasehq/stagehand` are in `next.config.ts#serverExternalPackages` — never import them in `"use client"` files.
- **Tailwind tokens**: Design tokens live in `app/globals.css` under `@theme inline`. Use the token utilities (`bg-off-white`, `text-gray-tan`) — don't introduce raw hex values.
- **Time zone**: Use `storeLocalDateStr` / `storeDayRange` helpers from `lib/storeTime.ts`. Don't use `new Date().toLocaleDateString()` directly.
