"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import InventoryTopNav from "@/components/inventory/InventoryTopNav";
import RunningLowCard from "@/components/inventory/RunningLowCard";
import HarucakeAllItemsCard from "@/components/inventory/HarucakeAllItemsCard";
import InvoicePopup from "@/components/invoice/InvoicePopup";
import { supabase } from "@/lib/supabase";
import {
  ingredientRowToInventoryItem,
  type InventoryItem,
  type IngredientRow,
} from "@/lib/types";
import { INVENTORY_REFRESH_EVENT, dispatchInventoryRefresh } from "@/lib/inventoryEvents";

const MANUAL_ENTRY_CATEGORIES = [
  "Dairy",
  "Dry Goods",
  "Produce",
  "Beverages",
  "Sweeteners",
  "Spices",
  "Other",
];

const POLL_INTERVAL_MS = 60 * 60 * 1000;

function formatRemaining(item: InventoryItem): string {
  if (item.purchaseUnit && item.purchaseUnitSize && item.purchaseUnitSize > 0) {
    const qty = item.quantityRemaining / item.purchaseUnitSize;
    const display = Number.isInteger(qty) ? qty.toString() : qty.toFixed(1);
    const unit = qty === 1 ? item.purchaseUnit : `${item.purchaseUnit}s`;
    return `${display} ${unit}`;
  }
  return `${item.quantityRemaining.toFixed(0)} ${item.unit ?? "units"}`;
}

function productImageUrl(item: InventoryItem): string | undefined {
  if (item.imageUrl) return item.imageUrl;
  return undefined;
}

interface AddStockModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: () => void;
  onInvoiceFile: (file: File) => void;
}

function AddStockModal({ open, onClose, onAdded, onInvoiceFile }: AddStockModalProps) {
  const [name, setName] = useState("");
  const [category, setCategory] = useState(MANUAL_ENTRY_CATEGORIES[0]);
  const [qty, setQty] = useState("");
  const [units, setUnits] = useState("");
  const [sku, setSku] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setName("");
      setCategory(MANUAL_ENTRY_CATEGORIES[0]);
      setQty("");
      setUnits("");
      setSku("");
      setError(null);
      setSaving(false);
      setIsDragging(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [open, onClose]);

  function handleFile(file: File) {
    onInvoiceFile(file);
    onClose();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedName = name.trim();
    const qtyNum = Number(qty);
    if (!trimmedName) {
      setError("Enter an item name.");
      return;
    }
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
      setError("Enter a valid quantity greater than 0.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/inventory/apply-invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [{ productName: trimmedName, qtyIn: qtyNum, skuId: sku.trim() }],
          invoice: { filename: "manual-add.pdf", fileSize: null },
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error ?? "Failed to update inventory.");
      }
      dispatchInventoryRefresh();
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  const inputClass =
    "w-full px-[15px] py-[10px] text-[14px] tracking-[0.14px] text-off-black placeholder:text-gray-tan border border-[rgba(154,149,139,0.25)] rounded-[10px] outline-none focus:border-gray-tan transition-colors bg-white";

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30" onClick={onClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-6">
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-[10px] shadow-xl w-full max-w-[440px] flex flex-col gap-[20px] p-[35px] max-h-[90vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between w-full">
            <h2 className="text-[24px] font-bold leading-none text-off-black">Add to inventory</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="size-4 text-off-black">
              <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 3l10 10M13 3L3 13" />
              </svg>
            </button>
          </div>
          <p className="text-[14px] font-medium text-gray-tan">Upload an invoice or enter manually</p>
          <div
            role="button"
            tabIndex={0}
            onClick={() => fileInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            onDragOver={(e) => { e.preventDefault(); setIsDragging(true); }}
            onDragLeave={(e) => { e.preventDefault(); setIsDragging(false); }}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const f = e.dataTransfer.files?.[0];
              if (f) handleFile(f);
            }}
            className={`flex flex-col items-center gap-[15px] w-full px-[30px] py-[20px] rounded-[20px] border-[1.25px] border-dashed border-[rgba(154,149,139,0.25)] cursor-pointer ${
              isDragging ? "bg-yellow-tan/40" : "bg-white"
            }`}
          >
            <span className="text-[16px] font-medium text-off-black">Upload Invoice</span>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) handleFile(f);
                e.target.value = "";
              }}
            />
          </div>
          <h3 className="text-[18px] font-medium text-off-black">Manual Entry</h3>
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Item Name" className={inputClass} />
          <select value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
            {MANUAL_ENTRY_CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <div className="flex gap-[10px]">
            <input type="number" min="0.01" step="any" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Quantity" className={`${inputClass} flex-1`} />
            <input type="text" value={units} onChange={(e) => setUnits(e.target.value)} placeholder="Units" className={`${inputClass} flex-1`} />
          </div>
          <input type="text" value={sku} onChange={(e) => setSku(e.target.value)} placeholder="SKU" className={inputClass} />
          {error && <p className="text-[13px] text-red-500">{error}</p>}
          <div className="flex gap-[10px] justify-center">
            <button type="button" onClick={onClose} disabled={saving} className="bg-off-white text-gray-tan rounded-[10px] px-[15px] py-[10px] text-[14px]">Cancel</button>
            <button type="submit" disabled={saving} className="bg-green text-off-white rounded-[10px] px-[15px] py-[10px] text-[14px]">
              {saving ? "Adding…" : "Add item"}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}

export default function InventoryPage() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [addStockOpen, setAddStockOpen] = useState(false);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [invoicePopupOpen, setInvoicePopupOpen] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [isEditMode, setIsEditMode] = useState(false);
  const [saveToken, setSaveToken] = useState(0);
  const [savingInventory, setSavingInventory] = useState(false);
  const [inventorySaveError, setInventorySaveError] = useState<string | null>(null);
  const syncingRef = useRef(false);

  const fetchIngredients = useCallback(async () => {
    const { data, error } = await supabase
      .from("ingredients")
      .select("*")
      .order("product_name", { ascending: true });

    if (error) {
      setLoadError(error.message);
      setItems([]);
    } else {
      setLoadError(null);
      setItems((data as IngredientRow[]).map(ingredientRowToInventoryItem));
    }
    setLoading(false);
  }, []);

  const runSync = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    try {
      await fetch("/api/clover/sync", { method: "POST" });
      await fetchIngredients();
      setLastSyncedAt(new Date());
    } finally {
      syncingRef.current = false;
    }
  }, [fetchIngredients]);

  useEffect(() => {
    void fetchIngredients();
    void runSync();

    const pollInterval = setInterval(() => void runSync(), POLL_INTERVAL_MS);
    const handleRefresh = () => void fetchIngredients();
    window.addEventListener(INVENTORY_REFRESH_EVENT, handleRefresh);

    const channel = supabase
      .channel("inventory-ingredients")
      .on("postgres_changes", { event: "*", schema: "public", table: "ingredients" }, () =>
        void fetchIngredients(),
      )
      .subscribe();

    return () => {
      clearInterval(pollInterval);
      window.removeEventListener(INVENTORY_REFRESH_EVENT, handleRefresh);
      void supabase.removeChannel(channel);
    };
  }, [fetchIngredients, runSync]);

  const sortedItems = useMemo(
    () => [...items].sort((a, b) => a.productName.localeCompare(b.productName)),
    [items],
  );

  const lowItems = useMemo(() => sortedItems.filter((item) => item.stockLevel === "Low" || item.stockPercent < 25), [sortedItems]);

  const productImages = useMemo(() => {
    const map: Record<string, string> = {};
    for (const item of items) {
      const url = productImageUrl(item);
      if (url) map[item.productName] = url;
    }
    return map;
  }, [items]);

  return (
    <div className="min-h-full bg-off-white">
      <AddStockModal
        open={addStockOpen}
        onClose={() => setAddStockOpen(false)}
        onAdded={fetchIngredients}
        onInvoiceFile={(file) => {
          setInvoiceFile(file);
          setInvoicePopupOpen(true);
        }}
      />
      <InvoicePopup
        open={invoicePopupOpen}
        onClose={() => {
          setInvoicePopupOpen(false);
          setInvoiceFile(null);
        }}
        file={invoiceFile}
      />
      <InventoryTopNav
        onAddStock={() => setAddStockOpen(true)}
        isEditing={isEditMode}
        onEditInventory={() => {
          if (loading || items.length === 0) return;
          setInventorySaveError(null);
          setIsEditMode(true);
        }}
        saveDisabled={loading || items.length === 0}
        onCancelEdit={() => {
          setInventorySaveError(null);
          setIsEditMode(false);
        }}
        onSaveEdit={() => setSaveToken((t) => t + 1)}
        isSaving={savingInventory}
      />
      <div className="flex flex-col gap-[8px] p-[35px]">
        {inventorySaveError && (
          <p className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
            {inventorySaveError}
          </p>
        )}
        {loadError && (
          <p className="rounded-[10px] border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
            {loadError}
          </p>
        )}
        {!loading && items.length === 0 && !loadError && (
          <p className="rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white px-4 py-6 text-sm text-gray-tan">
            No ingredients in inventory yet. Add stock with an invoice upload or manual entry, then sync sales from your POS.
          </p>
        )}
        <RunningLowCard items={lowItems} productImages={productImages} formatRemaining={formatRemaining} />
        <HarucakeAllItemsCard
          items={sortedItems}
          loading={loading}
          lastUpdatedAt={lastSyncedAt}
          productImages={productImages}
          formatRemaining={formatRemaining}
          isEditMode={isEditMode}
          saveToken={saveToken}
          onExitEditMode={() => setIsEditMode(false)}
          onSavingChange={setSavingInventory}
          onSaveError={setInventorySaveError}
        />
      </div>
    </div>
  );
}
