"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { buildOutreachTemplate } from "@/lib/storeConfig";
import type { VendorRecord, VendorProductOffer } from "@/lib/vendorPortal";

const MAX_VENDOR_COMPARISONS = 3;
const MAX_PRICING_CARDS = 2;

function resolvePrice(n: number): number {
  if (Number.isFinite(n) && n > 0) return n;
  return 0;
}

function formatPrice(n: number): string {
  if (Number.isFinite(n) && n > 0) return `$${n.toFixed(2)}`;
  return "$0.00";
}

type PricingRow = {
  id: string;
  vendorId: string;
  label: string;
  price: string;
  rowWidthClass: string;
  current?: boolean;
};

function buildPricingRowsForItem(
  itemId: string,
  focusVendorId: string,
  vendors: VendorRecord[],
): PricingRow[] {
  const offers: Array<{ vendorId: string; vendorName: string; price: number; productName: string }> = [];
  for (const v of vendors) {
    for (const p of v.products) {
      if (p.itemId !== itemId) continue;
      offers.push({
        vendorId: v.id,
        vendorName: v.name,
        price: p.pricePerUnit,
        productName: p.productName,
      });
    }
  }
  if (offers.length === 0) return [];
  const sorted = offers
    .slice()
    .sort((a, b) => a.price - b.price || a.vendorName.localeCompare(b.vendorName))
    .slice(0, MAX_VENDOR_COMPARISONS);
  return sorted.map((o) => ({
    id: `${itemId}-${o.vendorId}`,
    vendorId: o.vendorId,
    label: o.vendorName,
    price: formatPrice(o.price),
    current: o.vendorId === focusVendorId,
    rowWidthClass: "w-full min-w-0",
  }));
}

/** Figma 634:3331 — selected = filled green ring; unselected = light green fill */
function PricingRadio({ selected, label }: { selected: boolean; label: string }) {
  return (
    <span className="relative flex size-[15px] shrink-0 items-center justify-center" aria-hidden>
      {selected ? (
        <span className="flex size-[15px] items-center justify-center rounded-full border-2 border-green bg-green">
          <span className="size-[7px] rounded-full bg-off-white" />
        </span>
      ) : (
        <span className="size-[15px] rounded-full border-2 border-[rgba(113,141,83,0.35)] bg-green-25" title={label} />
      )}
    </span>
  );
}

function ProductPricingCard({
  title,
  rows,
  selectedVendorId,
  onSelectVendor,
}: {
  title: string;
  rows: PricingRow[];
  selectedVendorId: string;
  onSelectVendor: (vendorId: string) => void;
}) {
  return (
    <div className="flex h-full w-full min-w-0 flex-col gap-3 rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white p-3">
      <p className="w-full truncate text-center text-sm font-semibold text-off-black">{title}</p>
      <div className="flex w-full min-w-0 flex-col">
        {rows.map((row) => (
          <button
            key={row.id}
            type="button"
            className={`flex w-full min-w-0 cursor-pointer items-center gap-2 border-b border-[rgba(154,149,139,0.25)] py-2 text-left outline-none transition-colors hover:bg-off-white/80 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-green/40 ${row.rowWidthClass}`}
            aria-label={`Select ${row.label} at ${row.price}`}
            aria-pressed={row.vendorId === selectedVendorId}
            onClick={() => onSelectVendor(row.vendorId)}
          >
            <span className="flex w-[13px] shrink-0 justify-center">
              <PricingRadio selected={row.vendorId === selectedVendorId} label={row.label} />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {row.current && (
                <p className="font-mono text-[7px] font-medium uppercase leading-none tracking-wide text-gray-tan">
                  current
                </p>
              )}
              <div className="flex min-w-0 items-center justify-between gap-2">
                <p className="truncate text-[11px] font-medium leading-tight text-off-black">{row.label}</p>
                <div className="shrink-0 rounded-[5px] border border-tan px-1.5 py-0.5">
                  <span className="whitespace-nowrap text-[10px] font-medium text-off-black">{row.price}</span>
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

function formatOrderBy(dateStr: string | null): string {
  if (!dateStr) return "Order by TBD";
  const d = new Date(dateStr + "T12:00:00");
  if (Number.isNaN(d.getTime())) return "Order by TBD";
  return `Order by ${d.getMonth() + 1}/${d.getDate()}`;
}

function orderDaysAbbrev(vendor: VendorRecord): string {
  const primary = vendor.products.find((p) => p.isPrimary) ?? vendor.products[0];
  if (!primary) return "—";
  const c = primary.orderCadence;
  if (c === "daily") return "Daily";
  if (c === "weekly") return "Weekly";
  if (c === "biweekly") return "Biweekly";
  if (c === "custom_days" && primary.cadenceDays) return `${primary.cadenceDays}d`;
  return "Custom";
}

function earliestNextOrderDate(v: VendorRecord): string | null {
  let min: string | null = null;
  for (const p of v.products) {
    if (!p.nextOrderDate) continue;
    if (min === null || p.nextOrderDate < min) min = p.nextOrderDate;
  }
  return min;
}

function formatMoney(n: number): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
}

function MailIcon() {
  return (
    <svg className="size-4 shrink-0 text-gray-tan" fill="none" viewBox="0 0 16 16" aria-hidden>
      <rect x="2" y="3.5" width="12" height="9" rx="1.2" stroke="currentColor" strokeWidth="1.2" />
      <path d="M2 5 8 9.5 14 5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg className="size-4 shrink-0 text-gray-tan" fill="none" viewBox="0 0 16 16" aria-hidden>
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M2 8h12M8 2c2 2.5 2 11.5 0 14M8 2c-2 2.5-2 11.5 0 14"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg className="size-4 shrink-0 text-gray-tan" fill="none" viewBox="0 0 16 16" aria-hidden>
      <path
        d="M4.5 3.5h1.5l1.2 3-1 .7a6.5 6.5 0 0 0 3 3l.8-1 3 1.2v1.5a1 1 0 0 1-1 1 8 8 0 0 1-7.5-8.9 1 1 0 0 1 1-1Z"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg className="size-4 text-off-black" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function PencilIcon() {
  return (
    <svg className="size-4 text-gray-tan" viewBox="0 0 16 16" fill="none" aria-hidden>
      <path
        d="M10.5 3.5l2 2-7 7H3.5v-2l7-7Z"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M9 5l2 2" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg className="size-4 text-gray-tan" viewBox="0 0 16 16" fill="none" aria-hidden>
      <rect x="5" y="5" width="8" height="8" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.5 11H3.5a1 1 0 0 1-1-1V3.5a1 1 0 0 1 1-1H10a1 1 0 0 1 1 1V4.5" stroke="currentColor" strokeWidth="1.2" />
    </svg>
  );
}

function LineCheckbox({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`flex size-4 shrink-0 items-center justify-center rounded border border-[rgba(149,143,132,0.35)] transition-colors ${
        checked ? "border-off-black bg-off-black" : "bg-white"
      }`}
    >
      {checked && (
        <svg className="size-2.5 text-off-white" viewBox="0 0 10 8" fill="none" aria-hidden>
          <path
            d="M1 4l2.5 2.5L9 1"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}
    </button>
  );
}

interface VendorDetailModalProps {
  vendor: VendorRecord | null;
  /** Full vendor directory for pricing comparison (Figma 634:3331). */
  allVendors: VendorRecord[];
  onClose: () => void;
}

type LineState = { product: VendorProductOffer; selected: boolean; qty: number };

export default function VendorDetailModal({ vendor, allVendors, onClose }: VendorDetailModalProps) {
  const router = useRouter();
  const [storeDisplayName, setStoreDisplayName] = useState("Your Store");
  const [outreachDraft, setOutreachDraft] = useState("");
  const [lines, setLines] = useState<LineState[]>([]);
  const [sheetIn, setSheetIn] = useState(false);
  const [selectedVendorByItem, setSelectedVendorByItem] = useState<Record<string, string>>({});

  // Website credentials
  const [credUsername, setCredUsername] = useState("");
  const [credPassword, setCredPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [credSaving, setCredSaving] = useState(false);
  const [credStatus, setCredStatus] = useState<"idle" | "saved" | "cleared" | "error">("idle");
  const [credError, setCredError] = useState<string | null>(null);

  useEffect(() => {
    if (!vendor) {
      setSheetIn(false);
      return;
    }
    setSheetIn(false);
    setCredUsername("");
    setCredPassword("");
    setCredStatus("idle");
    setCredError(null);
    const id = requestAnimationFrame(() => {
      requestAnimationFrame(() => setSheetIn(true));
    });
    return () => cancelAnimationFrame(id);
  }, [vendor]);

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/store/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { displayName?: string } | null) => {
        if (cancelled || !data?.displayName) return;
        setStoreDisplayName(data.displayName);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!vendor) return;
    const sorted = [...vendor.products].sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.productName.localeCompare(b.productName);
    });
    setLines(
      sorted.map((p) => ({
        product: p,
        selected: true,
        qty: 1,
      })),
    );
    setOutreachDraft(buildOutreachTemplate(vendor.name, storeDisplayName));
  }, [vendor, storeDisplayName]);

  useEffect(() => {
    if (!vendor || allVendors.length === 0) {
      setSelectedVendorByItem({});
      return;
    }
    const sorted = [...vendor.products].sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.productName.localeCompare(b.productName);
    });
    const init: Record<string, string> = {};
    for (const p of sorted.slice(0, MAX_PRICING_CARDS)) {
      const rows = buildPricingRowsForItem(p.itemId, vendor.id, allVendors);
      if (rows[0]) init[p.itemId] = rows[0].vendorId;
    }
    setSelectedVendorByItem(init);
  }, [vendor, allVendors]);

  useEffect(() => {
    if (!vendor) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [vendor, onClose]);

  const pricingCards = useMemo(() => {
    if (!vendor || allVendors.length === 0) return [];
    const sorted = [...vendor.products].sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.productName.localeCompare(b.productName);
    });
    return sorted
      .slice(0, MAX_PRICING_CARDS)
      .map((p) => ({
        key: p.itemId,
        title: p.productName,
        rows: buildPricingRowsForItem(p.itemId, vendor.id, allVendors),
      }))
      .filter((c) => c.rows.length > 0);
  }, [vendor, allVendors]);

  const nextOrder = vendor ? earliestNextOrderDate(vendor) : null;

  const updateLine = useCallback((itemId: string, patch: Partial<Pick<LineState, "selected" | "qty">>) => {
    setLines((prev) => prev.map((l) => (l.product.itemId === itemId ? { ...l, ...patch } : l)));
  }, []);

  const handleCopyOutreach = useCallback(() => {
    void navigator.clipboard.writeText(outreachDraft);
  }, [outreachDraft]);

  async function handleSaveCredentials() {
    if (!vendor) return;
    setCredSaving(true);
    setCredError(null);
    try {
      const res = await fetch(`/api/vendors/${vendor.id}/credentials`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: credUsername, password: credPassword }),
      });
      const data = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to save credentials");
      setCredStatus("saved");
      setCredPassword("");
    } catch (err) {
      setCredError(err instanceof Error ? err.message : "Failed to save");
      setCredStatus("error");
    } finally {
      setCredSaving(false);
    }
  }

  async function handleClearCredentials() {
    if (!vendor) return;
    setCredSaving(true);
    setCredError(null);
    try {
      const res = await fetch(`/api/vendors/${vendor.id}/credentials`, { method: "DELETE" });
      const data = await res.json() as { ok?: boolean; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Failed to clear credentials");
      setCredStatus("cleared");
      setCredUsername("");
      setCredPassword("");
    } catch (err) {
      setCredError(err instanceof Error ? err.message : "Failed to clear");
      setCredStatus("error");
    } finally {
      setCredSaving(false);
    }
  }

  if (!vendor) return null;

  const emailLine = vendor.contactMethod === "email" ? vendor.contactValue : undefined;
  const webLine =
    vendor.contactMethod === "website"
      ? vendor.contactValue.replace(/^https?:\/\//, "")
      : vendor.contactMethod === "email"
        ? (() => {
            const at = vendor.contactValue.indexOf("@");
            if (at === -1) return undefined;
            return vendor.contactValue.slice(at + 1);
          })()
        : undefined;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/30"
        aria-label="Close vendor details"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="vendor-detail-title"
        className={`relative flex h-full w-full max-w-[min(440px,100vw)] flex-col overflow-hidden border-l border-[rgba(154,149,139,0.25)] bg-white shadow-[-12px_0_40px_rgba(44,43,42,0.08)] transition-transform duration-300 ease-out ${
          sheetIn ? "translate-x-0" : "translate-x-full"
        }`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-end border-b border-[rgba(154,149,139,0.25)] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-md text-gray-tan transition-colors hover:bg-off-white hover:text-off-black"
            aria-label="Close"
          >
            <CloseIcon />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-4">
          {/* Vendor name + contact */}
          <h1
            id="vendor-detail-title"
            className="text-2xl font-medium leading-tight tracking-tight text-off-black"
          >
            {vendor.name}
          </h1>

          <div className="mt-3 flex flex-col gap-1.5">
            {vendor.contactMethod === "email" && emailLine && (
              <div className="flex items-center gap-2">
                <MailIcon />
                <span className="text-sm font-medium text-gray-tan">{emailLine}</span>
              </div>
            )}
            {vendor.contactMethod === "website" && webLine && (
              <div className="flex items-center gap-2">
                <GlobeIcon />
                <span className="text-sm font-medium text-gray-tan">{webLine}</span>
              </div>
            )}
            {vendor.contactMethod === "phone" && (
              <div className="flex items-center gap-2">
                <PhoneIcon />
                <span className="text-sm font-medium text-gray-tan">{vendor.contactValue}</span>
              </div>
            )}
            {vendor.contactMethod === "email" && webLine && (
              <div className="flex items-center gap-2">
                <GlobeIcon />
                <span className="text-sm font-medium text-gray-tan">{webLine}</span>
              </div>
            )}
          </div>

          {/* Stats row */}
          <div className="mt-4 flex items-center gap-6 text-sm font-medium">
            <p>
              <span className="text-off-black">{orderDaysAbbrev(vendor)}</span>
              <span className="text-gray-tan"> order days</span>
            </p>
            <p>
              <span className="text-off-black">{vendor.leadTimeDays}d</span>
              <span className="text-gray-tan"> lead</span>
            </p>
            <p>
              <span className="text-off-black">{vendor.responseTimeHours}h</span>
              <span className="text-gray-tan"> response</span>
            </p>
          </div>

          {/* Website Login Credentials — only for website vendors */}
          {vendor.contactMethod === "website" && (
            <div className="mt-6 border-t border-[rgba(154,149,139,0.25)] pt-6">
              <h2 className="text-base font-semibold text-off-black">Auto-Order Login</h2>
              <p className="mt-1 text-xs text-gray-tan">
                Stored encrypted. Used by the browser agent to log in when placing orders.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <input
                  type="text"
                  autoComplete="username"
                  value={credUsername}
                  onChange={(e) => { setCredUsername(e.target.value); setCredStatus("idle"); }}
                  placeholder="Email / username"
                  className="w-full rounded-[8px] border border-[rgba(154,149,139,0.25)] bg-white px-3 py-2 text-sm text-off-black placeholder:text-gray-tan outline-none focus:border-gray-tan transition-colors"
                />
                <div className="relative">
                  <input
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={credPassword}
                    onChange={(e) => { setCredPassword(e.target.value); setCredStatus("idle"); }}
                    placeholder="Password"
                    className="w-full rounded-[8px] border border-[rgba(154,149,139,0.25)] bg-white px-3 py-2 pr-9 text-sm text-off-black placeholder:text-gray-tan outline-none focus:border-gray-tan transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-tan hover:text-off-black"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? (
                      <svg className="size-4" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth={1.3}><path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4Z"/><circle cx="8" cy="8" r="1.8"/><path d="M3 3l10 10" strokeLinecap="round"/></svg>
                    ) : (
                      <svg className="size-4" fill="none" viewBox="0 0 16 16" stroke="currentColor" strokeWidth={1.3}><path d="M2 8s2.5-4 6-4 6 4 6 4-2.5 4-6 4-6-4-6-4Z"/><circle cx="8" cy="8" r="1.8"/></svg>
                    )}
                  </button>
                </div>

                {credError && (
                  <p className="text-xs text-red-500">{credError}</p>
                )}
                {credStatus === "saved" && (
                  <p className="text-xs text-green">Credentials saved successfully.</p>
                )}
                {credStatus === "cleared" && (
                  <p className="text-xs text-gray-tan">Credentials cleared.</p>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveCredentials()}
                    disabled={credSaving || !credUsername.trim() || !credPassword.trim()}
                    className="flex-1 rounded-[8px] bg-dark-green px-3 py-2 text-sm font-medium text-yellow-tan transition-opacity hover:opacity-90 disabled:opacity-40"
                  >
                    {credSaving ? "Saving…" : "Save credentials"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleClearCredentials()}
                    disabled={credSaving}
                    className="rounded-[8px] border border-[rgba(154,149,139,0.25)] px-3 py-2 text-sm font-medium text-gray-tan transition-colors hover:text-off-black disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Outreach Template */}
          <div className="mt-7 border-t border-[rgba(154,149,139,0.25)] pt-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-off-black">Outreach Template</h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="flex size-7 items-center justify-center rounded-md text-gray-tan hover:bg-off-white hover:text-off-black"
                  aria-label="Edit template"
                  onClick={() => {
                    const el = document.getElementById("vendor-outreach-textarea");
                    el?.focus();
                  }}
                >
                  <PencilIcon />
                </button>
                <button
                  type="button"
                  className="flex size-7 items-center justify-center rounded-md text-gray-tan hover:bg-off-white hover:text-off-black"
                  aria-label="Copy template"
                  onClick={handleCopyOutreach}
                >
                  <CopyIcon />
                </button>
              </div>
            </div>
            <textarea
              id="vendor-outreach-textarea"
              value={outreachDraft}
              onChange={(e) => setOutreachDraft(e.target.value)}
              rows={4}
              className="mt-3 min-h-[110px] w-full resize-y rounded-[10px] border-0 bg-[rgba(154,149,139,0.1)] px-3 py-3 text-sm font-medium leading-relaxed text-gray-tan outline-none placeholder:text-gray-tan focus:ring-2 focus:ring-green/40"
            />
          </div>

          {/* Pricing Comparison */}
          {pricingCards.length > 0 && (
            <div className="mt-6 rounded-[10px] border border-[rgba(154,149,139,0.25)] p-4">
              <h2 className="mb-3 border-b border-[rgba(154,149,139,0.25)] pb-2.5 text-base font-semibold text-off-black">
                Pricing Comparison
              </h2>
              <div className="flex w-full min-w-0 gap-3">
                {pricingCards.map((card) => (
                  <div key={card.key} className="min-w-0 flex-1 basis-0">
                    <ProductPricingCard
                      title={card.title}
                      rows={card.rows}
                      selectedVendorId={selectedVendorByItem[card.key] ?? card.rows[0]?.vendorId ?? ""}
                      onSelectVendor={(vendorId) =>
                        setSelectedVendorByItem((prev) => ({ ...prev, [card.key]: vendorId }))
                      }
                    />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Item Details */}
          <div className="mt-6 border-t border-[rgba(154,149,139,0.25)] pt-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-semibold text-off-black">Item Details</h2>
              <span className="shrink-0 rounded-[10px] bg-blue-25 px-2 py-1 text-xs font-medium text-dark-green">
                {formatOrderBy(nextOrder)}
              </span>
            </div>

            {lines.length === 0 ? (
              <p className="mt-4 text-sm text-gray-tan">No products linked.</p>
            ) : (
              <ul className="mt-3">
                {/* Column headers */}
                <li className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 border-b border-[rgba(149,143,132,0.35)] pb-2 text-xs font-medium text-gray-tan">
                  <span>Product</span>
                  <span className="text-right">Qty</span>
                  <span className="text-right">Unit price</span>
                  <span className="text-right">Total</span>
                </li>
                {lines.map((line) => {
                  const unitPrice = resolvePrice(line.product.pricePerUnit);
                  const total = line.qty * unitPrice;
                  return (
                    <li
                      key={line.product.itemId}
                      className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 border-b border-[rgba(149,143,132,0.35)] py-2.5"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <LineCheckbox
                          checked={line.selected}
                          onChange={(selected) => updateLine(line.product.itemId, { selected })}
                        />
                        <span className="truncate text-sm font-medium text-off-black">
                          {line.product.productName}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={1}
                        value={line.qty}
                        onChange={(e) => {
                          const n = Math.max(1, parseInt(e.target.value, 10) || 1);
                          updateLine(line.product.itemId, { qty: n });
                        }}
                        className="w-12 rounded-md border border-[rgba(149,143,132,0.35)] bg-white px-1.5 py-1 text-center text-sm font-medium text-off-black outline-none focus:ring-2 focus:ring-green/30"
                      />
                      <span className="text-right text-sm font-medium tabular-nums text-off-black">
                        {formatMoney(unitPrice)}
                      </span>
                      <span className="text-right text-sm font-medium tabular-nums text-off-black">
                        {formatMoney(total)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mt-6 flex justify-end">
            <button
              type="button"
              className="rounded-[10px] bg-green px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-dark-green"
              onClick={() => {
                if (!vendor) return;
                const selectedLines = lines.filter((l) => l.selected);
                if (selectedLines.length === 0) return;
                const today = new Date().toISOString().slice(0, 10);
                const order = {
                  vendorId: vendor.id,
                  vendorName: vendor.name,
                  orderByDate: today,
                  deliveryByDate: null,
                  lines: selectedLines.map((l) => ({
                    itemId: l.product.itemId,
                    productName: l.product.productName,
                    qty: l.qty,
                    unitLabel: l.product.unit,
                    pricePerUnit: l.product.pricePerUnit,
                    invoiceUnit: l.product.unit,
                    quantityRemaining: 0,
                    reorderThreshold: 0,
                    isRunningLow: true,
                  })),
                };
                sessionStorage.setItem("restockApprovedOrder", JSON.stringify(order));
                onClose();
                router.push("/ordering");
              }}
            >
              Add to order
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
}
