# Database

Trove uses Supabase (PostgreSQL) with Realtime enabled on key tables.

## Applying Migrations

Migrations live in `supabase/migrations/` and are numbered sequentially. Apply them in order — never edit a migration that has already been applied.

**Via Supabase CLI:**
```bash
supabase link --project-ref your-project-ref
supabase db push
```

**Via Supabase Dashboard:**
Open the SQL Editor and run each `supabase/migrations/*.sql` file in order.

## Schema Overview

### Core tables

| Table | Description |
|---|---|
| `ingredients` | Inventory items with current quantities and units |
| `products` | Clover menu items (one row per item name) |
| `recipes` | Recipe headers (reusable, linked to products via `products.recipe_id`) |
| `recipe_ingredients` | BOM lines — links a recipe to its ingredient quantities |
| `modifier_map` | Maps Clover modifiers to ingredient overrides (e.g. oat milk swap) |

### POS & orders

| Table | Description |
|---|---|
| `clover_processed_orders` | Processed Clover orders with deduction records (prevents double-counting) |
| `demand_forecasts` | Per-ingredient forecasts from the ML pipeline |

### Vendors & ordering

| Table | Description |
|---|---|
| `vendors` | Vendor directory with contact info and onboarding status |
| `vendor_products` | Products sold by each vendor with pricing |
| `purchase_orders` | Created purchase orders |
| `purchase_order_lines` | Line items for each order |
| `agent_sessions` | Browser agent checkout session records |

## Realtime

The following tables have `REPLICA IDENTITY FULL` and are subscribed to Supabase Realtime so the UI updates live without polling:

- `ingredients` (set in migration 002, renamed from `items` in 021)
- `clover_processed_orders` (set in migration 012)

If you add columns to these tables, ensure the realtime subscription is preserved.

## Data Shape Convention

Supabase columns are `snake_case`. UI domain types are `camelCase`. Every `*Row` interface in `lib/types.ts` has a `xxxRowToYyy()` mapper function. Always use these mappers at the API boundary — don't pass raw row objects into components.

## Migration Notes

- Migration 006 consolidated the original `ingredients` table into `items`.
- Migration 021 renamed `items` back to `ingredients` and introduced the normalized recipe model: `products → recipes → recipe_ingredients`.
- Multiple products can share one recipe (e.g. 12oz and 16oz variants of the same drink). `products.recipe_id` is the FK; recipes are reusable.
- Modifier-based ingredient swaps are data-driven via `modifier_map`. To add a new variant, insert a row mapping `clover_modifier → ingredient_id` with `replaces_ingredient_id` pointing at the default. Do not add code-level resolvers — `lib/deductIngredients.ts` reads `modifier_map` directly.

## Row-Level Security

The initial migration grants the `anon` role full read/write on all tables. This is intentional for a self-hosted single-tenant deployment where the application server is the only client. If you expose this database to untrusted clients, add appropriate RLS policies before deploying.
