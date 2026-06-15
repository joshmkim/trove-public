# Trove

Inventory management and restocking platform for cafés. Connects to Clover POS to track ingredient usage in real time, forecasts demand with ML, automates vendor purchase orders, and parses invoices automatically.

![Dashboard](public/branding/trove-logo.svg)

## Features

- **Daily Report** — revenue, gross profit, units sold, hourly sales chart, and ingredient burn-down per day
- **Inventory Tracking** — real-time ingredient deduction from POS sales via recipe → ingredient mapping; invoice upload and parsing to update stock
- **Suggested Restock** — ML-driven purchase order recommendations based on demand forecasts and current stock levels
- **Vendor Management** — vendor directory, product pricing history, price delta alerts
- **Purchase Orders** — multi-step order creation with browser agent that can automate checkout on vendor websites
- **Demand Forecasting** — XGBoost + Prophet models trained on Clover order history and Google Trends data

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, TypeScript |
| Styling | Tailwind CSS v4 |
| Database | Supabase (PostgreSQL + Realtime) |
| POS | Clover REST API |
| ML | Python — XGBoost, Prophet, scikit-learn |
| Automation | Playwright + Stagehand + Azure OpenAI |
| Email / SMS | SendGrid, Twilio (optional) |
| Testing | Vitest |

## Getting Started

### Prerequisites

- Node.js 20+
- A [Supabase](https://supabase.com) project
- A [Clover](https://www.clover.com/developers) merchant account and API token
- (Optional) Azure OpenAI for invoice parsing and the browser order agent
- (Optional) Python 3.11+ for the ML forecasting pipeline

### 1. Clone and install

```bash
git clone https://github.com/your-org/trove.git
cd trove
npm install
```

### 2. Configure environment variables

```bash
cp .env.example .env.local
```

Fill in the values — see [docs/environment-variables.md](docs/environment-variables.md) for a full reference.

### 3. Apply database migrations

In your Supabase project, run the migrations in `supabase/migrations/` in order (001 → latest). You can do this via the Supabase dashboard SQL editor or the Supabase CLI:

```bash
supabase db push
```

See [docs/database.md](docs/database.md) for schema details.

### 4. Run the dev server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

### 5. (Optional) Run the ML pipeline

```bash
pip install -r requirements.txt
python scripts/train_forecast.py
```

This trains demand forecast models from your Clover order history and upserts results to Supabase.

## Project Structure

```
app/                  Next.js App Router pages + API routes
  page.tsx            Home dashboard (restock + daily report)
  daily-report/       Standalone daily report view
  restock/            Suggested restock workflow
  ordering/           Purchase orders + browser agent checkout
  vendors/            Vendor directory + onboarding
  inventory/          Inventory management + invoice upload
  api/                28 server-side route handlers

components/           Feature-grouped React components
lib/                  Business logic + service clients
scripts/              ML training + ops scripts (Python + Node)
supabase/migrations/  Numbered SQL migrations
```

## Available Scripts

```bash
npm run dev          # Next.js dev server on :3000
npm run build        # Production build + type check
npm run start        # Serve production build
npm run lint         # ESLint
npm run test         # Vitest (one-shot)
npm run test:watch   # Vitest watch mode

python scripts/train_forecast.py   # Train demand forecast models
npx tsx --env-file=.env.local scripts/test-agent.ts  # Browser agent smoke test
```

## Documentation

- [Architecture](docs/architecture.md) — system design, data flow, key modules
- [Database](docs/database.md) — schema overview and migration notes
- [Environment Variables](docs/environment-variables.md) — full env var reference

## License

MIT
