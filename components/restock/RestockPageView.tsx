"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import VendorMiniCard from "./VendorMiniCard";
import { supabase } from "@/lib/supabase";
import {
  compareVendorsByUrgency,
  fetchVendorsWithProducts,
  normalizeProductName,
  type VendorRecord,
} from "@/lib/vendorPortal";
import type { SuggestedVendorOrderPayload } from "@/lib/suggestedOrders";

function SearchIcon() {
  return (
    <svg className="size-3 shrink-0 text-[#958f84]" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="11" cy="11" r="7" stroke="currentColor" strokeWidth="2" />
      <path d="M20 20l-4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

const VENDOR_DIRECTORY_PAGE_SIZE = 4;

function ChevronPagination({
  dir,
  disabled,
  onClick,
}: {
  dir: "prev" | "next";
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`flex items-center justify-center rounded-full p-1.5 transition-opacity ${
        disabled ? "cursor-not-allowed opacity-50" : "hover:opacity-80"
      } ${dir === "next" ? "bg-gray-tan text-white" : "bg-[rgba(154,149,139,0.25)] text-off-black"}`}
      aria-label={dir === "next" ? "Next page" : "Previous page"}
    >
      <svg
        className={`size-5 ${dir === "prev" ? "rotate-180" : ""}`}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden
      >
        <path
          d="m9 6 6 6-6 6"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function formatOrderPrice(value: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}


export default function RestockPageView() {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggestedOrders, setSuggestedOrders] = useState<SuggestedVendorOrderPayload[]>([]);
  const [allVendors, setAllVendors] = useState<VendorRecord[]>([]);
  const [vendorDirectorySearch, setVendorDirectorySearch] = useState("");
  const [vendorDirectoryPage, setVendorDirectoryPage] = useState(0);

  const load = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [suggestedRes, vendors] = await Promise.all([
        fetch("/api/ordering/suggested"),
        fetchVendorsWithProducts(supabase).catch(() => [] as VendorRecord[]),
      ]);
      const body = await suggestedRes.json().catch(() => ({})) as { orders?: SuggestedVendorOrderPayload[]; error?: string };
      if (!suggestedRes.ok) throw new Error(body.error ?? "Failed to load suggested orders");
      setSuggestedOrders(body.orders ?? []);
      setAllVendors(vendors);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load restock data");
      setSuggestedOrders([]);
      setAllVendors([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredDirectoryVendors = useMemo(() => {
    const q = normalizeProductName(vendorDirectorySearch);
    const filtered = allVendors.filter((v) => {
      if (!q) return true;
      return (
        normalizeProductName(v.name).includes(q) ||
        v.products.some((p) => normalizeProductName(p.productName).includes(q))
      );
    });
    return [...filtered].sort(compareVendorsByUrgency);
  }, [allVendors, vendorDirectorySearch]);

  const vendorDirectoryPageCount = Math.max(
    1,
    Math.ceil(filteredDirectoryVendors.length / VENDOR_DIRECTORY_PAGE_SIZE),
  );
  const vendorDirectorySafePage = Math.min(vendorDirectoryPage, vendorDirectoryPageCount - 1);
  const vendorDirectorySlice = useMemo(() => {
    const start = vendorDirectorySafePage * VENDOR_DIRECTORY_PAGE_SIZE;
    return filteredDirectoryVendors.slice(start, start + VENDOR_DIRECTORY_PAGE_SIZE);
  }, [filteredDirectoryVendors, vendorDirectorySafePage]);

  useEffect(() => {
    setVendorDirectoryPage(0);
  }, [vendorDirectorySearch]);

  useEffect(() => {
    if (vendorDirectoryPage > vendorDirectoryPageCount - 1) {
      setVendorDirectoryPage(Math.max(0, vendorDirectoryPageCount - 1));
    }
  }, [vendorDirectoryPage, vendorDirectoryPageCount]);

  const vendorDirectoryShowingFrom =
    filteredDirectoryVendors.length === 0 ? 0 : vendorDirectorySafePage * VENDOR_DIRECTORY_PAGE_SIZE + 1;
  const vendorDirectoryShowingTo =
    filteredDirectoryVendors.length === 0
      ? 0
      : Math.min((vendorDirectorySafePage + 1) * VENDOR_DIRECTORY_PAGE_SIZE, filteredDirectoryVendors.length);

  // Pick the most urgent vendor order: earliest orderByDate wins; no date goes last.
  const featuredOrder = useMemo(() => {
    if (suggestedOrders.length === 0) return null;
    return [...suggestedOrders].sort((a, b) => {
      if (a.orderByDate && b.orderByDate) return a.orderByDate.localeCompare(b.orderByDate);
      if (a.orderByDate) return -1;
      if (b.orderByDate) return 1;
      return a.vendorName.localeCompare(b.vendorName);
    })[0];
  }, [suggestedOrders]);

  const projectedOrderTotal = useMemo(
    () => (featuredOrder?.lines ?? []).reduce((sum, l) => sum + l.qty * l.pricePerUnit, 0),
    [featuredOrder],
  );

  const hasOrder = !loading && !error && featuredOrder !== null;

  function handleApproveOrder() {
    if (!featuredOrder) return;
    sessionStorage.setItem("restockApprovedOrder", JSON.stringify(featuredOrder));
    router.push("/ordering");
  }

  return (
    <div className="bg-off-white px-8 pb-16 pt-10">
      <section className="mx-auto flex max-w-[1252px] flex-col gap-5">
        {/* Section header */}
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-gray-tan">It&apos;s time to reorder!</p>
          <a href="/ordering" className="text-sm font-medium text-gray-tan underline">
            See all orders
          </a>
        </div>

        {/* Panels row */}
        <div className="flex w-full flex-col gap-[34px] items-start lg:flex-row">
          {/* Your Next Restock */}
          <div className="flex w-full flex-col gap-5 rounded-[10px] bg-white p-[35px] min-h-[380px] lg:w-[55%] lg:shrink-0 lg:h-[380px] lg:min-h-0">
            {/* Panel header */}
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

            {/* Body */}
            <div className="flex flex-col flex-1 overflow-hidden">
              {loading && (
                <p className="text-sm font-medium text-gray-tan">Loading suggested order…</p>
              )}
              {error && !loading && (
                <p className="text-sm font-medium text-off-black" role="alert">
                  {error}
                </p>
              )}
              {hasOrder && featuredOrder && (
                <div className="flex flex-col rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white pt-[25px] pb-[15px] px-[25px] gap-[10px] overflow-y-auto">
                  {/* Vendor header */}
                  <div className="flex items-start justify-between shrink-0">
                    <div className="flex items-center gap-[15px]">
                      <div className="flex shrink-0 items-center rounded-[2px] bg-green p-[2px]">
                        <svg className="size-[10px]" viewBox="0 0 10 10" fill="none" aria-hidden>
                          <path d="M1.5 5 4 7.5 8.5 2.5" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      </div>
                      <p className="text-[20px] font-semibold text-off-black leading-[1.11]">
                        {featuredOrder.vendorName}
                      </p>
                    </div>
                    <div className="flex items-center gap-[5px] rounded-[5px] bg-off-white px-[10px] py-[5px] shrink-0">
                      <span className="text-[12px] font-medium text-off-black tabular-nums">
                        {formatOrderPrice(projectedOrderTotal)}
                      </span>
                      <span className="text-[12px] text-gray-tan">total</span>
                    </div>
                  </div>

                  {/* Line items */}
                  <div className="flex flex-col gap-[10px] py-[5px]">
                    {featuredOrder.lines.map((line) => (
                      <div key={line.itemId} className="flex items-center justify-between">
                        <div className="flex items-center gap-[15px] pr-[10px]">
                          <p className="text-sm font-medium text-off-black">{line.productName}</p>
                          <div className="flex items-center rounded-[5px] bg-off-white px-[10px] py-[5px]">
                            <span className="text-[12px] font-medium text-off-black">
                              ${line.pricePerUnit.toFixed(2)}
                            </span>
                            <span className="text-[12px] text-gray-tan">/{line.unitLabel}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-[15px] shrink-0">
                          <div className="flex items-center gap-[5px] rounded-[5px] border border-tan pl-[10px] pr-[5px] py-[5px]">
                            <span className="text-[12px] font-medium text-off-black tabular-nums">
                              {line.qty}
                            </span>
                            <span className="text-[12px] text-gray-tan">{line.unitLabel}</span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Footer */}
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
                    <span>{featuredOrder?.lines.length ?? 0}</span>
                    <span className="text-gray-tan"> {(featuredOrder?.lines.length ?? 0) === 1 ? "ingredient" : "ingredients"}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleApproveOrder}
                  className="flex items-center justify-center rounded-[10px] bg-green px-[15px] py-[10px] text-sm font-medium text-off-white transition-colors hover:bg-dark-green"
                >
                  Approve order
                </button>
              </div>
            )}
          </div>

          {/* Pricing Comparison */}
          <div className="flex w-full flex-col gap-[25px] rounded-[10px] bg-white p-[35px] lg:flex-1 lg:min-w-0">
            <div className="border-b border-[rgba(154,149,139,0.25)] pb-[15px] shrink-0">
              <h2 className="text-2xl font-bold text-off-black leading-none">Pricing Comparison</h2>
              <p className="mt-[8px] text-[13px] font-medium text-gray-tan">Coming soon</p>
            </div>
          </div>
        </div>
      </section>

      <section
        id="vendor-directory"
        className="mx-auto mt-14 flex max-w-[1252px] flex-col gap-5 scroll-mt-28"
      >
        {/* Section header */}
        <div className="flex items-center justify-between">
          <p className="text-sm font-medium text-gray-tan">Your vendors, all in one place</p>
          <a href="/vendors" className="text-sm font-medium text-gray-tan underline">
            See all vendors
          </a>
        </div>

        <div className="rounded-[10px] bg-white p-[35px]">
          <div className="border-b border-[rgba(154,149,139,0.25)] pb-5">
            <h2 className="text-2xl font-bold text-off-black leading-none">Vendors</h2>
            <div className="mt-[15px] flex flex-wrap items-end justify-between gap-6">
              {/* Search + filter */}
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="flex h-[35px] items-center gap-[10px] rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px] py-[5px]">
                  <SearchIcon />
                  <input
                    type="search"
                    value={vendorDirectorySearch}
                    onChange={(e) => setVendorDirectorySearch(e.target.value)}
                    placeholder="Search vendor by item or name"
                    className="min-w-[200px] flex-1 bg-transparent text-base font-normal text-off-black placeholder:text-[#958f84] outline-none"
                  />
                </label>
                <div className="flex h-[35px] cursor-pointer items-center gap-5 rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px] py-[5px]">
                  <span className="text-base text-[#958f84]">
                    Show: <span className="font-medium text-off-black">All</span>
                  </span>
                  <svg className="size-5 text-off-black" viewBox="0 0 24 24" fill="none" aria-hidden>
                    <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </div>
              </div>

              {/* Pagination */}
              <div className="flex items-center gap-[15px]">
                <p className="text-[12px] font-medium text-gray-tan">
                  {filteredDirectoryVendors.length === 0
                    ? "Showing 0 of 0"
                    : `Showing ${vendorDirectoryShowingFrom}–${vendorDirectoryShowingTo} of ${filteredDirectoryVendors.length}`}
                </p>
                <div className="flex items-center gap-[15px]">
                  <ChevronPagination
                    dir="prev"
                    disabled={vendorDirectorySafePage <= 0}
                    onClick={() => setVendorDirectoryPage((p) => Math.max(0, p - 1))}
                  />
                  <ChevronPagination
                    dir="next"
                    disabled={vendorDirectorySafePage >= vendorDirectoryPageCount - 1}
                    onClick={() =>
                      setVendorDirectoryPage((p) => Math.min(vendorDirectoryPageCount - 1, p + 1))
                    }
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-[33px] grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-[25px]">
            {loading && allVendors.length === 0 && (
              <p className="text-sm font-medium text-gray-tan">Loading vendors…</p>
            )}
            {!loading && filteredDirectoryVendors.length === 0 && (
              <p className="text-sm font-medium text-gray-tan">
                {allVendors.length === 0
                  ? "No vendors in your directory yet."
                  : vendorDirectorySearch.trim()
                    ? "No vendors match your search."
                    : "No vendors to show."}
              </p>
            )}
            {vendorDirectorySlice.map((v) => (
              <VendorMiniCard key={v.id} vendor={v} />
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
