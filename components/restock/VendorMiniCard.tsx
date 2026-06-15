"use client";

import type { VendorRecord } from "@/lib/vendorPortal";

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

function formatPrice(n: number): string {
  if (Number.isFinite(n) && n > 0) return `$${n.toFixed(2)}`;
  return "—";
}

function MailIcon() {
  return (
    <svg className="size-3 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M4 6h16v12H4V6Zm0 0 8 6 8-6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg className="size-3 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M3 12h18M12 3a15 15 0 000 18M12 3a15 15 0 010 18"
        stroke="currentColor"
        strokeWidth="1.5"
      />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <svg className="size-3 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface VendorMiniCardProps {
  vendor: VendorRecord;
}

export default function VendorMiniCard({ vendor }: VendorMiniCardProps) {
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
  const displayProducts = sortedProducts.slice(0, 2);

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

  const urgency = isUrgent
    ? "bg-[rgba(197,58,58,0.1)] text-[#c53a3a]"
    : "bg-yellow-tan text-green";

  const orderText =
    isUrgent && dLeft !== null
      ? `${dLeft} day${dLeft === 1 ? "" : "s"} left to order`
      : formatOrderBy(nextOrder);

  return (
    <article className="flex w-full flex-col items-center gap-4 rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white px-6 py-5 shadow-[0px_1px_10px_rgba(44,43,42,0.05)]">
      <header className="flex w-full flex-col gap-2.5">
        <p className="text-2xl font-medium text-off-black">{vendor.name}</p>
        <div className="flex flex-col gap-1 text-[12px] font-medium tracking-[-0.132px] text-gray-tan">
          {vendor.contactMethod === "email" && emailLine && (
            <div className="flex items-center gap-1.5">
              <MailIcon />
              <span className="min-w-0 break-all">{emailLine}</span>
            </div>
          )}
          {vendor.contactMethod === "website" && webLine && (
            <div className="flex items-center gap-1.5">
              <GlobeIcon />
              <span className="min-w-0 break-all">{webLine}</span>
            </div>
          )}
          {vendor.contactMethod === "phone" && (
            <div className="flex items-center gap-1.5">
              <PhoneIcon />
              <span>{vendor.contactValue}</span>
            </div>
          )}
          {vendor.contactMethod === "email" && webLine && (
            <div className="flex items-center gap-1.5">
              <GlobeIcon />
              <span className="min-w-0 break-all">{webLine}</span>
            </div>
          )}
        </div>
        <p className="text-[12px] font-medium tracking-[-0.132px]">
          <span className="text-off-black">{orderDaysAbbrev(vendor)}</span>
          <span className="text-gray-tan"> Order days</span>
        </p>
      </header>

      <div className="flex w-full flex-col gap-5 font-medium">
        <div className="flex flex-col gap-1.5 rounded-[10px] border border-[rgba(154,149,139,0.25)] px-[15px] py-2.5 leading-normal">
          {displayProducts.map((p, idx) => (
            <div key={p.itemId} className="flex w-full items-center justify-between gap-2.5">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="shrink-0 text-[12px] text-gray-tan">{idx + 1}</span>
                <span className="min-w-0 truncate text-sm text-off-black">{p.productName}</span>
              </div>
              <span className="shrink-0 text-[12px] text-dark-green">{formatPrice(p.pricePerUnit)}</span>
            </div>
          ))}
          {displayProducts.length === 0 && (
            <p className="text-center text-xs text-gray-tan">No products linked</p>
          )}
        </div>

        <div className="flex justify-center gap-4 whitespace-nowrap text-base tracking-[-0.176px] text-off-black">
          <p>
            <span className="leading-normal">{vendor.leadTimeDays}d</span>
            <span className="leading-normal text-gray-tan"> lead</span>
          </p>
          <p>
            <span className="leading-normal">{vendor.responseTimeHours}h</span>
            <span className="leading-normal text-gray-tan"> response</span>
          </p>
        </div>
      </div>

      <div className={`rounded-[10px] px-2.5 py-1.5 text-sm font-medium tracking-[-0.154px] ${urgency}`}>
        {orderText}
      </div>
    </article>
  );
}
