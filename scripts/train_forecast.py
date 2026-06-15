#!/usr/bin/env python3
"""
train_forecast.py
─────────────────
ML pipeline: load Clover POS sales from Supabase → feature engineering →
XGBoost global model → time-based train/test evaluation → print accuracy metrics.

No CSV inputs. Reads sales / products / recipes / ingredients from Supabase
and upserts the resulting per-ingredient forecast into `demand_forecasts`.

Usage:
    python scripts/train_forecast.py

Requirements:
    pip install supabase pandas numpy xgboost scikit-learn python-dotenv
"""

import math
import os
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np
import pandas as pd
import xgboost as xgb
from dotenv import load_dotenv
from supabase import create_client

try:
    import logging as _prophet_log
    # Suppress before import so cmdstanpy doesn't emit during module load.
    _prophet_log.getLogger("prophet").setLevel(_prophet_log.WARNING)
    _cmdstanpy_log = _prophet_log.getLogger("cmdstanpy")
    _cmdstanpy_log.setLevel(_prophet_log.WARNING)
    _cmdstanpy_log.propagate = False
    from prophet import Prophet
    # Re-apply after import; cmdstanpy can add handlers during load.
    _cmdstanpy_log.setLevel(_prophet_log.WARNING)
    for _h in _cmdstanpy_log.handlers:
        _h.setLevel(_prophet_log.WARNING)
    PROPHET_AVAILABLE = True
except ImportError:
    PROPHET_AVAILABLE = False

# ── Config ────────────────────────────────────────────────────────────────────
FORECAST_HORIZON = 7
TEST_DAYS = 7               # hold-out window per evaluation window
ROLLING_WINDOWS = 4         # number of TEST_DAYS windows to average accuracy over
STORE_UTC_OFFSET_HOURS = -7  # PDT (UTC-7)
RECENCY_DECAY  = 0.05       # exponential decay rate for sample weights (per day)
TOP_N_PROPHET  = 5          # number of top products to model with Prophet

# ── Load env ──────────────────────────────────────────────────────────────────
ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env.local")
load_dotenv(ROOT / ".env")

SUPABASE_URL = os.environ.get("NEXT_PUBLIC_SUPABASE_URL")
SUPABASE_KEY = (
    os.environ.get("SUPABASE_SERVICE_ROLE_KEY")
    or os.environ.get("NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY")
    or os.environ.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
)
if not SUPABASE_URL or not SUPABASE_KEY:
    sys.exit(
        "ERROR: NEXT_PUBLIC_SUPABASE_URL and a Supabase key "
        "(SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY, "
        "or NEXT_PUBLIC_SUPABASE_ANON_KEY) must be set in .env or .env.local"
    )

supabase = create_client(SUPABASE_URL, SUPABASE_KEY)


# ── Helpers ───────────────────────────────────────────────────────────────────
def fetch_all(table: str, select: str = "*") -> list[dict]:
    """Page through a Supabase table (1 000 rows per request)."""
    rows, offset = [], 0
    while True:
        resp = (
            supabase.table(table)
            .select(select)
            .range(offset, offset + 999)
            .execute()
        )
        batch = resp.data or []
        rows.extend(batch)
        if len(batch) < 1000:
            break
        offset += 1000
    return rows


def coerce_string(series: pd.Series) -> pd.Series:
    return series.astype(str).str.strip().replace({"": None, "nan": None, "None": None})


def safe_float(val, default: float = 0.0) -> float:
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return default


# ─────────────────────────────────────────────────────────────────────────────
# Step A — Load sales from clover_processed_orders
# ─────────────────────────────────────────────────────────────────────────────
print("Loading sales from Supabase: clover_processed_orders …", flush=True)

raw_orders = fetch_all("clover_processed_orders", "order_created_at,line_items")
if not raw_orders:
    sys.exit(
        "ERROR: clover_processed_orders is empty.\n"
        "Run POST /api/clover/backfill to load historical order data first."
    )

# Milk modifier → canonical ingredient name.
# Clover sends "Oatmilk" as one word; keep both spellings for safety.
_MILK_MOD_MAP = {
    "oatmilk":     "Oat Milk",
    "oat milk":    "Oat Milk",
    "almond milk": "Almond Milk",
    "whole milk":  "Whole Milk",
}
_MILK_DEFAULT          = "Whole Milk"
MILK_RECIPE_INGREDIENT = "Whole Milk"  # how milk appears in recipe_ingredients

# Tracks per-product milk-type counts to derive historical proportions.
_milk_counts: dict[str, dict[str, int]] = {}

sales_rows = []
for order in raw_orders:
    ts = order.get("order_created_at")
    line_items = order.get("line_items") or []
    if not ts or not line_items:
        continue
    # Convert UTC → store-local date (PDT = UTC-7)
    utc_dt = pd.to_datetime(ts, utc=True)
    local_date = (utc_dt + pd.Timedelta(hours=STORE_UTC_OFFSET_HOURS)).date()
    for item in line_items:
        name = (item.get("name") or "").strip()
        if not name:
            continue
        sales_rows.append({
            "transaction_date": local_date,
            "product_type": name,
            "transaction_qty": item.get("quantity") or 1,
        })
        # Track which milk type was chosen for this line item.
        mods = [
            (m.get("name") or "").lower().strip()
            for m in ((item.get("modifications") or {}).get("elements") or [])
        ]
        milk_type = _MILK_DEFAULT
        for _m in mods:
            if _m in _MILK_MOD_MAP:
                milk_type = _MILK_MOD_MAP[_m]
                break
        if name not in _milk_counts:
            _milk_counts[name] = {}
        _milk_counts[name][milk_type] = _milk_counts[name].get(milk_type, 0) + 1

# Per-product proportions from stored modifier data (only present for orders
# synced after expand=lineItems.modifications was added; sparse for older data).
_milk_props_raw: dict[str, dict[str, float]] = {
    p: {k: v / sum(counts.values()) for k, v in counts.items()}
    for p, counts in _milk_counts.items()
}

# Global fallback: derive proportions from actual inventory deductions (qty_out).
# These came from the milk backfill which read directly from Clover API with
# full modifier data — far more reliable than stored line_item modifications.
_milk_inv = (
    supabase.table("ingredients")
    .select("product_name,qty_out")
    .in_("product_name", ["Whole Milk", "Oat Milk", "Almond Milk"])
    .execute()
    .data
) or []
_total_out = sum(float(r.get("qty_out") or 0) for r in _milk_inv)
_GLOBAL_MILK_PROPS: dict[str, float] = (
    {r["product_name"]: float(r.get("qty_out") or 0) / _total_out for r in _milk_inv}
    if _total_out > 0
    else {_MILK_DEFAULT: 1.0}
)
print(
    f"  Milk proportions from inventory deductions: "
    f"{ {k: round(v, 3) for k, v in _GLOBAL_MILK_PROPS.items()} }",
    flush=True,
)

def MILK_PROPS(product_name: str) -> dict[str, float]:
    """Always use global deduction-based proportions.
    Per-product stored modifier data is unreliable because most historical orders
    were synced before modifier expansion was enabled, skewing everything to Whole Milk.
    """
    return _GLOBAL_MILK_PROPS

if not sales_rows:
    sys.exit("ERROR: no usable line items found in clover_processed_orders.")

sales = pd.DataFrame(sales_rows)
sales["transaction_date"] = pd.to_datetime(sales["transaction_date"])
sales["transaction_qty"] = pd.to_numeric(sales["transaction_qty"], errors="coerce").fillna(1)
sales["product_type"] = coerce_string(sales["product_type"])
sales = sales.dropna(subset=["transaction_date", "product_type"]).reset_index(drop=True)

# ── Filter to only products that have a recipe ────────────────────────────────
# Training on gift cards, merchandise, candles etc. adds noise to a global model
# and degrades accuracy for the products that actually affect ingredient inventory.
_tracked_resp = (
    supabase.table("products")
    .select("name")
    .not_.is_("recipe_id", "null")
    .execute()
)
TRACKED_PRODUCTS = {r["name"] for r in (_tracked_resp.data or [])}

if not TRACKED_PRODUCTS:
    sys.exit(
        "ERROR: no products with recipes found. "
        "Run the recipe sync or migration 022 first."
    )

sales_all = sales.copy()  # keep full history for milk proportion computation above
sales = sales[sales["product_type"].isin(TRACKED_PRODUCTS)].reset_index(drop=True)

print(
    f"  {len(sales_all):,} total line-item rows → "
    f"filtered to {len(sales):,} rows for {sales['product_type'].nunique()} "
    f"tracked products (those with recipes)  |  "
    f"{sales['transaction_date'].nunique()} days "
    f"({sales['transaction_date'].min().date()} → {sales['transaction_date'].max().date()})",
    flush=True,
)


# ─────────────────────────────────────────────────────────────────────────────
# Step B — Aggregate to daily sales per product
# ─────────────────────────────────────────────────────────────────────────────
print("Aggregating to daily product sales …", flush=True)

daily = (
    sales.groupby(["product_type", "transaction_date"])["transaction_qty"]
    .sum()
    .reset_index()
    .rename(columns={"transaction_date": "date", "transaction_qty": "qty"})
)

all_dates = pd.date_range(daily["date"].min(), daily["date"].max(), freq="D")
products = daily["product_type"].unique()
idx = pd.MultiIndex.from_product([products, all_dates], names=["product_type", "date"])

daily = (
    daily.set_index(["product_type", "date"])
    .reindex(idx, fill_value=0)
    .reset_index()
    .sort_values(["product_type", "date"])
    .reset_index(drop=True)
)

print(
    f"  {len(daily):,} product-day rows after zero-filling gaps.",
    flush=True,
)


# ─────────────────────────────────────────────────────────────────────────────
# Step C — Feature engineering
# ─────────────────────────────────────────────────────────────────────────────
print("Engineering features …", flush=True)

daily["day_of_week"] = daily["date"].dt.dayofweek
daily["month"] = daily["date"].dt.month
daily["days_since_start"] = (daily["date"] - daily["date"].min()).dt.days

g = daily.groupby("product_type")["qty"]
daily["sales_yesterday"] = g.shift(1)
daily["sales_same_day_last_week"] = g.shift(7)
daily["avg_last_7_days"] = g.transform(
    lambda s: s.shift(1).rolling(7, min_periods=1).mean()
)
daily["avg_last_14_days"] = g.transform(
    lambda s: s.shift(1).rolling(14, min_periods=1).mean()
)

# ── New features ──────────────────────────────────────────────────────────────

# 3-day average: captures short-term spikes faster than 7-day
daily["avg_last_3_days"] = g.transform(
    lambda s: s.shift(1).rolling(3, min_periods=1).mean()
)

# Weekend flag: cafés have strong weekday/weekend traffic differences
daily["is_weekend"] = (daily["date"].dt.dayofweek >= 5).astype(int)

# Trend ratio: > 1 = accelerating, < 1 = decelerating
# Clipped to [0.1, 10] to avoid division-by-zero noise on zero-sale days
daily["trend_ratio"] = (
    daily["avg_last_7_days"] / daily["avg_last_14_days"].clip(lower=0.1)
).clip(upper=10)

daily = daily.dropna(subset=["sales_yesterday"]).reset_index(drop=True)
if daily.empty:
    sys.exit("ERROR: not enough historical data to build lag features.")

product_codes = {p: i for i, p in enumerate(sorted(daily["product_type"].unique()))}
daily["product_code"] = daily["product_type"].map(product_codes)

FEATURES = [
    "product_code",
    "day_of_week",
    "is_weekend",
    "month",
    # "days_since_start" removed: caused the model to extrapolate the café's
    # growth trend into the future, producing unrealistic forward forecasts.
    "sales_yesterday",
    "sales_same_day_last_week",
    "avg_last_3_days",
    "avg_last_7_days",
    "avg_last_14_days",
    "trend_ratio",
]


# ─────────────────────────────────────────────────────────────────────────────
# Step D — Rolling window evaluation
# ─────────────────────────────────────────────────────────────────────────────
unique_dates = sorted(daily["date"].drop_duplicates().tolist())
if len(unique_dates) < TEST_DAYS + 2:
    sys.exit(
        f"ERROR: need at least {TEST_DAYS + 2} distinct days of data to train and evaluate; "
        f"only {len(unique_dates)} available. Run the backfill first."
    )

actual_windows = min(
    ROLLING_WINDOWS,
    max(1, (len(unique_dates) - 2) // TEST_DAYS),
)

print(
    f"Rolling {actual_windows}-window evaluation ({TEST_DAYS} days each) …",
    flush=True,
)
if actual_windows < ROLLING_WINDOWS:
    print(
        f"  Only {len(unique_dates)} days of data — using {actual_windows} window(s) "
        f"instead of {ROLLING_WINDOWS}.",
        flush=True,
    )


def compute_metrics(df: pd.DataFrame) -> dict:
    """Aggregate accuracy over all products in df (df must contain product_type column)."""
    agg = df.groupby("product_type").agg(
        total_actual=("qty", "sum"),
        total_pred=("predicted", "sum"),
    )
    agg["daily_error"]       = (agg["total_pred"] - agg["total_actual"]).abs() / TEST_DAYS
    agg["mean_daily_actual"] = agg["total_actual"] / TEST_DAYS
    mask = agg["mean_daily_actual"] > 0
    agg["acc"] = 0.0
    agg.loc[mask, "acc"] = (
        1 - agg.loc[mask, "daily_error"] / agg.loc[mask, "mean_daily_actual"]
    ).clip(lower=0)
    return dict(
        mae=float(agg["daily_error"].mean()),
        rmse=float("nan"),
        accuracy_pct=round(float(agg.loc[mask, "acc"].mean()) * 100, 1),
        total_actual=float(df["qty"].sum()),
        total_pred=float(df["predicted"].sum()),
    )


def _fit_model(train_df: pd.DataFrame) -> xgb.XGBRegressor:
    m = xgb.XGBRegressor(
        n_estimators=400, learning_rate=0.05, max_depth=6,
        subsample=0.8, colsample_bytree=0.8, random_state=42, n_jobs=-1, verbosity=0,
    )
    w = np.exp(-RECENCY_DECAY * (train_df["date"].max() - train_df["date"]).dt.days.values)
    m.fit(train_df[FEATURES], train_df["qty"], sample_weight=w)
    return m


rolling_accs: list[float] = []
test = None   # most-recent window — used for per-product table below
train = None  # most-recent window's training set

for i in range(actual_windows):
    test_end_idx   = -i * TEST_DAYS if i > 0 else None
    test_start_idx = -(i + 1) * TEST_DAYS
    test_dates_i   = unique_dates[test_start_idx:test_end_idx]
    cutoff_i       = pd.Timestamp(test_dates_i[0])

    train_i = daily[daily["date"] < cutoff_i].copy()
    test_i  = daily[daily["date"].isin(set(test_dates_i))].copy()
    if train_i.empty or test_i.empty:
        continue

    test_i = test_i.copy()
    test_i["predicted"] = np.clip(_fit_model(train_i).predict(test_i[FEATURES]), 0, None)

    active_i = (
        test_i.groupby("product_type")["qty"].sum()
        .loc[lambda s: s >= 1].index.tolist()
    )
    m_i = compute_metrics(test_i[test_i["product_type"].isin(active_i)])
    rolling_accs.append(m_i["accuracy_pct"])

    print(
        f"  Window {i + 1}  {test_dates_i[0].date()} → {test_dates_i[-1].date()}"
        f"  acc={m_i['accuracy_pct']:.1f}%  mae={m_i['mae']:.2f}",
        flush=True,
    )

    if i == 0:
        train, test = train_i, test_i

rolling_avg_acc = round(float(np.mean(rolling_accs)), 1) if rolling_accs else 0.0


# ── Per-product table (most recent window) ────────────────────────────────────
per_product = test.groupby("product_type").agg(
    total_actual=("qty", "sum"),
    total_pred=("predicted", "sum"),
).reset_index()
per_product["mae"] = (
    (per_product["total_pred"] - per_product["total_actual"]).abs() / TEST_DAYS
)
per_product["mean_daily_actual"] = per_product["total_actual"] / TEST_DAYS
_mask = per_product["mean_daily_actual"] > 0
per_product["accuracy_pct"] = 0.0
per_product.loc[_mask, "accuracy_pct"] = (
    1 - per_product.loc[_mask, "mae"] / per_product.loc[_mask, "mean_daily_actual"]
).clip(lower=0) * 100
per_product = per_product.sort_values("total_actual", ascending=False).reset_index(drop=True)

active_products = per_product[per_product["total_actual"] >= 1]["product_type"].tolist()
overall = compute_metrics(test)
overall_active = compute_metrics(test[test["product_type"].isin(active_products)])

COL = 32
print(flush=True)
print("=" * 80, flush=True)
print(
    f"  ACCURACY REPORT — most recent window  "
    f"({test['date'].min().date()} → {test['date'].max().date()})",
    flush=True,
)
print("=" * 80, flush=True)
print(
    f"  {'Product':<{COL}} {'Actual':>8} {'Pred':>8} {'MAE':>7} {'Acc%':>7}",
    flush=True,
)
print("-" * 80, flush=True)

for _, row in per_product.iterrows():
    print(
        f"  {str(row['product_type']):<{COL}} "
        f"{row['total_actual']:>8.0f} "
        f"{row['total_pred']:>8.1f} "
        f"{row['mae']:>7.2f} "
        f"{row['accuracy_pct']:>6.1f}%",
        flush=True,
    )

print("-" * 80, flush=True)
print(
    f"  {'OVERALL (all products)':<{COL}} "
    f"{overall['total_actual']:>8.0f} "
    f"{overall['total_pred']:>8.1f} "
    f"{overall['mae']:>7.2f} "
    f"{overall['accuracy_pct']:>6.1f}%",
    flush=True,
)
print(
    f"  {'OVERALL (sold ≥1 in test)':<{COL}} "
    f"{overall_active['total_actual']:>8.0f} "
    f"{overall_active['total_pred']:>8.1f} "
    f"{overall_active['mae']:>7.2f} "
    f"{overall_active['accuracy_pct']:>6.1f}%",
    flush=True,
)
print("=" * 80, flush=True)
print(flush=True)
print(
    f"  Rolling avg accuracy ({actual_windows} × {TEST_DAYS}-day windows): "
    f"{rolling_avg_acc:.1f}%",
    flush=True,
)
print(
    "  Acc% = max(0, 1 - |total_pred - total_actual| / total_actual) × 100  "
    "(per product, then averaged)",
    flush=True,
)
print(flush=True)


# ─────────────────────────────────────────────────────────────────────────────
# Step E — Re-train on full dataset, generate 7-day forward forecast
# ─────────────────────────────────────────────────────────────────────────────
print("Re-training on full dataset for forward forecast …", flush=True)

model_final = xgb.XGBRegressor(
    n_estimators=400,
    learning_rate=0.05,
    max_depth=6,
    subsample=0.8,
    colsample_bytree=0.8,
    random_state=42,
    n_jobs=-1,
    verbosity=0,
)
_full_weights = np.exp(
    -RECENCY_DECAY * (daily["date"].max() - daily["date"]).dt.days.values
)
model_final.fit(daily[FEATURES], daily["qty"], sample_weight=_full_weights)

last_date = daily["date"].max()
future_dates = [last_date + timedelta(days=d) for d in range(1, FORECAST_HORIZON + 1)]
history = daily.copy()
forecast_rows = []

for fdate in future_dates:
    rows = []
    for product, code in product_codes.items():
        prod_hist = history[history["product_type"] == product].sort_values("date")
        last7  = prod_hist["qty"].iloc[-7:].values  if len(prod_hist) >= 1 else np.array([0.0])
        last14 = prod_hist["qty"].iloc[-14:].values if len(prod_hist) >= 1 else np.array([0.0])
        yesterday = float(prod_hist["qty"].iloc[-1]) if len(prod_hist) >= 1 else 0.0
        sdlw_rows = prod_hist[prod_hist["date"] == fdate - timedelta(days=7)]
        sdlw = float(sdlw_rows["qty"].iloc[0]) if len(sdlw_rows) else float(np.mean(last7))
        last3       = prod_hist["qty"].iloc[-3:].values if len(prod_hist) >= 1 else np.array([0.0])
        avg7        = float(np.mean(last7))
        avg14       = float(np.mean(last14))
        trend_ratio = min(10.0, avg7 / max(0.1, avg14))
        rows.append({
            "product_type":             product,
            "date":                     fdate,
            "product_code":             code,
            "day_of_week":              fdate.dayofweek,
            "is_weekend":               int(fdate.dayofweek >= 5),
            "month":                    fdate.month,
            "sales_yesterday":          yesterday,
            "sales_same_day_last_week": sdlw,
            "avg_last_3_days":          float(np.mean(last3)),
            "avg_last_7_days":          avg7,
            "avg_last_14_days":         avg14,
            "trend_ratio":              trend_ratio,
        })
    fdf = pd.DataFrame(rows)
    fdf["qty"] = np.clip(model_final.predict(fdf[FEATURES]), 0, None)
    forecast_rows.append(fdf)
    history = pd.concat([history, fdf[["product_type", "date", "qty"]]], ignore_index=True)

forecast = pd.concat(forecast_rows, ignore_index=True)
print(
    f"  Forecast covers {future_dates[0].date()} → {future_dates[-1].date()}  "
    f"({len(forecast)} product-day rows)",
    flush=True,
)

# ── Prophet override for top-N products ──────────────────────────────────────
# XGBoost is strong for the global model but Prophet captures weekly seasonality
# more explicitly for high-volume products with enough history.
if PROPHET_AVAILABLE:
    top_products = (
        daily.groupby("product_type")["qty"]
        .sum()
        .nlargest(TOP_N_PROPHET)
        .index.tolist()
    )
    print(
        f"  Fitting Prophet for top-{TOP_N_PROPHET} products: {top_products}",
        flush=True,
    )
    prophet_used = []
    for product in top_products:
        prod_hist = (
            daily[daily["product_type"] == product][["date", "qty"]]
            .rename(columns={"date": "ds", "qty": "y"})
        )
        try:
            m = Prophet(
                weekly_seasonality=True,
                yearly_seasonality=False,
                daily_seasonality=False,
            )
            m.fit(prod_hist)
            future_df = m.make_future_dataframe(periods=FORECAST_HORIZON)
            future_df = future_df[future_df["ds"] > last_date].reset_index(drop=True)
            preds = m.predict(future_df)[["ds", "yhat"]].rename(
                columns={"ds": "date", "yhat": "qty"}
            )
            preds["qty"] = preds["qty"].clip(lower=0)
            preds["product_type"] = product
            forecast = forecast[forecast["product_type"] != product].copy()
            forecast = pd.concat(
                [forecast, preds[["product_type", "date", "qty"]]],
                ignore_index=True,
            )
            prophet_used.append(product)
        except Exception as _e:
            print(
                f"    Prophet failed for {product}: {_e} — keeping XGBoost",
                flush=True,
            )
    print(f"  Prophet replaced XGBoost for: {prophet_used}", flush=True)
else:
    print(
        "  prophet not installed — skipping Prophet override "
        "(run: pip install prophet)",
        flush=True,
    )


# ─────────────────────────────────────────────────────────────────────────────
# Step F — Expand forecast through products → recipe_ingredients → ingredients
#          to derive ingredient gram demand
# ─────────────────────────────────────────────────────────────────────────────
print("Loading products, recipe_ingredients, and ingredients from Supabase …", flush=True)
raw_products    = fetch_all("products",           "name,recipe_id")
raw_recipe_ings = fetch_all("recipe_ingredients", "recipe_id,ingredient_id,quantity,unit")
raw_ingredients = fetch_all("ingredients",        "id,product_name")

if not raw_products or not raw_recipe_ings or not raw_ingredients:
    sys.exit(
        "ERROR: missing data — need rows in products, recipe_ingredients, and ingredients."
    )

products_df = pd.DataFrame(raw_products).rename(columns={"name": "product_type"})
products_df["product_type"] = coerce_string(products_df["product_type"])
products_df = products_df.dropna(subset=["product_type", "recipe_id"])

recipe_ings_df = pd.DataFrame(raw_recipe_ings)
recipe_ings_df["quantity"] = pd.to_numeric(recipe_ings_df["quantity"], errors="coerce")
recipe_ings_df = recipe_ings_df.dropna(subset=["recipe_id", "ingredient_id", "quantity"])

ingredients_df = pd.DataFrame(raw_ingredients).rename(
    columns={"id": "ingredient_id", "product_name": "ingredient_name"}
)
ingredients_df["ingredient_name"] = coerce_string(ingredients_df["ingredient_name"])

# Flatten product_type → ingredient_name + quantity_per_unit
recipes_df = (
    products_df.merge(recipe_ings_df, on="recipe_id", how="inner")
    .merge(ingredients_df, on="ingredient_id", how="inner")
    .rename(columns={"quantity": "quantity_per_unit"})
    .loc[:, ["product_type", "ingredient_name", "quantity_per_unit", "unit"]]
)
if recipes_df.empty:
    sys.exit("ERROR: no usable recipe lines after joining products → recipe_ingredients → ingredients.")

product_totals = (
    forecast.groupby("product_type")["qty"]
    .sum()
    .reset_index()
    .rename(columns={"qty": "total_qty"})
)

expanded = product_totals.merge(recipes_df, on="product_type", how="inner")
if expanded.empty:
    sys.exit("ERROR: no forecasted products matched any recipe rows.")


expanded["ingredient_demand_g"] = expanded["total_qty"] * expanded["quantity_per_unit"]

# ── Split "Whole Milk" demand across Whole / Oat / Almond Milk ───────────────
# recipe_ingredients stores all milk drinks as Whole Milk (the default).
# We use historical modifier proportions from the order data to distribute
# demand to the type that was actually used.
def _split_milk(df: "pd.DataFrame") -> "pd.DataFrame":
    milk_rows  = df[df["ingredient_name"] == MILK_RECIPE_INGREDIENT].copy()
    other_rows = df[df["ingredient_name"] != MILK_RECIPE_INGREDIENT].copy()
    if milk_rows.empty:
        return df
    split = []
    for _, row in milk_rows.iterrows():
        props = MILK_PROPS(row["product_type"])
        for milk_type, proportion in props.items():
            r = row.copy()
            r["ingredient_name"] = milk_type
            for col in [c for c in r.index if "demand" in c or "daily" in c or "_g" in c]:
                r[col] = row[col] * proportion
            split.append(r)
    return pd.concat([other_rows, pd.DataFrame(split)], ignore_index=True)

expanded = _split_milk(expanded)

ingr_demand = (
    expanded.groupby("ingredient_name")["ingredient_demand_g"]
    .sum()
    .reset_index()
    .rename(columns={"ingredient_demand_g": "predicted_demand_g"})
)

print(f"  Tracked ingredients: {ingr_demand['ingredient_name'].tolist()}", flush=True)


# ─────────────────────────────────────────────────────────────────────────────
# Step G — Load live stock, compute recommended order in purchase units
# ─────────────────────────────────────────────────────────────────────────────
print("Loading live inventory …", flush=True)
raw_items = fetch_all(
    "ingredients",
    "product_name,quantity_remaining,unit,purchase_unit,purchase_unit_size",
)
items_df = pd.DataFrame(raw_items).rename(columns={"product_name": "ingredient_name"})
items_df["quantity_remaining"]  = pd.to_numeric(items_df["quantity_remaining"],  errors="coerce").fillna(0)
items_df["purchase_unit_size"]  = pd.to_numeric(items_df["purchase_unit_size"],  errors="coerce").fillna(1)

ingr_demand = ingr_demand.merge(
    items_df[["ingredient_name", "quantity_remaining", "purchase_unit", "purchase_unit_size"]],
    on="ingredient_name",
    how="left",
)

def to_pu(raw: float, size: float) -> float:
    """Convert raw units to purchase units, rounded to 2 decimal places."""
    return round(raw / size, 2) if size > 0 else raw

# Fraction of a purchase unit above which a shortfall rounds up.
# 0.5 → 58.03 cartons rounds to 58; 58.50 rounds to 59; 58.80 rounds to 59.
# Tune this to control over-ordering aggressiveness.
ORDER_ROUNDING_THRESHOLD: float = 0.5

def round_pu(raw: float, size: float, threshold: float = ORDER_ROUNDING_THRESHOLD) -> int:
    """Convert a raw-unit shortfall to whole purchase units using a configurable
    rounding threshold instead of always ceiling.

    remainder >= threshold → round up; remainder < threshold → round down.
    """
    if size <= 0:
        return math.ceil(raw)
    exact = raw / size
    whole = math.floor(exact)
    return whole + 1 if (exact - whole) >= threshold else whole

ingr_demand["current_stock_g"]     = ingr_demand["quantity_remaining"].fillna(0)
ingr_demand["net_need_g"]          = (
    ingr_demand["predicted_demand_g"]
    - ingr_demand["current_stock_g"]
)
ingr_demand["recommended_order"]   = ingr_demand.apply(
    lambda r: max(0, round_pu(r["net_need_g"], r["purchase_unit_size"])), axis=1
)
ingr_demand["predicted_demand_pu"] = ingr_demand.apply(
    lambda r: to_pu(r["predicted_demand_g"], r["purchase_unit_size"]), axis=1
)
ingr_demand["current_stock_pu"]    = ingr_demand.apply(
    lambda r: to_pu(r["current_stock_g"], r["purchase_unit_size"]), axis=1
)


# ─────────────────────────────────────────────────────────────────────────────
# Step H — Upsert to demand_forecasts
# ─────────────────────────────────────────────────────────────────────────────
print("Writing to demand_forecasts …", flush=True)

forecast_date   = (last_date + timedelta(days=1)).date().isoformat()
retrained_at    = datetime.now(timezone.utc).isoformat()
confidence      = round(rolling_avg_acc / 100, 4)

supabase.table("demand_forecasts").delete().eq("forecast_date", forecast_date).execute()

upsert_rows = []
for _, row in ingr_demand.iterrows():
    upsert_rows.append({
        "ingredient_name":  str(row["ingredient_name"]),
        "forecast_date":    forecast_date,
        "predicted_demand": safe_float(row["predicted_demand_pu"]),
        "current_stock":    safe_float(row["current_stock_pu"]),
        "safety_stock":     0,
        "recommended_order": int(row["recommended_order"]),
        "unit":             str(row["purchase_unit"]) if pd.notna(row.get("purchase_unit")) else "unit",
        "confidence_score": confidence,
        "created_at":       retrained_at,
    })

supabase.table("demand_forecasts").upsert(
    upsert_rows, on_conflict="ingredient_name,forecast_date"
).execute()

print(f"  Wrote {len(upsert_rows)} rows for forecast_date={forecast_date}:", flush=True)
for r in upsert_rows:
    print(
        f"    {r['ingredient_name']}: "
        f"predicted={r['predicted_demand']:.2f} {r['unit']}, "
        f"in_stock={r['current_stock']:.2f} {r['unit']}, "
        f"order={r['recommended_order']} {r['unit']}",
        flush=True,
    )

print(flush=True)
print("Done.", flush=True)
