"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { PurchaseOrder } from "@/lib/types";
import BrowserAgentModal from "@/components/ordering/BrowserAgentModal";

// Figma node 647:3560 — "Restock/Orders - 1" (Suggested Orders tab)

// ─── Types ───────────────────────────────────────────────────────────────────

interface ForecastInfo {
  recommendedOrder: number;
  predictedDemandPu: number;
  currentStockPu: number;
}

interface SuggestedLine {
  itemId: string;
  productName: string;
  /** Suggested qty in purchase units (bags, boxes…). */
  qty: number;
  unitLabel: string;
  pricePerUnit: number;
  invoiceUnit: string;
  quantityRemaining: number;
  reorderThreshold: number;
  isRunningLow: boolean;
  /** Present when this line is driven by an ML forecast. */
  forecast?: ForecastInfo;
}

interface SuggestedVendorOrder {
  vendorId: string;
  vendorName: string;
  contactMethod: "phone" | "email" | "website";
  /** ISO date string, when the order should be placed. */
  orderByDate: string | null;
  /** ISO date string, derived from orderByDate + leadTimeDays. */
  deliveryByDate: string | null;
  lines: SuggestedLine[];
}

type VendorStatus = "pending" | "approved" | "skipped";

// ─── Helpers ─────────────────────────────────────────────────────────────────

const USD = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T12:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function fmtSlashDate(iso: string | null, opts: { withYear?: boolean } = {}): string {
  if (!iso) return "—";
  const d = new Date(iso + "T12:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return opts.withYear ? `${m}/${day}/${d.getFullYear()}` : `${m}/${day}`;
}

function lineTotal(line: SuggestedLine): number {
  return line.qty * line.pricePerUnit;
}

function vendorTotal(lines: SuggestedLine[]): number {
  return lines.reduce((sum, l) => sum + lineTotal(l), 0);
}

// ─── Icons ───────────────────────────────────────────────────────────────────

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5a1 1 0 0 0 1 .9h4.6a1 1 0 0 0 1-.9L12 4M6.8 6.8v5M9.2 6.8v5" />
    </svg>
  );
}

function CalendarIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="1.5" y="2.5" width="9" height="8" rx="1" />
      <path d="M8.5 1v3M3.5 1v3M1.5 5h9" />
    </svg>
  );
}

// ─── Stock progress bar ──────────────────────────────────────────────────────

function StockBar({ forecast }: { forecast?: ForecastInfo }) {
  const numerator = Math.round((forecast?.currentStockPu ?? 0) * 10) / 10;
  const target = Math.round((forecast?.predictedDemandPu ?? 0) * 10) / 10;
  const denom = Math.max(target, numerator, 0.01);
  const fillPct = Math.max(0, Math.min(100, (numerator / denom) * 100));

  return (
    <div className="flex w-[146px] flex-col items-end gap-[10px]">
      <div className="flex w-full items-start justify-between font-mono text-[8px] font-medium uppercase leading-none">
        <span className="text-gray-tan">Stock</span>
        <span className="text-dark-green">
          {numerator}/{target}
        </span>
      </div>
      <div className="h-[4px] w-full overflow-hidden rounded-[12px] bg-tan">
        <div
          className="h-full bg-dark-green"
          style={{ width: `${fillPct}%` }}
        />
      </div>
    </div>
  );
}

// ─── Per-line row ────────────────────────────────────────────────────────────

function OrderLine({
  line,
  onQtyChange,
  onRemove,
}: {
  line: SuggestedLine;
  onQtyChange: (qty: number) => void;
  onRemove: () => void;
}) {
  return (
    <div className="flex w-full items-center justify-between">
      <div className="flex w-[478px] flex-col gap-[5px]">
        {line.isRunningLow && (
          <p className="font-mono text-[8px] font-medium uppercase leading-none text-[#c53a3a]">
            Running low
          </p>
        )}
        <p className="text-[15px] font-medium leading-[1.11] text-off-black">
          {line.productName}
        </p>
      </div>
      <div className="flex items-center gap-[35px]">
        <StockBar forecast={line.forecast} />
        <div className="flex items-center rounded-[5px] bg-off-white px-[10px] py-[5px] text-[12px] font-medium leading-[1.5] tracking-[-0.132px]">
          <span className="text-off-black">{USD.format(line.pricePerUnit)}</span>
          <span className="text-gray-tan">/{line.invoiceUnit}</span>
        </div>
        <div className="flex items-center gap-[15px]">
          <div className="flex items-center gap-[5px] rounded-[5px] border border-tan py-[5px] pl-[10px] pr-[5px] text-[15px] font-medium">
            <input
              type="number"
              min={0}
              value={line.qty}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (!Number.isFinite(next) || next < 0) return;
                onQtyChange(Math.floor(next));
              }}
              className="w-7 bg-transparent text-right text-off-black outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              aria-label={`Order quantity for ${line.productName}`}
            />
            <span className="text-gray-tan">{line.unitLabel}</span>
          </div>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${line.productName}`}
            className="text-gray-tan transition-colors hover:text-off-black"
          >
            <TrashIcon className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Per-vendor card ─────────────────────────────────────────────────────────

function VendorOrderCard({
  order,
  onApprove,
  onSkip,
  onQtyChange,
  onRemoveLine,
}: {
  order: SuggestedVendorOrder;
  onApprove: () => void;
  onSkip: () => void;
  onQtyChange: (itemId: string, qty: number) => void;
  onRemoveLine: (itemId: string) => void;
}) {
  const total = vendorTotal(order.lines);

  return (
    <div className="flex w-full flex-col gap-[10px] rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white px-[25px] pb-[15px] pt-[25px]">
      {/* Header */}
      <div className="flex w-full items-center justify-between border-b border-[rgba(154,149,139,0.25)] pb-[15px]">
        <div className="flex items-end gap-[25px]">
          <div className="flex flex-col gap-[10px]">
            <p className="text-[20px] font-semibold leading-[1.11] text-off-black">
              {order.vendorName}
            </p>
            <div className="flex items-end gap-[5px] text-[15px] font-medium">
              <span className="text-gray-tan">Delivery by</span>
              <span className="text-off-black">
                {fmtSlashDate(order.deliveryByDate, { withYear: true })}
              </span>
            </div>
          </div>
          {order.orderByDate && (
            <div className="flex items-center justify-center rounded-[10px] bg-blue-25 px-[10px] py-[5px]">
              <span className="text-[14px] font-medium leading-[1.5] tracking-[-0.154px] text-green">
                Order by {fmtSlashDate(order.orderByDate)}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-[20px]">
          <p className="text-[20px] font-semibold leading-[1.11] text-off-black">
            <span>{USD.format(total)} </span>
            <span className="text-gray-tan">total</span>
          </p>
          <div className="flex items-end gap-[10px]">
            <button
              type="button"
              onClick={onSkip}
              className="flex items-center justify-center rounded-[10px] bg-off-white px-[15px] py-[10px] text-[15px] font-medium leading-[1.11] text-gray-tan transition-colors hover:text-off-black"
            >
              Skip
            </button>
            <button
              type="button"
              onClick={onApprove}
              className="flex items-center justify-center rounded-[10px] bg-green-25 px-[15px] py-[10px] text-[15px] font-medium leading-[1.11] text-dark-green transition-opacity hover:opacity-80"
            >
              Approve
            </button>
          </div>
        </div>
      </div>

      {/* Lines */}
      <div className="flex w-full flex-col gap-[25px] py-[10px]">
        {order.lines.map((line) => (
          <OrderLine
            key={line.itemId}
            line={line}
            onQtyChange={(qty) => onQtyChange(line.itemId, qty)}
            onRemove={() => onRemoveLine(line.itemId)}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Checkout sidebar ────────────────────────────────────────────────────────

function CheckoutPanel({
  approvedOrders,
  todayIso,
  onPlaceOrder,
  onCancel,
  isSubmitting,
}: {
  approvedOrders: SuggestedVendorOrder[];
  todayIso: string;
  onPlaceOrder: () => void;
  onCancel: () => void;
  isSubmitting: boolean;
}) {
  const total = approvedOrders.reduce(
    (sum, o) => sum + vendorTotal(o.lines),
    0,
  );

  return (
    <aside className="flex w-[322px] shrink-0 flex-col gap-[15px] self-start rounded-[10px] bg-white p-[35px]">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-[15px]">
          <h2 className="text-[30px] font-semibold leading-[1.11] text-off-black">
            Checkout
          </h2>
          <p className="text-[13px] font-medium text-gray-tan">Order Summary</p>
        </div>
        <button
          type="button"
          aria-label="Close checkout"
          onClick={onCancel}
          className="text-gray-tan transition-colors hover:text-off-black"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden>
            <path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {approvedOrders.length === 0 ? (
        <p className="text-[13px] font-medium leading-[1.5] text-gray-tan">
          Approve an order on the left to add it to checkout.
        </p>
      ) : (
        <>
          {/* Itemized vendor blocks */}
          <div className="flex flex-col gap-[20px] border-t border-[rgba(154,149,139,0.25)] pt-3">
            {approvedOrders.map((order) => (
              <div key={order.vendorId} className="flex flex-col gap-[8px]">
                <span className="text-[13px] font-semibold text-off-black">
                  {order.vendorName}
                </span>
                {order.lines.map((line) => (
                  <div key={line.itemId} className="flex items-center justify-between gap-2 pl-2">
                    <span className="flex-1 truncate text-[12px] text-off-black">
                      {line.productName}
                    </span>
                    <span className="shrink-0 text-[12px] text-gray-tan">
                      {line.qty} {line.unitLabel}
                    </span>
                    <span className="shrink-0 tabular-nums text-[12px] font-medium text-off-black">
                      {USD.format(lineTotal(line))}
                    </span>
                  </div>
                ))}
              </div>
            ))}
          </div>

          {/* Grand total */}
          <div className="flex items-center justify-between border-t border-[rgba(154,149,139,0.25)] pt-3">
            <span className="text-[15px] font-semibold text-off-black">Total</span>
            <span className="text-[15px] font-semibold tabular-nums text-off-black">
              {USD.format(total)}
            </span>
          </div>

          {/* Action buttons */}
          <div className="flex items-center justify-end gap-[10px]">
            <button
              type="button"
              onClick={onCancel}
              disabled={isSubmitting}
              className="flex items-center justify-center rounded-[10px] bg-off-white px-[15px] py-[10px] text-[15px] font-medium leading-[1.11] text-gray-tan transition-colors hover:text-off-black disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onPlaceOrder}
              disabled={isSubmitting}
              className="flex items-center justify-center gap-2 rounded-[10px] bg-dark-green px-[15px] py-[10px] text-[15px] font-medium leading-[1.11] text-yellow-tan transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {isSubmitting && (
                <svg className="size-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden>
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3"/>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"/>
                </svg>
              )}
              {isSubmitting ? "Placing…" : "Place Order"}
            </button>
          </div>

          {/* Dry-run notice */}
          <p className="text-[11px] leading-[1.5] text-gray-tan">
            For website vendors, the ordering agent will fill the cart and checkout form automatically, then pause for your review before final submission. Verify quantities above before placing.
          </p>
        </>
      )}

      {/* Always show date at bottom */}
      <div className="flex items-center gap-[10px] border-t border-[rgba(154,149,139,0.25)] pt-3">
        <CalendarIcon className="size-3 shrink-0 text-gray-tan" />
        <span className="text-[13px] font-medium leading-[1.11] text-gray-tan">
          {fmtSlashDate(todayIso, { withYear: true })}
        </span>
      </div>
    </aside>
  );
}

// ─── Main view ───────────────────────────────────────────────────────────────

export default function SuggestedOrdersView({
  refreshTrigger = 0,
  onOrderPlaced,
}: {
  refreshTrigger?: number;
  onOrderPlaced?: (orders: PurchaseOrder[]) => void;
}) {
  const [vendorOrders, setVendorOrders] = useState<SuggestedVendorOrder[]>([]);
  const [vendorStatus, setVendorStatus] = useState<Record<string, VendorStatus>>({});
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, number>>({});
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // Browser agent (website vendors)
  const [agentTarget, setAgentTarget] = useState<{
    orderId: string;
    vendorId: string;
    vendorName: string;
    orderItemIds: string[];
    items: Array<{ name: string; quantity: number; unit: string }>;
  } | null>(null);

  // Result modal (phone/email vendors, or errors)
  const [orderResult, setOrderResult] = useState<{
    vendorName: string;
    contactMethod: string;
    message: string;
    isError: boolean;
  } | null>(null);

  const [autoApproveVendorId, setAutoApproveVendorId] = useState<string | null>(null);

  /** Composite key for a vendor+item line (so trash/qty don't collide across vendors). */
  const lineKey = (vendorId: string, itemId: string) => `${vendorId}::${itemId}`;

  const fetchSuggestedOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/ordering/suggested");
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          typeof body.error === "string" ? body.error : "Failed to load suggested orders",
        );
      }
      setVendorOrders((body.orders ?? []) as SuggestedVendorOrder[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load suggested orders");
      setVendorOrders([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSuggestedOrders();
  }, [fetchSuggestedOrders, refreshTrigger]);

  // On mount: read auto-approve vendor ID from sessionStorage (set by the home page)
  useEffect(() => {
    const vendorId = sessionStorage.getItem("autoApproveVendorId");
    if (!vendorId) return;
    sessionStorage.removeItem("autoApproveVendorId");
    setAutoApproveVendorId(vendorId);
  }, []);

  // Once orders are loaded, apply the pending auto-approve
  useEffect(() => {
    if (!autoApproveVendorId || loading || vendorOrders.length === 0) return;
    setVendorStatus((s) => ({ ...s, [autoApproveVendorId]: "approved" }));
    setAutoApproveVendorId(null);
  }, [autoApproveVendorId, vendorOrders, loading]);

  // Compose the orders the user actually sees: apply qty overrides + removals,
  // and split into pending/approved buckets.
  const { pending, approved } = useMemo(() => {
    const pending: SuggestedVendorOrder[] = [];
    const approved: SuggestedVendorOrder[] = [];
    for (const order of vendorOrders) {
      const lines = order.lines
        .filter((l) => !removed.has(lineKey(order.vendorId, l.itemId)))
        .map((l) => {
          const override = qtyOverrides[lineKey(order.vendorId, l.itemId)];
          return override != null ? { ...l, qty: override } : l;
        })
        .filter((l) => l.qty > 0);
      if (lines.length === 0) continue;
      const next = { ...order, lines };
      const status = vendorStatus[order.vendorId] ?? "pending";
      if (status === "approved") approved.push(next);
      else if (status === "pending") pending.push(next);
      // skipped → omitted
    }
    return { pending, approved };
  }, [vendorOrders, vendorStatus, qtyOverrides, removed]);

  const handleApprove = (vendorId: string) =>
    setVendorStatus((s) => ({ ...s, [vendorId]: "approved" }));
  const handleSkip = (vendorId: string) =>
    setVendorStatus((s) => ({ ...s, [vendorId]: "skipped" }));
  const handleApproveAll = () =>
    setVendorStatus((s) => {
      const next = { ...s };
      for (const v of pending) next[v.vendorId] = "approved";
      return next;
    });
  const handleQtyChange = (vendorId: string, itemId: string, qty: number) =>
    setQtyOverrides((q) => ({ ...q, [lineKey(vendorId, itemId)]: qty }));
  const handleRemoveLine = (vendorId: string, itemId: string) =>
    setRemoved((r) => {
      const next = new Set(r);
      next.add(lineKey(vendorId, itemId));
      return next;
    });

  async function handlePlaceOrder() {
    if (approved.length === 0 || submitting) return;
    setSubmitting(true);

    const deliveryBy = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const items = approved.flatMap((o) =>
      o.lines.map((l) => ({
        itemName: l.productName,
        quantity: l.qty,
        unit: l.invoiceUnit,
        vendorId: o.vendorId,
        expectedDeliveryDate: o.deliveryByDate,
      })),
    );

    try {
      const res = await fetch("/api/orders/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items, deliveryBy }),
      });
      const data = await res.json() as {
        id?: string;
        vendorResults?: Array<{
          vendorId: string;
          vendorName: string;
          contactMethod: string;
          orderItemIds: string[];
        }>;
        error?: string;
      };

      if (!res.ok) throw new Error(data.error ?? "Failed to create order");

      const orderId = data.id!;
      const approvedIds = new Set(approved.map((o) => o.vendorId));

      // Clear approved vendors from view
      setVendorOrders((prev) => prev.filter((o) => !approvedIds.has(o.vendorId)));
      setVendorStatus((s) => {
        const next = { ...s };
        for (const id of approvedIds) delete next[id];
        return next;
      });
      setQtyOverrides((q) => {
        const next = { ...q };
        for (const key of Object.keys(next)) {
          if (approvedIds.has(key.split("::")[0])) delete next[key];
        }
        return next;
      });
      setRemoved((r) => {
        const next = new Set(r);
        for (const key of next) {
          if (approvedIds.has(key.split("::")[0])) next.delete(key);
        }
        return next;
      });

      // Notify parent of the new order for Order History tab
      const now = new Date().toISOString();
      const newOrder: PurchaseOrder = {
        id: orderId,
        status: "pending",
        deliveryBy,
        totalVendors: approved.length,
        notes: null,
        orderDate: now.slice(0, 10),
        createdAt: now,
        items: items.map((item) => ({
          id: crypto.randomUUID(),
          itemName: item.itemName,
          quantity: item.quantity,
          unit: item.unit,
          vendorId: item.vendorId,
          vendorName: approved.find((o) => o.vendorId === item.vendorId)?.vendorName ?? null,
          vendorPhone: null,
          smsSent: false,
          smsSentAt: null,
          outreachChannel: null,
          outreachStatus: "pending",
        })),
      };
      onOrderPlaced?.([newOrder]);

      // Handle each vendor based on contact method
      const websiteVendor = (data.vendorResults ?? []).find((v) => v.contactMethod === "website");
      if (websiteVendor) {
        const approvedVendor = approved.find((o) => o.vendorId === websiteVendor.vendorId);
        setAgentTarget({
          orderId,
          vendorId: websiteVendor.vendorId,
          vendorName: websiteVendor.vendorName,
          orderItemIds: websiteVendor.orderItemIds,
          items: (approvedVendor?.lines ?? []).map((l) => ({
            name: l.productName,
            quantity: l.qty,
            unit: l.invoiceUnit,
          })),
        });
      } else {
        // Non-website: show confirmation
        const firstVendor = data.vendorResults?.[0];
        const contactMethod = firstVendor?.contactMethod ?? "phone";
        const vendorName = firstVendor?.vendorName ?? "the vendor";
        const message =
          contactMethod === "phone"
            ? `SMS sent to ${vendorName}. They'll confirm delivery details with you.`
            : contactMethod === "email"
              ? `Email sent to ${vendorName}. Check your inbox for a copy.`
              : `Order saved. Contact ${vendorName} directly to confirm.`;
        setOrderResult({ vendorName, contactMethod, message, isError: false });
      }
    } catch (e) {
      setOrderResult({
        vendorName: "",
        contactMethod: "",
        message: e instanceof Error ? e.message : "Something went wrong placing the order.",
        isError: true,
      });
    } finally {
      setSubmitting(false);
    }
  }

  function handleCancelCheckout() {
    setVendorStatus({});
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="flex flex-col gap-[20px] overflow-x-hidden px-[35px] py-6 lg:flex-row lg:items-start">

      {/* Browser agent modal — website vendors */}
      {agentTarget && (
        <BrowserAgentModal
          open
          onClose={() => setAgentTarget(null)}
          orderId={agentTarget.orderId}
          vendorId={agentTarget.vendorId}
          vendorName={agentTarget.vendorName}
          orderItemIds={agentTarget.orderItemIds}
          items={agentTarget.items}
          onOrderComplete={() => setAgentTarget(null)}
        />
      )}

      {/* Result modal — phone/email vendors or errors */}
      {orderResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <div className="w-full max-w-[420px] rounded-[12px] bg-white p-8 shadow-xl">
            <div className={`mb-4 flex size-10 items-center justify-center rounded-full ${orderResult.isError ? "bg-red-100" : "bg-green-25"}`}>
              {orderResult.isError ? (
                <svg className="size-5 text-red-600" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M10 9V5m0 8h.01M19 10a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
              ) : (
                <svg className="size-5 text-dark-green" fill="none" viewBox="0 0 20 20" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4M19 10a9 9 0 11-18 0 9 9 0 0118 0z"/></svg>
              )}
            </div>
            <h2 className="text-[18px] font-semibold text-off-black">
              {orderResult.isError ? "Order failed" : "Order placed"}
            </h2>
            <p className="mt-2 text-sm text-gray-tan">{orderResult.message}</p>
            <button
              type="button"
              onClick={() => setOrderResult(null)}
              className="mt-6 w-full rounded-[10px] bg-dark-green px-4 py-2.5 text-sm font-medium text-yellow-tan transition-opacity hover:opacity-90"
            >
              Done
            </button>
          </div>
        </div>
      )}
      {/* Left: Suggested Restock */}
      <section className="flex min-w-0 flex-1 flex-col gap-[20px] rounded-[10px] bg-white p-[35px]">
        <div className="flex w-full items-end justify-between pb-[10px]">
          <h2 className="text-[30px] font-semibold leading-[1.11] text-off-black">
            Suggested Restock
          </h2>
          <button
            type="button"
            onClick={handleApproveAll}
            disabled={pending.length === 0}
            className="flex items-center justify-center rounded-[10px] bg-dark-green px-[15px] py-[10px] text-[15px] font-medium leading-[1.11] text-yellow-tan transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            Approve all orders
          </button>
        </div>

        {loading && (
          <p className="py-12 text-center text-sm text-gray-tan">Loading suggested orders…</p>
        )}
        {error && !loading && (
          <p className="py-12 text-center text-sm text-red-700" role="alert">
            {error}
          </p>
        )}
        {!loading && !error && pending.length === 0 && approved.length === 0 && (
          <p className="py-12 text-center text-sm text-gray-tan">
            Nothing to restock right now — every vendor is in good shape.
          </p>
        )}
        {!loading && !error && pending.length === 0 && approved.length > 0 && (
          <p className="py-12 text-center text-sm text-gray-tan">
            All suggested orders approved. Check the Checkout panel to finalize.
          </p>
        )}

        <div className="flex flex-col gap-[20px]">
          {pending.map((order) => (
            <VendorOrderCard
              key={order.vendorId}
              order={order}
              onApprove={() => handleApprove(order.vendorId)}
              onSkip={() => handleSkip(order.vendorId)}
              onQtyChange={(itemId, qty) =>
                handleQtyChange(order.vendorId, itemId, qty)
              }
              onRemoveLine={(itemId) =>
                handleRemoveLine(order.vendorId, itemId)
              }
            />
          ))}
        </div>
      </section>

      {/* Right: Checkout */}
      <CheckoutPanel
        approvedOrders={approved}
        todayIso={todayIso}
        onPlaceOrder={handlePlaceOrder}
        onCancel={handleCancelCheckout}
        isSubmitting={submitting}
      />
    </div>
  );
}
