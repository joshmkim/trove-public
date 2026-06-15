"use client";

import { useState, useEffect, useCallback } from "react";
import OrderDetailModal from "@/components/ordering/OrderDetailModal";
import OrderHistoryView, {
  type VendorContact,
} from "@/components/ordering/OrderHistoryView";
import SuggestedOrdersView from "@/components/ordering/SuggestedOrdersView";
import CreateOrderModal from "@/components/ordering/CreateOrderModal";
import RecommendedOrders from "@/components/ordering/RecommendedOrders";
import BrowserAgentModal from "@/components/ordering/BrowserAgentModal";
import { supabase } from "@/lib/supabase";
import {
  orderRowToPurchaseOrder,
  forecastRowToForecast,
  type PurchaseOrder,
  type PurchaseOrderRow,
  type DemandForecast,
  type DemandForecastRow,
} from "@/lib/types";

type PageTab = "Suggested Orders" | "Order History";

interface VendorContactRow {
  id: string;
  name: string;
  contact_method: VendorContact["contactMethod"];
  contact_value: string;
}

export default function OrderingPage() {
  const [pageTab, setPageTab]                         = useState<PageTab>("Suggested Orders");
  const [orders, setOrders]                           = useState<PurchaseOrder[]>([]);
  const [loading, setLoading]                         = useState(true);
  const [forecasts, setForecasts]                     = useState<DemandForecast[]>([]);
  const [createOpen, setCreateOpen]                   = useState(false);
  const [selectedOrderId, setSelectedOrderId]         = useState<string | null>(null);
  const [vendorContacts, setVendorContacts]           = useState<Map<string, VendorContact>>(new Map());
  const [forecastRefreshTrigger, setForecastRefreshTrigger] = useState(0);
  const [agentTarget, setAgentTarget]                 = useState<{
    orderId: string;
    vendorId: string;
    vendorName: string;
    orderItemIds: string[];
    items: Array<{ name: string; quantity: number; unit: string }>;
  } | null>(null);

  const selectedOrder = orders.find((o) => o.id === selectedOrderId) ?? null;

  // ── Fetch orders (with items join) ──────────────────────────────────────────
  const fetchOrders = useCallback(async () => {
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .order("order_date", { ascending: false });

    if (!error && data) {
      setOrders((data as PurchaseOrderRow[]).map(orderRowToPurchaseOrder));
    } else {
      setOrders([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { fetchOrders(); }, [fetchOrders]);

  // ── Fetch vendor contact info for the Order History rows ────────────────────
  useEffect(() => {
    async function fetchVendors() {
      const { data, error } = await supabase
        .from("vendors")
        .select("id, name, contact_method, contact_value");

      if (error || !data) {
        setVendorContacts(new Map());
        return;
      }

      const map = new Map<string, VendorContact>();
      for (const row of data as VendorContactRow[]) {
        map.set(row.id, {
          name: row.name,
          contactMethod: row.contact_method,
          contactValue: row.contact_value,
        });
      }
      setVendorContacts(map);
    }
    fetchVendors();
  }, []);

  // Re-fetch live stock in RecommendedOrders every time the page mounts
  useEffect(() => { setForecastRefreshTrigger((n) => n + 1); }, []);

  // ── Fetch forecasts for Create Order modal ──────────────────────────────────
  useEffect(() => {
    async function fetchForecasts() {
      const { data: latestForecast, error: latestErr } = await supabase
        .from("demand_forecasts")
        .select("forecast_date")
        .order("forecast_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (latestErr || !latestForecast?.forecast_date) {
        setForecasts([]);
        return;
      }

      const { data, error } = await supabase
        .from("demand_forecasts")
        .select("*")
        .eq("forecast_date", latestForecast.forecast_date)
        .order("ingredient_name", { ascending: true });

      if (!error && data && data.length > 0) {
        setForecasts((data as DemandForecastRow[]).map(forecastRowToForecast));
      } else {
        setForecasts([]);
      }
    }
    fetchForecasts();
  }, [forecastRefreshTrigger]);


  // ── Auto-order trigger ───────────────────────────────────────────────────────
  function handleAutoOrder(params: {
    vendorId: string;
    vendorName: string;
    orderItemIds: string[];
    items: Array<{ name: string; quantity: number; unit: string }>;
  }) {
    if (!selectedOrderId) return;
    setAgentTarget({ orderId: selectedOrderId, ...params });
    setSelectedOrderId(null);
  }

  // ── Status change + stock update ─────────────────────────────────────────────
  async function handleStatusChange(orderId: string, newStatus: string) {
    // Update order status
    await supabase.from("orders").update({ status: newStatus }).eq("id", orderId);

    // On accepted: increment current_stock in ingredients + demand_forecasts
    if (newStatus === "accepted") {
      const order = orders.find((o) => o.id === orderId);
      if (order) {
        for (const item of order.items) {
          const { data: inv } = await supabase
            .from("ingredients")
            .select("quantity_remaining")
            .eq("product_name", item.itemName)
            .single();

          if (inv) {
            const newStock = Number(inv.quantity_remaining) + item.quantity;
            await supabase
              .from("ingredients")
              .update({ quantity_remaining: newStock, qty_balance: newStock })
              .eq("product_name", item.itemName);
          }
        }
      }
      setForecastRefreshTrigger((n) => n + 1);
    }

    await fetchOrders();
    setSelectedOrderId(null);
  }

  return (
    <div>
      {/* Top header — Figma 840:6541 */}
      <div className="flex items-center justify-between border-b border-[rgba(154,149,139,0.25)] bg-white p-[25px]">
        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-[5px] text-[15px] font-medium leading-[1.11]"
        >
          <span className="text-gray-tan">Restock&nbsp; /</span>
          <span className="text-off-black">Orders</span>
        </nav>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="flex items-center justify-center rounded-[10px] bg-dark-green px-[15px] py-[10px] text-[15px] font-medium leading-[1.11] text-yellow-tan transition-opacity hover:opacity-90"
        >
          Create Order
        </button>
      </div>

      {/* Page tabs — Figma 840:6946 */}
      <div className="px-[35px] pt-6">
        <div
          role="tablist"
          aria-label="Orders sections"
          className="flex items-end gap-[25px] border-b border-[rgba(154,149,139,0.25)]"
        >
          {(["Suggested Orders", "Order History"] as const).map((tab) => {
            const isActive = pageTab === tab;
            return (
              <button
                key={tab}
                role="tab"
                aria-selected={isActive}
                type="button"
                onClick={() => setPageTab(tab)}
                className={`flex items-center justify-center p-[5px] text-[15px] font-medium leading-[1.11] whitespace-nowrap transition-colors ${
                  isActive
                    ? "text-dark-green border-b border-dark-green -mb-px"
                    : "text-gray-tan hover:text-off-black"
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </div>

      {pageTab === "Suggested Orders" ? (
        <SuggestedOrdersView
          refreshTrigger={forecastRefreshTrigger}
          onOrderPlaced={(orders) => setOrders((prev) => [...orders, ...prev])}
        />
      ) : (
        <OrderHistoryView
          orders={orders}
          loading={loading}
          vendorContacts={vendorContacts}
          onViewOrder={(id) => setSelectedOrderId(id)}
        />
      )}

      <CreateOrderModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        forecasts={forecasts}
        onOrderPlaced={(order) => setOrders((prev) => [order, ...prev])}
      />

      <OrderDetailModal
        open={selectedOrderId !== null}
        onClose={() => setSelectedOrderId(null)}
        order={selectedOrder}
        onStatusChange={handleStatusChange}
        vendorContacts={vendorContacts}
        onAutoOrder={handleAutoOrder}
      />

      <BrowserAgentModal
        open={agentTarget !== null}
        onClose={() => setAgentTarget(null)}
        orderId={agentTarget?.orderId ?? ""}
        vendorId={agentTarget?.vendorId ?? ""}
        vendorName={agentTarget?.vendorName ?? ""}
        orderItemIds={agentTarget?.orderItemIds ?? []}
        items={agentTarget?.items ?? []}
        onOrderComplete={() => {
          setAgentTarget(null);
          void fetchOrders();
        }}
      />
    </div>
  );
}
