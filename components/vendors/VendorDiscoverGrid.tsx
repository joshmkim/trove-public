"use client";

import { useState, useMemo } from "react";

export interface DiscoverVendorData {
  id: string;
  name: string;
  email?: string;
  website?: string;
  leadTimeDays: number;
  responseTimeHours: number;
  products: Array<{
    itemId: string;
    productName: string;
    pricePerUnit: number;
    unit: string;
  }>;
  category: string;
  orderDaysLabel: string;
  savingsLabel?: string;
}

const CATEGORIES = ["Dairy", "Shelf-stable", "Flavoring", "Beverage Core", "Fruit"];

function formatPrice(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "$0.00";
  return `$${n.toFixed(2)}`;
}

function MailIcon() {
  return (
    <svg className="size-[11px] shrink-0 text-gray-tan" fill="none" viewBox="0 0 12 12" aria-hidden>
      <rect x="1.5" y="2.5" width="9" height="7" rx="1" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.5 3.5 6 7l4.5-3.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function GlobeIcon() {
  return (
    <svg className="size-[11px] shrink-0 text-gray-tan" fill="none" viewBox="0 0 12 12" aria-hidden>
      <circle cx="6" cy="6" r="4.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M1.5 6h9M6 1.5c1.5 2 1.5 7 0 9M6 1.5c-1.5 2-1.5 7 0 9" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
  );
}

function VendorCard({ vendor }: { vendor: DiscoverVendorData }) {
  const displayProducts = vendor.products.slice(0, 4);

  return (
    <div className="flex flex-col gap-[14px] rounded-[10px] bg-white p-5 outline outline-1 outline-offset-[-1px] outline-stone-200 shadow-[0px_1px_8px_0px_rgba(44,43,42,0.05)]">

      {/* Name + contact */}
      <div className="flex flex-col gap-[5px]">
        <h3 className="text-[20px] font-semibold leading-[1.15] text-off-black">
          {vendor.name}
        </h3>
        {vendor.email && (
          <div className="flex items-center gap-[5px]">
            <MailIcon />
            <span className="text-[11px] font-medium text-gray-tan truncate">{vendor.email}</span>
          </div>
        )}
        {vendor.website && (
          <div className="flex items-center gap-[5px]">
            <GlobeIcon />
            <span className="text-[11px] font-medium text-gray-tan truncate">{vendor.website}</span>
          </div>
        )}
      </div>

      {/* Order days */}
      <div className="flex items-baseline gap-[5px]">
        <span className="text-[13px] font-semibold text-off-black">{vendor.orderDaysLabel}</span>
        <span className="text-[12px] text-gray-tan">Order days</span>
      </div>

      {/* Products */}
      <div className="flex flex-col gap-[7px] rounded-[8px] outline outline-1 outline-offset-[-1px] outline-stone-200 px-[12px] py-[10px]">
        {displayProducts.length === 0 ? (
          <p className="text-[11px] text-gray-tan">No products linked</p>
        ) : (
          displayProducts.map((p, idx) => (
            <div key={p.itemId} className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-[8px]">
                <span className="w-3 shrink-0 text-[11px] font-medium text-gray-tan">{idx + 1}</span>
                <span className="truncate text-[13px] font-medium text-off-black">{p.productName}</span>
              </div>
              <span className="shrink-0 text-[12px] font-medium text-gray-tan">
                {formatPrice(p.pricePerUnit)}
              </span>
            </div>
          ))
        )}
      </div>

      {/* Lead / response */}
      <div className="flex items-center gap-[14px] text-[13px] font-medium">
        <span>
          <span className="text-off-black">{vendor.leadTimeDays}d</span>
          <span className="text-gray-tan"> lead</span>
        </span>
        <span>
          <span className="text-off-black">{vendor.responseTimeHours}h</span>
          <span className="text-gray-tan"> response</span>
        </span>
      </div>

      {/* Savings badge */}
      {vendor.savingsLabel && (
        <button
          type="button"
          className="w-full rounded-[8px] bg-blue-25 py-[7px] text-[12px] font-medium text-dark-green transition-colors hover:bg-blue/20"
        >
          {vendor.savingsLabel}
        </button>
      )}
    </div>
  );
}

interface VendorDiscoverGridProps {
  vendors: DiscoverVendorData[];
  searchQuery: string;
}

export default function VendorDiscoverGrid({ vendors, searchQuery }: VendorDiscoverGridProps) {
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vendors.filter((v) => {
      const matchesCategory = !activeCategory || v.category === activeCategory;
      const matchesSearch =
        !q ||
        v.name.toLowerCase().includes(q) ||
        v.products.some((p) => p.productName.toLowerCase().includes(q));
      return matchesCategory && matchesSearch;
    });
  }, [vendors, activeCategory, searchQuery]);

  return (
    <div className="flex flex-col gap-[20px] px-[25px] py-[25px]">
      <h2 className="text-[24px] font-semibold text-off-black">Discover vendors</h2>

      {/* Category filter chips */}
      <div className="flex flex-wrap items-center gap-[8px]">
        {CATEGORIES.map((cat) => {
          const isActive = activeCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setActiveCategory(isActive ? null : cat)}
              className={`inline-flex items-center rounded-full px-[12px] py-[5px] text-[13px] font-medium transition-colors ${
                isActive
                  ? "bg-dark-green text-yellow-tan"
                  : "bg-off-white text-off-black hover:bg-tan/60"
              }`}
            >
              {cat}
            </button>
          );
        })}
      </div>

      {/* Card grid — 4 columns matching the reference */}
      {filtered.length === 0 ? (
        <p className="py-12 text-center text-sm text-gray-tan">No vendors match your filters.</p>
      ) : (
        <div className="grid grid-cols-1 gap-[16px] sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((vendor) => (
            <VendorCard key={vendor.id} vendor={vendor} />
          ))}
        </div>
      )}
    </div>
  );
}
