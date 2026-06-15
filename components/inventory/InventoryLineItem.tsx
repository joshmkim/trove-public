"use client";

import { useState } from "react";
import { InventoryItem } from "@/lib/types";
import { dispatchInventoryRefresh } from "@/lib/inventoryEvents";
import StockLevelBadge from "./StockLevelBadge";
import TrashIcon from "./TrashIcon";
import EditSaveIconButton from "./EditSaveIconButton";
import EditableNameField from "./EditableNameField";
import EditableQuantityField from "./EditableQuantityField";
import EditableSkuField from "./EditableSkuField";

interface InventoryLineItemProps {
  item: InventoryItem;
}

export default function InventoryLineItem({ item }: InventoryLineItemProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [editedName, setEditedName] = useState(item.productName);
  const [editedQtyIn, setEditedQtyIn] = useState(String(item.qtyIn));
  const [editedQtyOut, setEditedQtyOut] = useState(String(item.qtyOut));
  const [editedQtyBalance, setEditedQtyBalance] = useState(String(item.qtyBalance));
  const [editedSkuId, setEditedSkuId] = useState(item.skuId);

  const saveEdits = async () => {
    setValidationError(null);

    const qtyIn = Number(editedQtyIn);
    const qtyOut = Number(editedQtyOut);
    const qtyBalance = Number(editedQtyBalance);

    if (
      [qtyIn, qtyOut, qtyBalance].some(
        (value) => Number.isNaN(value) || !Number.isFinite(value)
      )
    ) {
      setValidationError("Quantities must be numeric values.");
      return;
    }

    setIsSaving(true);
    try {
      const response = await fetch(`/api/inventory/items/${item.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productName: editedName.trim(),
          qtyIn,
          qtyOut,
          qtyBalance,
          skuId: editedSkuId.trim() || null,
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as
          | { error?: string }
          | null;
        setValidationError(payload?.error ?? "Failed to save item.");
        return;
      }

      setIsEditing(false);
      setValidationError(null);
      dispatchInventoryRefresh();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <tr
      className={`border-t border-[rgba(154,149,139,0.25)] transition-colors ${
        isEditing
          ? "bg-[#FFFCED]"
          : "odd:bg-off-white even:bg-white hover:bg-yellow-tan/40"
      }`}
    >
      {/* Product Name */}
      <td className="py-[15px] pl-[20px] pr-[10px]">
        <div className="flex items-start gap-5">
          <div className="flex flex-col">
            <EditableNameField
              isEditing={isEditing}
              value={editedName}
              onChange={setEditedName}
              ariaLabel={`Edit name for ${item.productName}`}
            />
            <div className="flex gap-[2px] text-[16px] font-medium leading-[1.5] tracking-[-0.011em]">
              <span className="text-off-black">{item.quantityRemaining}</span>
              <span className="text-gray-tan"> remaining</span>
            </div>
            {validationError && (
              <span className="mt-1 text-xs text-red-600">{validationError}</span>
            )}
          </div>
        </div>
      </td>

      {/* Stock Level */}
      <td className="py-[15px] px-[10px]">
        <StockLevelBadge level={item.stockLevel} percent={item.stockPercent} />
      </td>

      {/* Qty In */}
      <td className={`py-[15px] text-[14px] text-gray-tan tabular-nums ${isEditing ? "px-2" : "px-[10px]"}`}>
        <EditableQuantityField
          isEditing={isEditing}
          value={editedQtyIn}
          onChange={setEditedQtyIn}
          ariaLabel={`Edit quantity in for ${item.productName}`}
        />
      </td>

      {/* Qty Out */}
      <td className={`py-[15px] text-[14px] text-gray-tan tabular-nums ${isEditing ? "px-2" : "px-[10px]"}`}>
        <EditableQuantityField
          isEditing={isEditing}
          value={editedQtyOut}
          onChange={setEditedQtyOut}
          ariaLabel={`Edit quantity out for ${item.productName}`}
        />
      </td>

      {/* Qty Balance */}
      <td className={`py-[15px] text-[14px] font-semibold text-off-black tabular-nums ${isEditing ? "px-2" : "px-[10px]"}`}>
        <EditableQuantityField
          isEditing={isEditing}
          value={editedQtyBalance}
          onChange={setEditedQtyBalance}
          ariaLabel={`Edit quantity balance for ${item.productName}`}
          emphasize
        />
      </td>

      {/* SKU ID */}
      <td className={`py-[15px] text-[14px] text-gray-tan ${isEditing ? "px-2" : "px-[10px]"}`}>
        <EditableSkuField
          isEditing={isEditing}
          value={editedSkuId}
          onChange={setEditedSkuId}
          ariaLabel={`Edit SKU for ${item.productName}`}
        />
      </td>

      {/* Actions */}
      <td className="py-[15px] pr-[20px]">
        <div className="flex items-center justify-center gap-[15px]">
          <EditSaveIconButton
            isEditing={isEditing}
            isSaving={isSaving}
            ariaLabel={isEditing ? `Save ${item.productName}` : `Edit ${item.productName}`}
            onClick={() => {
              if (isEditing) {
                void saveEdits();
                return;
              }
              setValidationError(null);
              setIsEditing(true);
            }}
          />
          <button
            type="button"
            className="text-gray-tan transition-colors hover:text-off-black"
            aria-label={`Delete ${item.productName}`}
          >
            <TrashIcon />
          </button>
        </div>
      </td>
    </tr>
  );
}
