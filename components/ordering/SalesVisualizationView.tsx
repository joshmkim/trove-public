"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface SalesVisualizationPayload {
  sourceFile: string;
  summary: {
    totalUnits: number;
    totalOrders: number;
    averageUnitsPerOrder: number;
    firstDate: string;
    lastDate: string;
    productCount: number;
  };
  monthlySeries: { month: string; units: number; orders: number }[];
  recentDailySeries: { date: string; units: number; orders: number }[];
  weekdaySeries: { day: string; units: number }[];
  topProducts: { product: string; units: number; orders: number }[];
}

const BAR_COLORS = [
  "#75824C",
  "#9AA66D",
  "#C08A5B",
  "#6B7A86",
  "#B4635C",
  "#917B60",
  "#547A6D",
  "#A5947D",
];

function formatCompact(value: number): string {
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

function formatDateLabel(iso: string): string {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function SummaryCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="rounded-sm border border-tan bg-white px-4 py-3">
      <p className="text-[11px] uppercase tracking-wide text-gray-tan">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-off-black">{value}</p>
      <p className="mt-1 text-xs text-gray-tan">{detail}</p>
    </div>
  );
}

export default function SalesVisualizationView() {
  const [data, setData] = useState<SalesVisualizationPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchVisualization = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/sales-visualization");
      const json = await res.json();
      if (!res.ok) throw new Error(json.message ?? "Failed to load sales visualization");
      setData(json);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVisualization();
  }, [fetchVisualization]);

  if (loading) {
    return (
      <div className="px-5 py-8 space-y-4 animate-pulse">
        <div className="grid grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-sm bg-yellow-tan" />
          ))}
        </div>
        <div className="h-64 rounded-sm bg-yellow-tan" />
        <div className="h-64 rounded-sm bg-yellow-tan" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="px-5 py-3 bg-red-50 border-b border-red-200 text-sm text-red-700">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="px-5 py-12 text-center text-sm text-gray-tan">
        No sales visualization data available.
      </div>
    );
  }

  return (
    <div className="px-5 py-4 space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-off-black">Sales Visualization</p>
          <p className="text-xs text-gray-tan">
            {data.summary.firstDate} to {data.summary.lastDate}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Units Sold"
          value={formatCompact(data.summary.totalUnits)}
          detail="Total line items from Clover POS"
        />
        <SummaryCard
          label="Orders"
          value={formatCompact(data.summary.totalOrders)}
          detail="Distinct Clover orders synced"
        />
        <SummaryCard
          label="Avg Units / Order"
          value={data.summary.averageUnitsPerOrder.toFixed(2)}
          detail="Average items per order"
        />
        <SummaryCard
          label="Products"
          value={String(data.summary.productCount)}
          detail="Distinct products sold"
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
        <div className="rounded-sm border border-tan bg-white p-4">
          <div className="mb-3">
            <h3 className="text-sm font-medium text-off-black">Recent Daily Sales</h3>
            <p className="text-xs text-gray-tan">Last 30 days of unit volume from Clover</p>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <LineChart data={data.recentDailySeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D7D1C8" strokeOpacity={0.6} />
              <XAxis
                dataKey="date"
                tickFormatter={formatDateLabel}
                tick={{ fontSize: 11, fill: "#9E9589" }}
                tickLine={false}
                axisLine={false}
                minTickGap={24}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#9E9589" }}
                tickFormatter={formatCompact}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                labelFormatter={(label) =>
                  typeof label === "string" ? formatDateLabel(label) : label
                }
                formatter={(value) => [Number(value).toLocaleString(), "Units"]}
                contentStyle={{ borderColor: "#C4C0BA", borderRadius: 4, fontSize: 12 }}
              />
              <Line
                type="monotone"
                dataKey="units"
                stroke="#75824C"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="rounded-sm border border-tan bg-white p-4">
          <div className="mb-3">
            <h3 className="text-sm font-medium text-off-black">Weekday Pattern</h3>
            <p className="text-xs text-gray-tan">Which days move the most units</p>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.weekdaySeries} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D7D1C8" strokeOpacity={0.6} vertical={false} />
              <XAxis
                dataKey="day"
                tick={{ fontSize: 11, fill: "#9E9589" }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#9E9589" }}
                tickFormatter={formatCompact}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                formatter={(value) => [Number(value).toLocaleString(), "Units"]}
                contentStyle={{ borderColor: "#C4C0BA", borderRadius: 4, fontSize: 12 }}
              />
              <Bar dataKey="units" radius={[4, 4, 0, 0]}>
                {data.weekdaySeries.map((entry, index) => (
                  <Cell key={entry.day} fill={BAR_COLORS[index % BAR_COLORS.length]} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-[1.2fr_1fr]">
        <div className="h-full rounded-sm border border-tan bg-white p-4">
          <div className="mb-3">
            <h3 className="text-sm font-medium text-off-black">Monthly Sales Volume</h3>
            <p className="text-xs text-gray-tan">Monthly totals from Clover POS</p>
          </div>
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.monthlySeries} margin={{ top: 8, right: 4, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#D7D1C8" strokeOpacity={0.6} vertical={false} />
              <XAxis
                dataKey="month"
                tick={{ fontSize: 11, fill: "#9E9589" }}
                tickLine={false}
                axisLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: "#9E9589" }}
                tickFormatter={formatCompact}
                tickLine={false}
                axisLine={false}
              />
              <Tooltip
                formatter={(value) => [Number(value).toLocaleString(), "Units"]}
                contentStyle={{ borderColor: "#C4C0BA", borderRadius: 4, fontSize: 12 }}
              />
              <Bar dataKey="units" fill="#6B7A86" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="flex h-full flex-col rounded-sm border border-tan bg-white p-4">
          <div className="mb-3">
            <h3 className="text-sm font-medium text-off-black">Top Products</h3>
            <p className="text-xs text-gray-tan">Highest unit volume from Clover</p>
          </div>
          <div className="space-y-2">
            {data.topProducts.slice(0, 5).map((row, index) => (
              <div
                key={row.product}
                className="flex items-center justify-between rounded-sm border border-tan px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-off-black">
                    {index + 1}. {row.product}
                  </p>
                  <p className="text-xs text-gray-tan">
                    {row.orders.toLocaleString()} orders
                  </p>
                </div>
                <p className="text-sm font-semibold text-off-black">
                  {row.units.toLocaleString()} units
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
