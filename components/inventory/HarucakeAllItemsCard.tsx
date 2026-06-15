"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { InventoryItem } from "@/lib/types";
import { dispatchInventoryRefresh } from "@/lib/inventoryEvents";

type StockFilter = "all" | "low" | "high";

type QuantityDraft = {
  inStock: string; // in purchase units (bags, bottles, etc.)
};

interface HarucakeAllItemsCardProps {
  items: InventoryItem[];
  loading: boolean;
  lastUpdatedAt: Date | null;
  productImages?: Record<string, string>;
  /** Renders the per-row remaining quantity (e.g. "12 bags"). */
  formatRemaining: (item: InventoryItem) => string;
  isEditMode?: boolean;
  /** Increment to trigger a bulk save from the page header. */
  saveToken?: number;
  onExitEditMode?: () => void;
  onSavingChange?: (saving: boolean) => void;
  onSaveError?: (message: string | null) => void;
}

/* Shared grid template — keep header + rows aligned. */
const GRID_COLS =
  "grid-cols-[minmax(280px,1fr)_146px_minmax(140px,200px)_minmax(100px,160px)_16px]";

function SearchIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1" />
      <path
        d="m8 8 2.5 2.5"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="m6 8 4 4 4-4"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ListViewIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function GridViewIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 19 19"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="2" y="2" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11" y="2" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="2" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
      <rect x="11" y="11" width="6" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

function TrashIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M2.5 4h11M6 4V2.5h4V4M5 4l.5 9a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1L11 4"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function formatLastUpdated(date: Date): string {
  const datePart = date.toLocaleDateString("en-US", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
  });
  const timePart = date
    .toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })
    .replace(/\s/g, "");
  return `Last updated ${datePart} ${timePart}`;
}

function StockLevelBar({ item }: { item: InventoryItem }) {
  const isLow = item.stockLevel === "Low";
  const fill = Math.min(100, Math.max(0, item.stockPercent));
  return (
    <div className="flex w-full flex-col items-center gap-[10px]">
      <p
        className={`text-[16px] font-medium leading-[1.5] tracking-[-0.176px] ${
          isLow ? "text-off-black" : "text-off-black"
        }`}
      >
        {item.stockLevel}
      </p>
      <div className="relative h-[9px] w-full overflow-hidden rounded-[12px] bg-tan">
        <div
          className={`h-full rounded-[12px] transition-all ${
            isLow ? "bg-blue" : "bg-dark-green"
          }`}
          style={{ width: `${fill}%` }}
        />
      </div>
    </div>
  );
}

function packSize(item: InventoryItem): number {
  return item.purchaseUnitSize && item.purchaseUnitSize > 0 ? item.purchaseUnitSize : 1;
}

function draftFromItem(item: InventoryItem): QuantityDraft {
  const inStock = item.qtyBalance / packSize(item);
  return { inStock: String(parseFloat(inStock.toFixed(2))) };
}

function parseDraft(draft: QuantityDraft, item: InventoryItem): { ok: true; qtyBalance: number } | { ok: false } {
  const inStock = Number(draft.inStock);
  if (Number.isNaN(inStock) || !Number.isFinite(inStock) || inStock < 0) return { ok: false };
  return { ok: true, qtyBalance: Math.round(inStock * packSize(item) * 1000) / 1000 };
}

function QtyInput({
  value,
  onChange,
  emphasize = false,
  ariaLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  emphasize?: boolean;
  ariaLabel: string;
}) {
  return (
    <input
      type="number"
      min={0}
      step="any"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={ariaLabel}
      className={`w-full min-w-[56px] rounded-[6px] border border-[rgba(154,149,139,0.35)] bg-white px-2 py-1 text-[16px] font-medium tabular-nums outline-none focus:border-gray-tan ${
        emphasize ? "text-off-black" : "text-gray-tan"
      }`}
    />
  );
}

function LineItemRow({
  item,
  remaining,
  isEditMode,
  draft,
  onDraftChange,
  rowError,
  onDelete,
  isDeleting,
  deleteError,
}: {
  item: InventoryItem;
  remaining: string;
  isEditMode: boolean;
  draft: QuantityDraft;
  onDraftChange: (patch: Partial<QuantityDraft>) => void;
  rowError?: string;
  onDelete: () => void;
  isDeleting?: boolean;
  deleteError?: string;
}) {
  const parsed = isEditMode ? parseDraft(draft, item) : null;
  const previewItem: InventoryItem = (() => {
    if (!parsed?.ok) return item;
    const stockPercent =
      item.qtyIn > 0
        ? Math.min(100, Math.max(0, Math.round((parsed.qtyBalance / item.qtyIn) * 100)))
        : 0;
    const stockLevel: InventoryItem["stockLevel"] =
      stockPercent < 25 ? "Low" : stockPercent < 75 ? "Okay" : "High";
    return {
      ...item,
      qtyBalance: parsed.qtyBalance,
      quantityRemaining: parsed.qtyBalance,
      stockPercent,
      stockLevel,
    };
  })();

  return (
    <div
      className={`grid ${GRID_COLS} items-center gap-x-5 border-t border-[rgba(154,149,139,0.25)] px-[20px] py-[15px] ${
        isEditMode ? "bg-[#FFFCED]" : "bg-white"
      }`}
    >
      <div className="flex min-w-0 flex-col">
        <p className="text-[20px] font-medium leading-[1.5] text-off-black">{item.productName}</p>
        {rowError && <p className="mt-1 text-xs text-red-600">{rowError}</p>}
        {deleteError && <p className="mt-1 text-xs text-red-600">{deleteError}</p>}
      </div>

      <StockLevelBar item={previewItem} />

      {isEditMode ? (
        <div className="flex items-center gap-[6px]">
          <QtyInput
            value={draft.inStock}
            onChange={(v) => onDraftChange({ inStock: v })}
            emphasize
            ariaLabel={`In stock for ${item.productName}`}
          />
          <span className="shrink-0 text-[12px] text-gray-tan">
            {item.purchaseUnit ?? item.unit ?? ""}
          </span>
        </div>
      ) : (
        <p className="text-[16px] font-medium tracking-[-0.176px] text-off-black">
          {remaining}
        </p>
      )}
      <p className="truncate text-[16px] font-medium tracking-[-0.176px] text-gray-tan">
        {item.skuId || "—"}
      </p>
      <button
        type="button"
        onClick={onDelete}
        disabled={isDeleting}
        aria-label={`Delete ${item.productName}`}
        className="flex size-[16px] items-center justify-center text-gray-tan transition-colors hover:text-red-600 disabled:opacity-40"
      >
        <TrashIcon className="size-[16px]" />
      </button>
    </div>
  );
}

export default function HarucakeAllItemsCard({
  items,
  loading,
  lastUpdatedAt,
  productImages,
  formatRemaining,
  isEditMode = false,
  saveToken = 0,
  onExitEditMode,
  onSavingChange,
  onSaveError,
}: HarucakeAllItemsCardProps) {
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"list" | "grid">("list");
  const [filter, setFilter] = useState<StockFilter>("all");
  const [drafts, setDrafts] = useState<Record<string, QuantityDraft>>({});
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [deleting, setDeleting] = useState<Set<string>>(new Set());
  const [deleteErrors, setDeleteErrors] = useState<Record<string, string>>({});

  const handleDelete = useCallback(async (id: string, name: string) => {
    if (!window.confirm(`Delete "${name}"? This cannot be undone.`)) return;
    setDeleting((prev) => new Set(prev).add(id));
    setDeleteErrors((prev) => { const next = { ...prev }; delete next[id]; return next; });
    try {
      const res = await fetch(`/api/inventory/items/${id}`, { method: "DELETE" });
      const payload = await res.json().catch(() => null) as { error?: string } | null;
      if (!res.ok) {
        setDeleteErrors((prev) => ({ ...prev, [id]: payload?.error ?? "Delete failed" }));
      } else {
        dispatchInventoryRefresh();
      }
    } catch {
      setDeleteErrors((prev) => ({ ...prev, [id]: "Delete failed" }));
    } finally {
      setDeleting((prev) => { const next = new Set(prev); next.delete(id); return next; });
    }
  }, []);

  useEffect(() => {
    if (!isEditMode) {
      setDrafts({});
      setRowErrors({});
      return;
    }
    setDrafts((prev) => {
      if (Object.keys(prev).length > 0) return prev;
      return Object.fromEntries(items.map((i) => [i.id, draftFromItem(i)]));
    });
    setRowErrors({});
    onSaveError?.(null);
  }, [isEditMode, items, onSaveError]);

  const updateDraft = useCallback((id: string, patch: Partial<QuantityDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...prev[id], ...patch },
    }));
    setRowErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const saveAll = useCallback(async () => {
    onSaveError?.(null);
    const errors: Record<string, string> = {};
    const updates: Array<{ id: string; qtyBalance: number }> = [];

    for (const item of items) {
      const draft = drafts[item.id] ?? draftFromItem(item);
      const parsed = parseDraft(draft, item);
      if (!parsed.ok) {
        errors[item.id] = "Enter a valid non-negative number.";
        continue;
      }
      if (Math.abs(parsed.qtyBalance - item.qtyBalance) > 0.0001) {
        updates.push({ id: item.id, qtyBalance: parsed.qtyBalance });
      }
    }

    if (Object.keys(errors).length > 0) {
      setRowErrors(errors);
      onSaveError?.("Fix invalid quantities before saving.");
      return false;
    }

    if (updates.length === 0) {
      onExitEditMode?.();
      return true;
    }

    onSavingChange?.(true);
    try {
      const results = await Promise.all(
        updates.map(async (u) => {
          const res = await fetch(`/api/inventory/items/${u.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ qtyBalance: u.qtyBalance }),
          });
          if (!res.ok) {
            const payload = (await res.json().catch(() => null)) as { error?: string } | null;
            return { id: u.id, error: payload?.error ?? "Save failed" };
          }
          return { id: u.id, error: null };
        }),
      );

      const failed = results.filter((r) => r.error);
      if (failed.length > 0) {
        const errMap: Record<string, string> = {};
        for (const f of failed) {
          if (f.error) errMap[f.id] = f.error;
        }
        setRowErrors(errMap);
        onSaveError?.(failed[0].error ?? "Some items could not be saved.");
        return false;
      }

      dispatchInventoryRefresh();
      onExitEditMode?.();
      return true;
    } finally {
      onSavingChange?.(false);
    }
  }, [items, drafts, onExitEditMode, onSaveError, onSavingChange]);

  useEffect(() => {
    if (saveToken === 0) return;
    void saveAll();
  }, [saveToken, saveAll]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const matchesSearch = q === "" || item.productName.toLowerCase().includes(q);
      const matchesFilter =
        filter === "all" ||
        (filter === "low" && item.stockLevel === "Low") ||
        (filter === "high" && item.stockLevel === "High");
      return matchesSearch && matchesFilter;
    });
  }, [items, search, filter]);

  return (
    <section className="flex w-full flex-col gap-[8px] rounded-[10px] bg-white p-[35px]">
      <header className="flex items-end justify-between gap-4 border-b border-[rgba(154,149,139,0.25)] px-[20px] pb-[20px]">
        <div className="flex flex-col gap-[10px]">
          <h2 className="text-[30px] font-semibold leading-[1.11] text-off-black">
            All Items
          </h2>
          <p className="text-[16px] leading-[1.5] text-gray-tan">
            {lastUpdatedAt ? formatLastUpdated(lastUpdatedAt) : "Last updated —"}
          </p>
        </div>

        <div className="flex items-center gap-[10px]">
          <label className="flex h-[35px] w-[250px] items-center gap-[10px] rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px] py-[5px]">
            <SearchIcon className="size-[12px] text-gray-tan" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item by name"
              className="w-full bg-transparent text-[16px] tracking-[-0.176px] text-off-black placeholder:text-gray-tan focus:outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => setView("list")}
            aria-label="List view"
            aria-pressed={view === "list"}
            className={`flex size-[35px] items-center justify-center rounded-[10px] border transition-colors ${
              view === "list"
                ? "border-blue bg-blue-25 text-off-black"
                : "border-[rgba(149,143,132,0.35)] bg-white text-gray-tan hover:text-off-black"
            }`}
          >
            <ListViewIcon className="size-[24px]" />
          </button>
          <button
            type="button"
            onClick={() => setView("grid")}
            aria-label="Grid view"
            aria-pressed={view === "grid"}
            className={`flex h-[35px] w-[35px] items-center justify-center rounded-[10px] border transition-colors ${
              view === "grid"
                ? "border-blue bg-blue-25 text-off-black"
                : "border-[rgba(149,143,132,0.35)] bg-white text-gray-tan hover:text-off-black"
            }`}
          >
            <GridViewIcon className="size-[19px]" />
          </button>

          <div className="relative flex h-[35px] items-center gap-[20px] rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px] py-[5px]">
            <p className="whitespace-nowrap text-[16px] tracking-[-0.176px]">
              <span className="text-gray-tan">{`Show: `}</span>
              <span className="font-medium text-off-black">
                {filter === "all" ? "All" : filter === "low" ? "Low" : "High"}
              </span>
            </p>
            <ChevronDownIcon className="size-[20px] text-gray-tan" />
            <select
              value={filter}
              onChange={(e) => setFilter(e.target.value as StockFilter)}
              aria-label="Filter items"
              className="absolute inset-0 cursor-pointer opacity-0"
            >
              <option value="all">All</option>
              <option value="low">Low</option>
              <option value="high">High</option>
            </select>
          </div>
        </div>
      </header>

      <div
        className={`grid ${GRID_COLS} h-[50px] items-center gap-x-5 px-[20px] text-[16px] font-medium leading-[1.5] text-off-black`}
      >
        <span>Product Name</span>
        <span className="text-center">Stock Level</span>
        <span>In Stock</span>
        <span>SKU ID</span>
        <span />
      </div>

      <div className="flex flex-col rounded-[2px] border border-[rgba(154,149,139,0.25)]">
        {loading ? (
          <div className="px-5 py-10 text-center text-sm text-gray-tan">Loading…</div>
        ) : filtered.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-gray-tan">
            {items.length === 0
              ? "Not tracking any ingredients right now."
              : "No matching items."}
          </div>
        ) : view === "list" ? (
          filtered.map((item) => (
            <LineItemRow
              key={item.id}
              item={item}
              remaining={formatRemaining(item)}
              isEditMode={isEditMode}
              draft={drafts[item.id] ?? draftFromItem(item)}
              onDraftChange={(patch) => updateDraft(item.id, patch)}
              rowError={rowErrors[item.id]}
              onDelete={() => void handleDelete(item.id, item.productName)}
              isDeleting={deleting.has(item.id)}
              deleteError={deleteErrors[item.id]}
            />
          ))
        ) : isEditMode ? (
          <div className="px-5 py-10 text-center text-sm text-gray-tan">
            Switch to list view to edit quantities.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-[12px] border border-[rgba(154,149,139,0.25)] p-4"
              >
                <div className="flex items-center gap-3">
                  <div>
                    <p className="text-[18px] font-medium text-off-black">
                      {item.productName}
                    </p>
                    <p className="text-sm text-gray-tan">
                      {formatRemaining(item)} remaining
                    </p>
                  </div>
                </div>
                <StockLevelBar item={item} />
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
