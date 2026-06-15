"use client";

import { useState, useEffect, useCallback } from "react";
import SalesVisualizationView from "@/components/ordering/SalesVisualizationView";
import TrendsView from "@/components/ordering/TrendsView";
import { supabase } from "@/lib/supabase";
import {
  formatUnitLabel,
  forecastRowToForecast,
  forecastStatus,
  type DemandForecast,
  type DemandForecastRow,
} from "@/lib/types";

type ActiveTab = "Forecasts" | "Data Viz" | "Trends";

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Format a quantity with sensible decimal precision. */
function fmtQty(n: number): string {
  if (n >= 100) return Math.round(n).toLocaleString();
  if (n >= 10)  return Math.round(n).toString();
  if (n >= 1)   return parseFloat(n.toFixed(1)).toString();
  // < 1: show up to 2 significant decimal digits, strip trailing zeros
  return parseFloat(n.toFixed(2)).toString() || "0";
}

// ── Status indicator ──────────────────────────────────────────────────────────
const STATUS_CONFIG = {
  critical:    { label: "Will run out",  className: "bg-red-100 text-red-700" },
  tight:       { label: "Tight",         className: "bg-amber-100 text-amber-700" },
  ok:          { label: "Covered",       className: "bg-green-100 text-green-700" },
  no_forecast: { label: "No forecast",   className: "bg-gray-100 text-gray-500" },
} as const;

function StatusBadge({ forecast }: { forecast: DemandForecast }) {
  if (forecast.confidenceScore === null && forecast.predictedDemand === 0) {
    const cfg = STATUS_CONFIG.no_forecast;
    return (
      <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>
        {cfg.label}
      </span>
    );
  }
  const status = forecastStatus(forecast);
  const cfg    = STATUS_CONFIG[status];
  return (
    <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>
      {cfg.label}
    </span>
  );
}


// ── Main component ────────────────────────────────────────────────────────────
export default function RecommendedOrders({ refreshTrigger = 0 }: { refreshTrigger?: number }) {
  const [activeTab, setActiveTab] = useState<ActiveTab>("Forecasts");
  const [forecasts, setForecasts] = useState<DemandForecast[]>([]);
  const [loading,   setLoading]   = useState(true);
  const [error,     setError]     = useState<string | null>(null);
  const fetchForecasts = useCallback(async () => {
    setLoading(true);
    setError(null);

    const { data: latestForecast, error: latestErr } = await supabase
      .from("demand_forecasts")
      .select("forecast_date")
      .order("forecast_date", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (latestErr) {
      setError(latestErr.message);
      setLoading(false);
      return;
    }

    if (!latestForecast?.forecast_date) {
      setForecasts([]);
      setLoading(false);
      return;
    }

    const [{ data, error: fetchErr }, { data: ingData }] = await Promise.all([
      supabase
        .from("demand_forecasts")
        .select("*")
        .eq("forecast_date", latestForecast.forecast_date)
        .order("ingredient_name", { ascending: true }),
      supabase.from("ingredients").select("product_name, quantity_remaining, purchase_unit_size, unit"),
    ]);

    if (fetchErr) {
      setError(fetchErr.message);
      setLoading(false);
      return;
    }

    // Build a live stock map: ingredient name → current stock in purchase units.
    const stockMap = new Map(
      (ingData ?? []).map((i) => {
        const size = Number(i.purchase_unit_size) || 1;
        return [i.product_name, { stockPU: Number(i.quantity_remaining) / size, unit: i.unit as string | null }];
      })
    );

    const rows = (data ?? []) as DemandForecastRow[];

    // Real forecast rows with live stock patched in
    const real = rows.map((row) =>
      forecastRowToForecast({
        ...row,
        current_stock: stockMap.has(row.ingredient_name)
          ? stockMap.get(row.ingredient_name)!.stockPU
          : row.current_stock,
      })
    );

    setForecasts(real);
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchForecasts();
  }, [fetchForecasts, refreshTrigger]);

  return (
    <section className="mx-6 my-6 border border-tan rounded-sm">
      {/* Title row */}
      <div className="px-5 pt-4 pb-3">
        <h2 className="text-base font-semibold text-off-black">Recommended Orders</h2>
      </div>

      {/* Tab bar */}
      <div className="flex items-end border-b border-tan px-5">
        {(["Forecasts", "Data Viz", "Trends"] as ActiveTab[]).map((tab) => {
          const isActive = tab === activeTab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`px-4 py-2.5 text-sm whitespace-nowrap transition-colors border-b-2 -mb-px ${
                isActive
                  ? "font-semibold text-off-black border-off-black"
                  : "font-normal text-gray-tan border-transparent hover:text-off-black"
              }`}
            >
              {tab}
            </button>
          );
        })}
      </div>

      {error && activeTab !== "Forecasts" && (
        <div className="px-5 py-3 bg-red-50 border-b border-red-200 text-sm text-red-700">
          {error}
        </div>
      )}

      {activeTab === "Data Viz" && <SalesVisualizationView />}

      {/* Trends tab content */}
      {activeTab === "Trends" && (
        <TrendsView />
      )}

      {/* Forecasts tab content */}
      {activeTab === "Forecasts" && (
        <>
          {error && (
            <div className="px-5 py-3 bg-red-50 border-b border-red-200 text-sm text-red-700">
              {error}
            </div>
          )}

          {loading ? (
            <div className="py-12 text-center text-sm text-gray-tan">
              Loading forecasts…
            </div>
          ) : forecasts.length === 0 ? (
            <div className="py-12 text-center text-sm text-gray-tan">
              No forecast data yet — click &ldquo;Generate Order Plan&rdquo; to build a new recommendation snapshot.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse">
                <thead>
                  <tr className="border-b border-tan">
                    {[
                      "Item",
                      "7-Day Need",
                      "In Stock",
                      "Order",
                      "Status",
                    ].map((h) => (
                      <th
                        key={h}
                        className="py-2.5 px-4 text-left text-[13px] font-medium text-gray-tan whitespace-nowrap"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {forecasts.map((f) => (
                    <tr
                      key={f.id}
                      className="border-b border-tan last:border-0 hover:bg-yellow-tan/40 transition-colors"
                    >
                      <td className="py-3 px-4 text-sm font-medium text-off-black">
                        {f.ingredientName}
                      </td>
                      <td className="py-3 px-4 text-sm text-off-black">
                        {fmtQty(f.predictedDemand)}
                        <span className="ml-1 text-gray-tan">
                          {formatUnitLabel(f.unit, f.predictedDemand)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm text-off-black">
                        {fmtQty(f.currentStock)}
                        <span className="ml-1 text-gray-tan">
                          {formatUnitLabel(f.unit, f.currentStock)}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-sm font-semibold text-off-black">
                        {f.recommendedOrder > 0 ? (
                          <>
                            {Math.round(f.recommendedOrder).toLocaleString()}
                            <span className="ml-1 font-normal text-gray-tan">
                              {formatUnitLabel(f.unit, f.recommendedOrder)}
                            </span>
                          </>
                        ) : "—"}
                      </td>
                      <td className="py-3 px-4">
                        <StatusBadge forecast={f} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
