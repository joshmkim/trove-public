"use client";

import { useMemo, useState } from "react";
import type { PurchaseOrder, PurchaseOrderItem } from "@/lib/types";

// Figma node 840:6539 — "Restock/Orders - 2"
// Status colors come from Figma:
//   pending   → red 10% bg + red text
//   accepted  → blue 25% bg + dark-green text
//   delivered → green 25% bg + dark-green text  (extrapolated; not in Figma)
type DisplayStatus = "pending" | "accepted" | "delivered";

/** Slim vendor contact shape — matches the `vendors` table columns we need. */
export interface VendorContact {
  name: string;
  contactMethod: "phone" | "email" | "website";
  contactValue: string;
}

const STATUS_PILL: Record<DisplayStatus, { label: string; className: string }> = {
  pending:   { label: "Pending",   className: "bg-[rgba(197,58,58,0.1)] text-[#c53a3a]" },
  accepted:  { label: "Accepted",  className: "bg-blue-25 text-dark-green" },
  delivered: { label: "Delivered", className: "bg-green-25 text-dark-green" },
};

const FILTERS = ["All", "Pending", "Accepted", "Delivered"] as const;
type Filter = (typeof FILTERS)[number];

const FILTER_TO_STATUS: Record<Filter, DisplayStatus | null> = {
  All: null,
  Pending: "pending",
  Accepted: "accepted",
  Delivered: "delivered",
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Map DB status → Figma status. `cancelled` → null (hidden in this view). */
function toDisplayStatus(s: PurchaseOrder["status"]): DisplayStatus | null {
  if (s === "completed") return "delivered";
  if (s === "cancelled") return null;
  return s;
}

/**
 * Pick the primary vendor for an order. Orders today carry their vendor on each
 * order_item; we use the first one with a `vendorId` and fall back to the first
 * `vendorName` (legacy items without a vendor link).
 */
function primaryVendor(
  order: PurchaseOrder,
  vendorContacts: Map<string, VendorContact>,
): { name: string; contact: VendorContact | null } {
  for (const item of order.items) {
    if (item.vendorId) {
      const contact = vendorContacts.get(item.vendorId) ?? null;
      const name = contact?.name ?? item.vendorName ?? "Unknown vendor";
      return { name, contact };
    }
  }
  if (order.items[0]?.vendorName) {
    return { name: order.items[0].vendorName, contact: null };
  }
  if (order.totalVendors > 0) {
    return {
      name: `${order.totalVendors} vendor${order.totalVendors !== 1 ? "s" : ""}`,
      contact: null,
    };
  }
  return { name: "—", contact: null };
}

/** Strip protocol from a website URL for compact display. */
function displayContact(contact: VendorContact): string {
  if (contact.contactMethod === "website") {
    return contact.contactValue.replace(/^https?:\/\//, "");
  }
  return contact.contactValue;
}

// ─── Icons ────────────────────────────────────────────────────────────────────
// Match the SVG style used in components/network-intelligence/VendorPortalRow.

function MailIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" fill="none" aria-hidden>
      <rect
        x="1.5"
        y="2.5"
        width="9"
        height="7"
        rx="1"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <path
        d="M1.5 3.5 6 7l4.5-3.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GlobeIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" fill="none" aria-hidden>
      <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M1.5 6h9M6 1.5c1.5 2 1.5 7 0 9M6 1.5c-1.5 2-1.5 7 0 9"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function PhoneIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 12 12" fill="none" aria-hidden>
      <path
        d="M3.2 2.5h1.2l1 2.4-.8.5a5.2 5.2 0 0 0 2.4 2.4l.5-.8 2.4 1v1.2a.8.8 0 0 1-.8.8A8 8 0 0 1 2.4 3.3a.8.8 0 0 1 .8-.8Z"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ContactIcon({
  method,
  className,
}: {
  method: VendorContact["contactMethod"];
  className?: string;
}) {
  if (method === "email") return <MailIcon className={className} />;
  if (method === "website") return <GlobeIcon className={className} />;
  return <PhoneIcon className={className} />;
}

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="5.25" cy="5.25" r="3.25" />
      <path d="m10.5 10.5-2.5-2.5" />
    </svg>
  );
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ProductsCard({ items }: { items: PurchaseOrderItem[] }) {
  if (items.length === 0) {
    return (
      <div className="flex w-[210px] items-center justify-center rounded-[10px] border border-[rgba(154,149,139,0.25)] px-[15px] py-[10px] text-[12px] text-gray-tan">
        No items
      </div>
    );
  }
  return (
    <div className="flex w-[210px] flex-col gap-[10px] rounded-[10px] border border-[rgba(154,149,139,0.25)] px-[15px] py-[10px]">
      {items.map((item, idx) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-[10px] whitespace-nowrap"
        >
          <div className="flex min-w-0 items-center gap-[10px]">
            <span className="text-[12px] tracking-[-0.132px] text-gray-tan">
              {idx + 1}
            </span>
            <span className="truncate text-[15px] text-off-black">
              {item.itemName}
            </span>
          </div>
          {/* order_items has no unit_price column yet — show qty/unit instead. */}
          <span className="shrink-0 text-[12px] tracking-[-0.132px] text-gray-tan">
            {item.quantity} {item.unit}
          </span>
        </div>
      ))}
    </div>
  );
}

function OrderRow({
  order,
  isLast,
  vendorContacts,
  onView,
}: {
  order: PurchaseOrder;
  isLast: boolean;
  vendorContacts: Map<string, VendorContact>;
  onView: (orderId: string) => void;
}) {
  const display = toDisplayStatus(order.status);
  const { name: vendorName, contact } = primaryVendor(order, vendorContacts);

  return (
    <button
      type="button"
      onClick={() => onView(order.id)}
      className={`flex w-full items-center justify-between gap-[20px] bg-white p-[25px] text-left transition-colors hover:bg-yellow-tan/40 ${
        isLast ? "" : "border-b border-[rgba(154,149,139,0.25)]"
      }`}
    >
      <div className="flex w-[235px] shrink-0 flex-col gap-[9px]">
        <p className="text-[20px] font-semibold leading-[1.11] text-off-black">
          {vendorName}
        </p>
        {contact && (
          <div className="flex items-center gap-[5px] text-gray-tan">
            <ContactIcon
              method={contact.contactMethod}
              className="size-3 shrink-0"
            />
            <span className="truncate text-[12px] font-medium leading-[1.5] tracking-[-0.132px]">
              {displayContact(contact)}
            </span>
          </div>
        )}
      </div>

      {display && (
        <div
          className={`flex shrink-0 items-center justify-center rounded-[10px] px-[10px] py-[5px] text-[15px] font-medium leading-none ${STATUS_PILL[display].className}`}
        >
          {STATUS_PILL[display].label}
        </div>
      )}

      <div className="flex shrink-0 items-center gap-[75px]">
        <ProductsCard items={order.items} />
        <p className="w-[100px] text-center text-[15px] font-medium text-off-black">
          {fmtDate(order.deliveryBy)}
        </p>
        <p className="w-[100px] text-center text-[15px] font-medium text-gray-tan">
          {fmtDate(order.createdAt)}
        </p>
        {/* No per-item pricing in schema yet — placeholder until added. */}
        <p className="w-[100px] text-center text-[15px] font-semibold text-off-black">
          —
        </p>
      </div>
    </button>
  );
}

function HistoryHeader({
  count,
  activeFilter,
  onFilterChange,
  search,
  onSearchChange,
}: {
  count: number;
  activeFilter: Filter;
  onFilterChange: (f: Filter) => void;
  search: string;
  onSearchChange: (s: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-5 rounded-t-[10px] bg-white px-[35px] pb-[25px] pt-[35px]">
      <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
        <h2 className="text-[30px] font-semibold leading-[1.11] text-off-black">
          Ordering History
        </h2>
        <p className="text-[15px] font-medium leading-none text-gray-tan">
          {count} {count === 1 ? "order" : "orders"}
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Order status"
        className="flex shrink-0 items-center gap-[25px] overflow-clip rounded-[10px] border border-[rgba(154,149,139,0.25)]"
      >
        {FILTERS.map((f) => {
          const isActive = f === activeFilter;
          return (
            <button
              key={f}
              role="tab"
              aria-selected={isActive}
              type="button"
              onClick={() => onFilterChange(f)}
              className={`flex items-center justify-center px-[15px] py-[10px] text-[15px] font-medium leading-none whitespace-nowrap transition-colors ${
                isActive
                  ? "bg-tan text-off-black"
                  : "text-gray-tan hover:text-off-black"
              }`}
            >
              {f}
            </button>
          );
        })}
      </div>

      <div className="flex h-[35px] shrink-0 items-center gap-[10px] rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px] py-[5px]">
        <SearchIcon className="size-3 shrink-0 text-[#958f84]" />
        <input
          type="text"
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder="Search vendor by item or name"
          className="w-[245px] bg-transparent text-[16px] tracking-[-0.176px] text-off-black placeholder:text-[#958f84] outline-none"
        />
      </div>
    </div>
  );
}

// ─── Main view ───────────────────────────────────────────────────────────────

interface OrderHistoryViewProps {
  orders: PurchaseOrder[];
  loading: boolean;
  /** vendorId → contact info, fetched once at the page level. */
  vendorContacts: Map<string, VendorContact>;
  onViewOrder: (orderId: string) => void;
}

export default function OrderHistoryView({
  orders,
  loading,
  vendorContacts,
  onViewOrder,
}: OrderHistoryViewProps) {
  const [activeFilter, setActiveFilter] = useState<Filter>("All");
  const [search, setSearch] = useState("");

  // Cancelled orders aren't represented in the new design — exclude them.
  const visibleOrders = useMemo(
    () => orders.filter((o) => toDisplayStatus(o.status) !== null),
    [orders],
  );

  const filtered = useMemo(() => {
    const wanted = FILTER_TO_STATUS[activeFilter];
    const q = search.trim().toLowerCase();
    return visibleOrders.filter((o) => {
      if (wanted && toDisplayStatus(o.status) !== wanted) return false;
      if (!q) return true;
      const inVendor = o.items.some((i) =>
        i.vendorName?.toLowerCase().includes(q),
      );
      const inItem = o.items.some((i) =>
        i.itemName.toLowerCase().includes(q),
      );
      return inVendor || inItem;
    });
  }, [visibleOrders, activeFilter, search]);

  return (
    <div className="mx-[35px] my-6 overflow-hidden rounded-[10px]">
      <HistoryHeader
        count={filtered.length}
        activeFilter={activeFilter}
        onFilterChange={setActiveFilter}
        search={search}
        onSearchChange={setSearch}
      />

      <div className="flex flex-col bg-white">
        <div className="flex h-[50px] items-center gap-[20px] border-b border-[rgba(154,149,139,0.25)] px-[25px] text-[16px] font-medium leading-[1.5] text-off-black">
          <p className="w-[160px] shrink-0">Order #</p>
          <div className="w-[85px] shrink-0" aria-hidden />
          <div className="flex shrink-0 items-center gap-[75px]">
            <p className="w-[65px]">Status</p>
            <p className="w-[190px]">Products</p>
            <p className="w-[100px] text-center">Delivery</p>
            <p className="w-[100px] text-center">Created</p>
            <p className="w-[100px] text-center">Total</p>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-gray-tan">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-sm text-gray-tan">
            No orders match this filter.
          </div>
        ) : (
          filtered.map((order, idx) => (
            <OrderRow
              key={order.id}
              order={order}
              isLast={idx === filtered.length - 1}
              vendorContacts={vendorContacts}
              onView={onViewOrder}
            />
          ))
        )}
      </div>
    </div>
  );
}
