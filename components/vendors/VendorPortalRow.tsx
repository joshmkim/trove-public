"use client";

import {
  WEEKDAY_PILLS,
  weekdayHighlights,
  type VendorRecord,
} from "@/lib/vendorPortal";

interface VendorPortalRowProps {
  vendor: VendorRecord;
  onSelect?: () => void;
}

function daysUntil(dateStr: string | null): number | null {
  if (!dateStr) return null;
  const d = new Date(dateStr + "T12:00:00");
  if (Number.isNaN(d.getTime())) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.ceil((d.getTime() - today.getTime()) / (24 * 3600 * 1000));
}

function formatOrderBy(dateStr: string | null): string {
  if (!dateStr) return "Order by TBD";
  const d = new Date(dateStr + "T12:00:00");
  if (Number.isNaN(d.getTime())) return "Order by TBD";
  return `Order by ${d.getMonth() + 1}/${d.getDate()}`;
}

function formatPrice(n: number): string {
  if (Number.isFinite(n) && n > 0) return `$${n.toFixed(2)}`;
  return "—";
}

function MailIcon() {
  return (
    <svg
      className="size-3 shrink-0 text-gray-tan"
      fill="none"
      viewBox="0 0 12 12"
      aria-hidden
    >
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

function GlobeIcon() {
  return (
    <svg
      className="size-3 shrink-0 text-gray-tan"
      fill="none"
      viewBox="0 0 12 12"
      aria-hidden
    >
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

function PhoneIcon() {
  return (
    <svg
      className="size-3 shrink-0 text-gray-tan"
      fill="none"
      viewBox="0 0 12 12"
      aria-hidden
    >
      <path
        d="M3.2 2.5h1.2l1 2.4-.8.5a5.2 5.2 0 0 0 2.4 2.4l.5-.8 2.4 1v1.2a.8.8 0 0 1-.8.8A8 8 0 0 1 2.4 3.3a.8.8 0 0 1 .8-.8Z"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ContactIcon({ method }: { method: VendorRecord["contactMethod"] }) {
  if (method === "email") return <MailIcon />;
  if (method === "website") return <GlobeIcon />;
  return <PhoneIcon />;
}

function contactDisplay(vendor: VendorRecord): string {
  if (vendor.contactMethod === "website") {
    return vendor.contactValue.replace(/^https?:\/\//, "");
  }
  return vendor.contactValue;
}

export default function VendorPortalRow({ vendor, onSelect }: VendorPortalRowProps) {
  const nextDates = vendor.products
    .map((p) => p.nextOrderDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const nextOrder = nextDates[0] ?? null;
  const dLeft = daysUntil(nextOrder);
  const isUrgent = dLeft !== null && dLeft >= 0 && dLeft <= 3;

  const sortedProducts = [...vendor.products].sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.productName.localeCompare(b.productName);
  });
  const displayProducts = sortedProducts.slice(0, 4);

  const highlights = weekdayHighlights(vendor);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="group flex w-full cursor-pointer items-start justify-between gap-6 border-b border-[rgba(154,149,139,0.25)] bg-white p-[25px] text-left transition-colors last:border-b-0 hover:bg-off-white focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-green"
      aria-label={`${vendor.name}, view details`}
    >
      <div className="flex w-[250px] shrink-0 flex-col gap-2.5">
        <h3 className="text-xl font-semibold leading-[1.11] text-off-black">
          {vendor.name}
        </h3>
        <div className="flex items-center gap-1.5">
          <ContactIcon method={vendor.contactMethod} />
          <span className="truncate text-xs font-medium tracking-[-0.132px] text-gray-tan">
            {contactDisplay(vendor)}
          </span>
        </div>
      </div>

      <div className="flex flex-1 items-center justify-end gap-[60px]">
        <div className="flex w-[210px] min-w-[210px] shrink-0 flex-col gap-2.5 rounded-[10px] border border-[rgba(154,149,139,0.25)] px-[15px] py-2.5">
          {displayProducts.length === 0 ? (
            <p className="text-xs text-gray-tan">No products linked</p>
          ) : (
            displayProducts.map((p, idx) => (
              <div
                key={p.itemId}
                className="flex w-full items-center justify-between gap-2.5"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="shrink-0 text-xs font-medium leading-[1.5] tracking-[-0.132px] text-gray-tan">
                    {idx + 1}
                  </span>
                  <span className="truncate text-[15px] font-medium leading-[normal] text-off-black">
                    {p.productName}
                  </span>
                </div>
                <span className="shrink-0 text-xs font-medium leading-[1.5] tracking-[-0.132px] text-gray-tan">
                  {formatPrice(p.pricePerUnit)}
                </span>
              </div>
            ))
          )}
        </div>

        <div
          className="grid w-[110px] shrink-0 grid-cols-5 gap-1.5"
          aria-label="Order days"
        >
          {WEEKDAY_PILLS.map((label, idx) => {
            const active = highlights[idx];
            return (
              <span
                key={label}
                className={`flex h-[18px] items-center justify-center rounded-[5px] text-center text-xs font-medium leading-[1.5] tracking-[-0.132px] ${
                  active
                    ? "bg-tan text-off-black"
                    : "bg-off-white text-gray-tan"
                }`}
              >
                {label}
              </span>
            );
          })}
        </div>

        <div className="flex w-[110px] shrink-0 flex-col gap-1.5 text-[15px] font-medium leading-[normal] text-off-black">
          <p>
            <span>{vendor.leadTimeDays}d</span>
            <span className="text-gray-tan"> lead</span>
          </p>
          <p>
            <span>{vendor.responseTimeHours}h</span>
            <span className="text-gray-tan"> response</span>
          </p>
        </div>

        <div className="flex w-[140px] shrink-0 items-center justify-center">
          <span
            className={`inline-flex items-center justify-center rounded-[10px] px-2.5 py-1 text-sm font-medium tracking-[-0.154px] ${
              isUrgent
                ? "bg-[rgba(197,58,58,0.1)] text-[#c53a3a]"
                : "bg-blue-25 text-dark-green"
            }`}
          >
            {isUrgent && dLeft !== null
              ? `${dLeft} day${dLeft === 1 ? "" : "s"} left to order`
              : formatOrderBy(nextOrder)}
          </span>
        </div>
      </div>
    </button>
  );
}
