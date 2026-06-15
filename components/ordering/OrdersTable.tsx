"use client";

import type { PurchaseOrder } from "@/lib/types";

interface AutoOrderTarget {
  orderId: string;
  vendorId: string;
  vendorName: string;
  orderItemIds: string[];
  items: Array<{ name: string; quantity: number; unit: string }>;
}

interface OrdersTableProps {
  orders: PurchaseOrder[];
  onViewOrder: (orderId: string) => void;
  onAutoOrder?: (target: AutoOrderTarget) => void;
}

const STATUS_CONFIG = {
  pending:   { label: "Pending",   className: "bg-amber-100 text-amber-700" },
  accepted:  { label: "Accepted",  className: "bg-blue-100 text-blue-700" },
  completed: { label: "Completed", className: "bg-green-100 text-green-700" },
  cancelled: { label: "Cancelled", className: "bg-red-100 text-red-600" },
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short", day: "numeric", year: "numeric",
  });
}

function shortId(id: string): string {
  return "ORD-" + id.slice(0, 8).toUpperCase();
}

const headers = [
  "Order #",
  "Vendors",
  "Items",
  "Delivery By",
  "Status",
  "Created",
  "",
];

export default function OrdersTable({ orders, onViewOrder, onAutoOrder }: OrdersTableProps) {
  return (
    <div>
      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-tan">
              {headers.map((h) => (
                <th
                  key={h}
                  className="py-2.5 px-4 text-left text-[13px] font-medium text-gray-tan whitespace-nowrap"
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-sm text-gray-tan">
                  No orders yet — click &ldquo;Create Order&rdquo; to place one.
                </td>
              </tr>
            ) : (
              orders.map((order) => {
                const vendorNames = [
                  ...new Set(
                    order.items
                      .map((i) => i.vendorName)
                      .filter((n): n is string => !!n)
                  ),
                ];
                const vendorsDisplay =
                  vendorNames.length > 0
                    ? vendorNames.join(", ")
                    : order.totalVendors > 0
                    ? `${order.totalVendors} vendor${order.totalVendors !== 1 ? "s" : ""}`
                    : "—";

                const cfg = STATUS_CONFIG[order.status];

                // Group website-vendor items that still need manual outreach
                const websiteItemsByVendor = order.items
                  .filter(
                    (i) =>
                      i.outreachChannel === "website" &&
                      i.outreachStatus === "manual_required" &&
                      i.vendorId
                  )
                  .reduce<Record<string, typeof order.items>>((acc, item) => {
                    const vid = item.vendorId!;
                    acc[vid] = acc[vid] ?? [];
                    acc[vid].push(item);
                    return acc;
                  }, {});

                const websiteVendorIds = Object.keys(websiteItemsByVendor);

                return (
                  <tr
                    key={order.id}
                    className="border-b border-tan last:border-0 hover:bg-yellow-tan/40 transition-colors"
                  >
                    <td className="py-3 px-4 text-sm font-medium text-off-black whitespace-nowrap">
                      {shortId(order.id)}
                    </td>
                    <td className="py-3 px-4 text-sm text-off-black max-w-[160px] truncate">
                      {vendorsDisplay}
                    </td>
                    <td className="py-3 px-4 text-sm text-off-black max-w-[200px]">
                      {order.items.length === 0 ? (
                        <span className="text-gray-tan">—</span>
                      ) : (
                        <span className="truncate block">
                          {order.items.map((i) => `${i.quantity} ${i.unit} ${i.itemName}`).join(", ")}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-sm text-off-black whitespace-nowrap">
                      {fmtDate(order.deliveryBy)}
                    </td>
                    <td className="py-3 px-4">
                      <span className={`inline-flex px-2 py-0.5 rounded text-xs font-medium ${cfg.className}`}>
                        {cfg.label}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-sm text-gray-tan whitespace-nowrap">
                      {fmtDate(order.createdAt)}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => onViewOrder(order.id)}
                        className="px-3 py-1.5 text-xs font-medium border border-tan rounded-lg text-off-black hover:bg-yellow-tan transition-colors whitespace-nowrap"
                      >
                        View details
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
