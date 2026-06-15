"use client";

interface InventoryTopNavProps {
  onAddStock: () => void;
  isEditing?: boolean;
  onEditInventory?: () => void;
  onCancelEdit?: () => void;
  onSaveEdit?: () => void;
  saveDisabled?: boolean;
  isSaving?: boolean;
}

export default function InventoryTopNav({
  onAddStock,
  isEditing = false,
  onEditInventory,
  onCancelEdit,
  onSaveEdit,
  saveDisabled = false,
  isSaving = false,
}: InventoryTopNavProps) {
  return (
    <header className="flex shrink-0 items-center justify-between border-b border-[rgba(154,149,139,0.25)] bg-white p-[25px]">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-[5px] text-[15px] font-medium leading-[1.11]"
      >
        <span className="text-off-black">Inventory</span>
        {isEditing && (
          <span className="text-[13px] font-normal text-gray-tan">— editing quantities</span>
        )}
      </nav>
      <div className="flex items-center gap-[10px]">
        {isEditing ? (
          <>
            <button
              type="button"
              onClick={onCancelEdit}
              disabled={isSaving}
              className="inline-flex items-center justify-center rounded-[10px] border border-[rgba(154,149,139,0.35)] bg-white px-[15px] py-2.5 text-[15px] font-medium leading-[1.11] text-off-black transition-opacity hover:bg-off-white disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onSaveEdit}
              disabled={saveDisabled || isSaving}
              className="inline-flex items-center justify-center rounded-[10px] bg-dark-green px-[15px] py-2.5 text-[15px] font-medium leading-[1.11] text-yellow-tan transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {isSaving ? "Saving…" : "Save changes"}
            </button>
          </>
        ) : (
          <>
            {onEditInventory && (
              <button
                type="button"
                onClick={onEditInventory}
                className="inline-flex items-center justify-center rounded-[10px] border border-[rgba(154,149,139,0.35)] bg-white px-[15px] py-2.5 text-[15px] font-medium leading-[1.11] text-off-black transition-opacity hover:bg-off-white"
              >
                Edit inventory
              </button>
            )}
            <button
              type="button"
              onClick={onAddStock}
              className="inline-flex items-center justify-center rounded-[10px] bg-dark-green px-[15px] py-2.5 text-[15px] font-medium leading-[1.11] text-yellow-tan transition-opacity hover:opacity-90"
            >
              Add Stock
            </button>
          </>
        )}
      </div>
    </header>
  );
}
