import { InventoryItem } from "@/lib/types";
import InventoryLineItem from "./InventoryLineItem";

interface InventoryTableProps {
  items: InventoryItem[];
}

const headers = [
  { label: "Product Name", className: "w-[32%] pl-[20px] pr-[10px]" },
  { label: "Stock Level", className: "w-[16%] px-[10px]" },
  { label: "Qty In", className: "w-[10%] px-[10px]" },
  { label: "Qty Out", className: "w-[10%] px-[10px]" },
  { label: "Qty Balance", className: "w-[12%] px-[10px]" },
  { label: "SKU ID", className: "w-[14%] px-[10px]" },
  { label: "", className: "w-[6%] pr-[20px]" },
];

export default function InventoryTable({ items }: InventoryTableProps) {
  return (
    <div className="border border-[rgba(154,149,139,0.25)]">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th
                key={`${h.label}-${i}`}
                className={`py-[13px] text-left text-[16px] font-medium text-gray-tan ${h.className}`}
              >
                {h.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td
                colSpan={headers.length}
                className="py-12 text-center text-sm text-gray-tan"
              >
                No items found.
              </td>
            </tr>
          ) : (
            items.map((item) => <InventoryLineItem key={item.id} item={item} />)
          )}
        </tbody>
      </table>
    </div>
  );
}
