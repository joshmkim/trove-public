"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from "recharts";

if (typeof document !== "undefined") {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = "https://fonts.googleapis.com/css2?family=Roboto+Mono:wght@400;600&display=swap";
  document.head.appendChild(link);
}

type StoreSettings = {
  displayName: string;
  primaryVendorName: string;
};

type OptimizationWindow = {
  fromDate: string;
  toDate: string;
  avoidableSpend: number;
  patterns: string[];
  ingredientRows: unknown[];
};

type DailyReportPayload = {
  reportDate: string;
  latestDataDate: string;
  hasData: boolean;
  summary: {
    unitsSold: number;
    orderCount: number;
    revenue: number;
    estimatedSpend: number;
    estimatedGrossProfit: number;
    itemsIn: number;
    itemsOut: number;
    invoiceCount: number;
  };
  hourlySales: { hour: string; units: number; revenue: number }[];
  productBreakdown: {
    product: string;
    unitsSold: number;
    revenue: number;
  }[];
  itemMovement: {
    note: string;
    rows: {
      itemName: string;
      qtyIn: number;
      qtyOut: number;
      net: number;
      estimatedSpend: number;
      unit?: string;
    }[];
  };
  optimizationAnalysis: {
    lastWeek: OptimizationWindow;
    lastMonth: OptimizationWindow;
  };
  vendorPricing: {
    historyAvailable: boolean;
    note: string;
    rows: {
      itemName: string;
      vendorName: string;
      currentPrice: number;
      deltaPct: number | null;
      unit: string;
    }[];
  };
};

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatOrderPrice(value: number): string {
  return formatMoney(value);
}

function formatReportDate(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  if (!y || !m || !d) return dateStr;
  return `${m}/${d}/${y}`;
}

function formatVendorDelta(pct: number | null): string | null {
  if (pct == null || !Number.isFinite(pct)) return null;
  const sign = pct > 0 ? "+" : "";
  return `${sign}${pct.toFixed(1)}%`;
}

const today = new Date();
const formattedTime = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "numeric",
  hour12: true,
}).format(today);
const formattedDate = new Intl.DateTimeFormat("en-US", {
  weekday: "short",
  month: "long",
  day: "numeric",
}).format(today);
const isDay = today.getHours() >= 6 && today.getHours() < 18;

export default function Home() {
  const [storeSettings, setStoreSettings] = useState<StoreSettings | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);

  const [report, setReport] = useState<DailyReportPayload | null>(null);
  const [reportLoading, setReportLoading] = useState(true);
  const [reportError, setReportError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState("");
  const lastFetchedDateRef = useRef<string | null>(null);

  const [restockLoading, setRestockLoading] = useState(true);
  const [restockError, setRestockError] = useState<string | null>(null);
  const [focusVendorName, setFocusVendorName] = useState<string>("");
  const [lines, setLines] = useState<Array<{
    itemId: string;
    productName: string;
    projectedQty: number;
    pricePerUnit: number;
    displayUnit: string;
  }>>([]);
  // Full raw suggested order — written to sessionStorage when user clicks Approve
  const firstSuggestedOrderRef = useRef<unknown>(null);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      setReportLoading(true);
      setReportError(null);
      setStoreError(null);

      try {
        const [settingsRes, reportRes, suggestedRes] = await Promise.all([
          fetch("/api/store/settings"),
          fetch("/api/daily-report"),
          fetch("/api/ordering/suggested"),
        ]);

        const settingsJson = await settingsRes.json();
        const reportJson = await reportRes.json();
        const suggestedJson = await suggestedRes.json();

        if (cancelled) return;

        if (!settingsRes.ok) {
          setStoreError(settingsJson.message ?? "Failed to load store settings");
        } else {
          setStoreSettings(settingsJson as StoreSettings);
        }

        if (!reportRes.ok) {
          setReportError(reportJson.message ?? "Failed to load daily report");
          setReport(null);
        } else {
          const payload = reportJson as DailyReportPayload;
          setReport(payload);
          const pinDate = payload.latestDataDate ?? payload.reportDate;
          lastFetchedDateRef.current = pinDate;
          setSelectedDate(pinDate);
        }

        if (suggestedRes.ok && suggestedJson.orders?.length > 0) {
          const first = suggestedJson.orders[0];
          firstSuggestedOrderRef.current = first;
          setFocusVendorName(first.vendorName);
          setLines(first.lines.map((l: { itemId: string; productName: string; qty: number; pricePerUnit: number; invoiceUnit: string; unitLabel: string }) => ({
            itemId: l.itemId,
            productName: l.productName,
            projectedQty: l.qty,
            pricePerUnit: l.pricePerUnit,
            displayUnit: l.unitLabel || l.invoiceUnit,
          })));
        } else {
          firstSuggestedOrderRef.current = null;
          setLines([]);
          if (!suggestedRes.ok) setRestockError("Failed to load suggested orders");
        }
        setRestockLoading(false);
      } catch (e) {
        if (!cancelled) {
          const message = e instanceof Error ? e.message : "Failed to load dashboard data";
          setStoreError(message);
          setReportError(message);
          setRestockLoading(false);
        }
      } finally {
        if (!cancelled) setReportLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);


  useEffect(() => {
    if (!selectedDate || selectedDate === lastFetchedDateRef.current) return;
    lastFetchedDateRef.current = selectedDate;
    setReportLoading(true);
    setReportError(null);
    fetch(`/api/daily-report?date=${selectedDate}`)
      .then((r) => r.json())
      .then((json) => {
        if (json.message) throw new Error(json.message);
        setReport(json as DailyReportPayload);
      })
      .catch((e) => setReportError(e instanceof Error ? e.message : "Failed to load report"))
      .finally(() => setReportLoading(false));
  }, [selectedDate]);

  const projectedOrderTotal = useMemo(
    () => lines.reduce((sum, line) => sum + line.projectedQty * line.pricePerUnit, 0),
    [lines],
  );

  const hasOrder = !restockLoading && !restockError && lines.length > 0;

  const monthlyAvoidableSpend = report?.optimizationAnalysis.lastMonth.avoidableSpend ?? 0;
  const showOrderOptimization = monthlyAvoidableSpend > 0;
  const showVendorPricing =
    Boolean(report?.vendorPricing.historyAvailable) &&
    (report?.vendorPricing.rows.length ?? 0) > 0;
  const showInsightsColumn = showOrderOptimization || showVendorPricing;

  const salesChartData = useMemo(() => {
    if (!report?.hourlySales.length) return [];
    return report.hourlySales.map((row) => ({
      hour: String(Number.parseInt(row.hour, 10)),
      sales: row.units,
    }));
  }, [report?.hourlySales]);

  const topProducts = useMemo(() => {
    if (!report?.productBreakdown.length) return [];
    return [...report.productBreakdown]
      .sort((a, b) => b.unitsSold - a.unitsSold)
      .slice(0, 6);
  }, [report?.productBreakdown]);

  const ingredientsUsage = useMemo(() => {
    if (!report?.itemMovement.rows.length) return [];
    return report.itemMovement.rows
      .filter((row) => row.qtyOut > 0)
      .map((row) => ({
        name: row.itemName,
        amount: `${row.qtyOut.toLocaleString()}${row.unit ? ` ${row.unit}` : ""}`,
      }));
  }, [report?.itemMovement.rows]);

  const welcomeName = storeSettings?.displayName?.trim() || "there";

  return (
    <div className="px-6 py-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          {storeError ? (
            <p className="text-sm text-red-600" role="alert">{storeError}</p>
          ) : (
            <p className="text-sm text-gray-tan">Welcome back, {welcomeName}!</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <div className="flex items-center gap-2 text-sm text-gray-tan">
            {isDay ? (
              <img src="/branding/Sun.svg" alt="Sun" className="h-4 w-4" />
            ) : (
              <svg viewBox="0 0 24 24" className="h-4 w-4 text-gray-tan" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 12.79A9 9 0 1111.21 3a7 7 0 109.79 9.79z" />
              </svg>
            )}
            <span className="text-gray-tan">{formattedTime}</span>
          </div>
          <span className="text-off-black">{formattedDate}</span>
        </div>
      </div>

      <div
        className={`mt-8 grid items-stretch gap-8 ${showInsightsColumn ? "xl:grid-cols-[1.4fr_1fr]" : ""}`}
      >
        <section>
          <div className="flex w-full flex-col gap-5 rounded-[10px] bg-white p-[35px] min-h-[380px] lg:shrink-0 lg:h-[380px] lg:min-h-0">
            <div className="flex items-end justify-between border-b border-[rgba(154,149,139,0.25)] pb-[10px] shrink-0">
              <h2 className="text-2xl font-bold text-off-black leading-none">Your Next Restock</h2>
              <a
                href="/ordering"
                className="flex items-center gap-[5px] border-b border-dark-green text-sm font-medium text-dark-green py-px"
              >
                Go to all orders
                <svg className="size-[15px]" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <path
                    d="M7 17L17 7M17 7H7M17 7v10"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </a>
            </div>

            <div className="flex flex-col flex-1 overflow-hidden">
              {restockLoading && (
                <p className="text-sm font-medium text-gray-tan">Loading suggested order…</p>
              )}
              {restockError && !restockLoading && (
                <p className="text-sm font-medium text-off-black" role="alert">{restockError}</p>
              )}
              {hasOrder && (
                <div className="flex flex-col rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white pt-[25px] pb-[15px] px-[25px] gap-[10px] overflow-y-auto">
                  <div className="flex items-start justify-between shrink-0">
                    <div className="flex items-center gap-[15px]">
                      <div className="flex shrink-0 items-center rounded-[2px] bg-green p-[2px]">
                        <svg className="size-[10px]" viewBox="0 0 10 10" fill="none" aria-hidden>
                          <path d="M1.5 5 4 7.5 8.5 2.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                      <p className="text-[20px] font-semibold text-off-black leading-[1.11]">
                        {focusVendorName}
                      </p>
                      <svg className="size-[15px] text-off-black" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                      </svg>
                    </div>
                    <div className="flex items-center gap-[5px] rounded-[5px] bg-off-white px-[10px] py-[5px] shrink-0">
                      <span className="text-[12px] font-medium text-off-black tabular-nums">
                        {formatOrderPrice(projectedOrderTotal)}
                      </span>
                      <span className="text-[12px] text-gray-tan">total</span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-[10px] py-[5px]">
                    {lines.map((line) => (
                      <div key={line.itemId} className="flex items-center justify-between">
                        <div className="flex items-center gap-[15px] pr-[10px]">
                          <p className="text-sm font-medium text-off-black">{line.productName}</p>
                          <div className="flex items-center rounded-[5px] bg-off-white px-[10px] py-[5px]">
                            <span className="text-[12px] font-medium text-off-black">
                              ${line.pricePerUnit.toFixed(2)}
                            </span>
                            <span className="text-[12px] text-gray-tan">/{line.displayUnit}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-[15px] shrink-0">
                          <div className="flex items-center gap-[5px] rounded-[5px] border border-tan pl-[10px] pr-[5px] py-[5px]">
                            <span className="text-[12px] font-medium text-off-black tabular-nums">
                              {line.projectedQty}
                            </span>
                            <span className="text-[12px] text-gray-tan">{line.displayUnit}</span>
                          </div>
                          <svg className="size-4 shrink-0 text-gray-tan" viewBox="0 0 24 24" fill="none" aria-hidden>
                            <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {hasOrder && (
              <div className="flex items-end justify-between pt-[10px] shrink-0">
                <div className="flex items-center gap-[15px]">
                  <div className="flex items-center gap-[5px] rounded-[5px] bg-off-white px-[10px] py-[5px]">
                    <span className="text-sm font-medium text-off-black tabular-nums">
                      {formatOrderPrice(projectedOrderTotal)}
                    </span>
                    <span className="text-sm text-gray-tan">total</span>
                  </div>
                  <p className="text-sm font-medium text-off-black">
                    <span>1</span>
                    <span className="text-gray-tan"> vendor</span>
                  </p>
                  <p className="text-sm font-medium text-off-black">
                    <span>{lines.length}</span>
                    <span className="text-gray-tan"> ingredients</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const order = firstSuggestedOrderRef.current as { vendorId?: string } | null;
                    if (order?.vendorId) {
                      sessionStorage.setItem("autoApproveVendorId", order.vendorId);
                    }
                    window.location.href = "/ordering";
                  }}
                  className="flex items-center justify-center rounded-[10px] bg-green px-[15px] py-[10px] text-sm font-medium text-off-white transition-colors hover:bg-dark-green"
                >
                  Approve order
                </button>
              </div>
            )}
          </div>
        </section>

        {showInsightsColumn && (
          <section>
            <div className="flex h-full flex-col gap-5 rounded-[10px] bg-white p-[35px]">
              {showOrderOptimization && (
                <>
                  <div className="flex items-end justify-between border-b border-[rgba(154,149,139,0.25)] pb-[10px] shrink-0">
                    <h2 className="text-2xl font-bold text-off-black leading-none">Order Optimization</h2>
                  </div>
                  <p className="text-sm font-medium text-off-black">This month, you could have saved</p>
                  <div className="inline-flex w-40 flex-col rounded-[16px] bg-off-white px-5 py-4">
                    <p className="text-xs font-semibold uppercase tracking-wide text-gray-tan" style={{ fontFamily: "'Roboto Mono', monospace" }}>Avoidable spend</p>
                    <p className="mt-2 text-2xl font-semibold text-off-black" style={{ fontFamily: "'Roboto Mono', monospace" }}>
                      {formatMoney(monthlyAvoidableSpend)}
                    </p>
                  </div>
                </>
              )}

              {showVendorPricing && report && (
                <>
                  <div className="flex items-end justify-between border-b border-[rgba(154,149,139,0.25)] pb-[10px] shrink-0">
                    <h2 className="text-2xl font-bold text-off-black leading-none">Vendor Pricing</h2>
                    <a
                      className="flex items-center gap-[5px] border-b border-dark-green text-sm font-medium text-dark-green py-px"
                      href="/vendors"
                    >
                      Go to all vendors
                      <svg className="size-[15px]" viewBox="0 0 24 24" fill="none" aria-hidden>
                        <path d="M7 17L17 7M17 7H7M17 7v10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </a>
                  </div>

                  <div className="flex flex-col gap-[10px]">
                    {report.vendorPricing.rows.map((item) => {
                      const diff = formatVendorDelta(item.deltaPct);
                      return (
                        <div
                          key={`${item.itemName}-${item.vendorName}`}
                          className="flex items-center gap-3 rounded-[5px] border border-[rgba(154,149,139,0.25)] bg-white px-[10px] py-[10px]"
                        >
                          <p className="flex-1 text-sm font-medium text-off-black">{item.itemName}</p>
                          <p className="w-32 text-xs text-gray-tan">{item.vendorName}</p>
                          <p className={`w-12 text-right text-sm font-medium ${diff?.startsWith("+") ? "text-red-600" : diff ? "text-green" : "text-gray-tan"}`}>
                            {diff ?? "—"}
                          </p>
                          <div className="flex items-center gap-[5px] rounded-[5px] bg-off-white px-[10px] py-[5px]">
                            <span className="text-[12px] font-medium text-off-black">
                              {formatMoney(item.currentPrice)}/{item.unit}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          </section>
        )}
      </div>

      <section className="mt-8 rounded-[10px] bg-white p-[35px]">
        <div className="flex items-end justify-between border-b border-[rgba(154,149,139,0.25)] pb-[10px]">
          <h2 className="text-2xl font-bold text-off-black leading-none">Daily Report</h2>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="border-none bg-transparent text-sm text-green outline-none cursor-pointer"
          />
        </div>

        {reportLoading && (
          <p className="mt-5 text-sm font-medium text-gray-tan">Loading daily report…</p>
        )}

        {reportError && !reportLoading && (
          <p className="mt-5 text-sm font-medium text-red-600" role="alert">{reportError}</p>
        )}

        {!reportLoading && !reportError && report && !report.hasData && (
          <p className="mt-5 text-sm text-gray-tan">
            No sales recorded for {report.reportDate}. Latest data available through {report.latestDataDate}.
          </p>
        )}

        {!reportLoading && !reportError && report && (
          <div className="mt-5 flex flex-col gap-5 lg:flex-row">
            <div className="flex flex-col gap-[10px] lg:w-48 lg:flex-shrink-0" style={{ fontFamily: "'Roboto Mono', monospace" }}>
              {[
                { label: "Sales Revenue", value: formatMoney(report.summary.revenue) },
                { label: "Gross Profit", value: formatMoney(report.summary.estimatedGrossProfit) },
                {
                  label: "Units Sold",
                  value: `${report.summary.unitsSold.toLocaleString()} unit${report.summary.unitsSold === 1 ? "" : "s"}`,
                },
              ].map((card) => (
                <div
                  key={card.label}
                  className="rounded-[5px] border border-[rgba(154,149,139,0.25)] bg-white px-[10px] py-[10px]"
                >
                  <p className="text-xs uppercase tracking-wide text-gray-tan">{card.label}</p>
                  <p className="mt-2 text-2xl font-semibold text-off-black">{card.value}</p>
                </div>
              ))}
            </div>

            <div className="flex-1 rounded-[5px] border border-[rgba(154,149,139,0.25)] bg-white p-[15px]">
              <p className="mb-4 text-sm font-medium text-off-black">Today&apos;s Sales</p>
              {salesChartData.length > 0 ? (
                <div className="flex gap-4">
                  <div className="flex-1">
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={salesChartData} barSize={20}>
                        <XAxis dataKey="hour" tick={{ fontSize: 11, fill: "#9a958b" }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: "#9a958b" }} axisLine={false} tickLine={false} width={20} />
                        <Tooltip
                          cursor={{ fill: "rgba(154,149,139,0.08)" }}
                          contentStyle={{ borderRadius: 8, border: "1px solid rgba(154,149,139,0.2)", fontSize: 12 }}
                        />
                        <Bar dataKey="sales" radius={0} barSize={32} fill="#8a9e72">
                          {salesChartData.map((_entry, index) => (
                            <Cell key={index} fill="#8a9e72" />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-col justify-center gap-[10px] min-w-[180px]">
                    {topProducts.map((item) => (
                      <div key={item.product} className="flex items-center justify-between gap-4">
                        <span className="text-sm font-medium text-off-black">{item.product}</span>
                        <div className="flex items-center gap-[5px] rounded-[5px] bg-off-white px-[10px] py-[5px]">
                          <span className="text-[12px] font-medium text-off-black tabular-nums">{item.unitsSold}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-tan">No hourly sales data for this date.</p>
              )}
            </div>

            <div className="flex-shrink-0 rounded-[5px] border border-[rgba(154,149,139,0.25)] bg-white p-[15px] lg:w-52">
              <p className="text-sm font-medium text-off-black">Ingredients Usage</p>
              <div className="mt-[10px] flex flex-col gap-[10px]">
                {ingredientsUsage.length > 0 ? (
                  ingredientsUsage.map((ing) => (
                    <div key={ing.name} className="flex items-center justify-between">
                      <span className="text-xs text-gray-tan">{ing.name}</span>
                      <div className="flex items-center gap-[5px] rounded-[5px] bg-off-white px-[10px] py-[5px]">
                        <span className="text-[12px] font-medium text-off-black">{ing.amount}</span>
                      </div>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-gray-tan">No ingredient usage recorded.</p>
                )}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
