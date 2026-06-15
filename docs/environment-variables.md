# Environment Variables

All variables go in `.env.local` (gitignored). Copy `.env.example` as a starting point.

## Supabase

| Variable | Required | Description |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Your Supabase project URL. Exposed to the browser. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon (public) key. Exposed to the browser. |
| `SUPABASE_URL` | Recommended | Same URL as above, used by server-side scripts. |
| `SUPABASE_SERVICE_ROLE_KEY` | Recommended | Service role key for server-only writes. Without this, the daily report falls back to the anon key and RLS may silently filter results. |

## Clover POS

| Variable | Required | Description |
|---|---|---|
| `CLOVER_MERCHANT_ID` | Yes | Your Clover merchant ID. |
| `CLOVER_API_TOKEN` | Yes | Clover API token with read access to orders. |

## Azure OpenAI

Required for invoice parsing and the browser order agent. If not set, those features will be unavailable.

| Variable | Required | Description |
|---|---|---|
| `AZURE_OPENAI_ENDPOINT` | For agent/invoices | Your Azure OpenAI resource endpoint. |
| `AZURE_OPENAI_KEY` | For agent/invoices | Azure OpenAI API key. |
| `AZURE_OPENAI_DEPLOYMENT` | For agent/invoices | Deployment name for text completion (e.g. `gpt-4o`). |
| `AZURE_OPENAI_VISION_DEPLOYMENT` | For invoices | Deployment name for vision/multimodal (e.g. `gpt-4o`). |

## Browser Agent

| Variable | Required | Description |
|---|---|---|
| `AGENT_CREDENTIAL_ENCRYPTION_KEY` | For browser agent | 64-character hex string (32 bytes) used for AES-256-GCM encryption of vendor credentials. Generate with `openssl rand -hex 32`. |

## Store Settings

| Variable | Default | Description |
|---|---|---|
| `STORE_DISPLAY_NAME` | `My Store` | Store name shown in the UI. |
| `STORE_SUPPORT_EMAIL` | _(empty)_ | Support contact email. |
| `STORE_PRIMARY_VENDOR_NAME` | _(empty)_ | Default vendor name used in suggested orders. |
| `STORE_TIMEZONE_OFFSET_HOURS` | `-7` | UTC offset for your store's local time (e.g. `-7` for PDT, `-5` for EST). |
| `STORE_OPERATING_HOUR_START` | `7` | Start hour (0–23) for sales charts and daily reports. |
| `STORE_OPERATING_HOUR_END` | `18` | End hour (0–24, exclusive) for sales charts and daily reports. |

## Email — SendGrid (optional)

If not set, email actions log to the console instead of sending.

| Variable | Description |
|---|---|
| `SENDGRID_API_KEY` | SendGrid API key. |
| `SENDGRID_FROM_EMAIL` | Sender email address. |
| `SENDGRID_FROM_NAME` | Sender display name. |

## SMS — Twilio (optional)

If not set, SMS actions log to the console instead of sending.

| Variable | Description |
|---|---|
| `TWILIO_ACCOUNT_SID` | Twilio account SID. |
| `TWILIO_AUTH_TOKEN` | Twilio auth token. |
| `TWILIO_PHONE_NUMBER` | Twilio phone number to send from. |
