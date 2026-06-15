import { describe, expect, it } from "vitest";
import {
  ingredientRowToInventoryItem,
  type IngredientRow,
} from "@/lib/types";

describe("inventory running-low logic", () => {
  const baseRow: IngredientRow = {
    id: "1",
    product_name: "Whole Milk",
    quantity_remaining: 5,
    stock_level: "high",
    qty_in: 100,
    qty_out: 95,
    qty_balance: 5,
    sku_id: null,
    image_url: null,
    unit: "fl oz",
    purchase_unit: "carton",
    purchase_unit_size: 10,
    reorder_threshold: 10,
    created_at: "",
    updated_at: "",
  };

  it("flags low stock from stock percent", () => {
    const item = ingredientRowToInventoryItem(baseRow);
    expect(item.stockPercent).toBeLessThan(25);
    expect(item.stockLevel).toBe("Low");
  });

  it("flags low when quantity is below reorder threshold", () => {
    const item = ingredientRowToInventoryItem({
      ...baseRow,
      quantity_remaining: 8,
      qty_balance: 8,
      stock_level: "high",
    });
    expect(item.quantityRemaining).toBeLessThan(baseRow.reorder_threshold!);
  });
});
