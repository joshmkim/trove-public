"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import VendorPortalTopNav from "@/components/vendors/VendorPortalTopNav";
import VendorPortalTabs, {
  type VendorPortalSort,
  type VendorPortalTab,
} from "@/components/vendors/VendorPortalTabs";
import VendorPortalRow from "@/components/vendors/VendorPortalRow";
import OnboardVendorModal, {
  type NewVendorDraft,
} from "@/components/vendors/OnboardVendorModal";
import VendorDetailModal from "@/components/vendors/VendorDetailModal";
import { supabase } from "@/lib/supabase";
import {
  compareVendorsByUrgency,
  fetchVendorsWithProducts,
  normalizeProductName,
  type VendorRecord,
} from "@/lib/vendorPortal";

export default function VendorsPage() {
  const [tab, setTab] = useState<VendorPortalTab>("your_vendors");
  const [searchQuery, setSearchQuery] = useState("");
  const [sort, setSort] = useState<VendorPortalSort>("urgent");
  const [onboardOpen, setOnboardOpen] = useState(false);
  const [detailVendor, setDetailVendor] = useState<VendorRecord | null>(null);
  const [vendors, setVendors] = useState<VendorRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadVendors = useCallback(async () => {
    try {
      setError(null);
      setLoading(true);
      const data = await fetchVendorsWithProducts(supabase);
      setVendors(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load vendors");
      setVendors([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadVendors();
  }, [loadVendors]);

  const myVendors = useMemo(
    () => vendors.filter((v) => v.status === "my_vendor"),
    [vendors],
  );

  const filterByQuery = useCallback(
    (list: VendorRecord[]) => {
      const query = normalizeProductName(searchQuery);
      if (!query) return list;
      return list.filter(
        (v) =>
          normalizeProductName(v.name).includes(query) ||
          v.products.some((p) =>
            normalizeProductName(p.productName).includes(query),
          ),
      );
    },
    [searchQuery],
  );

  const sortedMyVendors = useMemo(() => {
    const filtered = filterByQuery(myVendors);
    const next = [...filtered];
    if (sort === "urgent") {
      next.sort(compareVendorsByUrgency);
    } else {
      next.sort((a, b) => a.name.localeCompare(b.name));
    }
    return next;
  }, [myVendors, filterByQuery, sort]);

  async function handleCreateVendor(vendor: NewVendorDraft) {
    const { data: createdVendor, error: vendorError } = await supabase
      .from("vendors")
      .insert({
        name: vendor.name,
        vendor_status: "my_vendor",
        contact_method: vendor.contactMethod,
        contact_value: vendor.contactValue,
        reliability_score: vendor.reliabilityScore,
        lead_time_days: vendor.leadTimeDays,
        response_time_hours: vendor.responseTimeHours,
        advance_order_days: vendor.advanceOrderDays,
        onboarded_at: new Date().toISOString(),
      })
      .select("id")
      .single();

    if (vendorError || !createdVendor) {
      setError(vendorError?.message ?? "Failed to create vendor");
      return;
    }

    const productNames = vendor.products.map((p) => p.productName);
    const { data: items, error: itemsError } = await supabase
      .from("ingredients")
      .select("id, product_name, purchase_unit")
      .in("product_name", productNames);

    if (itemsError || !items) {
      setError(itemsError?.message ?? "Failed to link products");
      return;
    }

    if (items.length > 0) {
      const rows = items.map((item, idx) => {
        const source = vendor.products.find((p) => p.productName === item.product_name);
        return {
          vendor_id: createdVendor.id,
          item_id: item.id,
          price_per_unit: source?.pricePerUnit ?? 1,
          unit: source?.unit ?? item.purchase_unit ?? "unit",
          is_primary: idx === 0,
          order_cadence: "weekly",
          cadence_days: null,
          next_order_date: new Date(Date.now() + 7 * 24 * 3600 * 1000)
            .toISOString()
            .slice(0, 10),
        };
      });
      const { error: vpError } = await supabase.from("vendor_products").insert(rows);
      if (vpError) {
        setError(vpError.message);
      }
    }

    setOnboardOpen(false);
    void loadVendors();
  }

  return (
    <div className="min-h-full bg-off-white">
      <VendorPortalTopNav onOnboardClick={() => setOnboardOpen(true)} />

      <section className="mx-6 mt-6">
        <VendorPortalTabs
          tab={tab}
          onTabChange={setTab}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          sort={sort}
          onSortChange={setSort}
        />
      </section>

      <section className="mx-6 mb-10 mt-[15px]">
        {tab === "your_vendors" ? (
          <div className="overflow-hidden rounded-[10px] bg-white shadow-[0px_1px_10px_0px_rgba(44,43,42,0.04)]">
            <YourVendorsTable
              vendors={sortedMyVendors}
              loading={loading}
              onSelect={setDetailVendor}
            />
          </div>
        ) : (
          <div className="overflow-hidden rounded-[10px] bg-white px-[25px] py-12 shadow-[0px_1px_10px_0px_rgba(44,43,42,0.04)]">
            <p className="text-base text-gray-tan">
              Vendor discovery is not configured yet
            </p>
          </div>
        )}
      </section>

      {error && <div className="px-6 py-6 text-sm text-red-600">{error}</div>}

      <OnboardVendorModal
        isOpen={onboardOpen}
        onClose={() => setOnboardOpen(false)}
        onCreateVendor={handleCreateVendor}
      />

      <VendorDetailModal
        vendor={detailVendor}
        allVendors={vendors}
        onClose={() => setDetailVendor(null)}
      />
    </div>
  );
}

interface YourVendorsTableProps {
  vendors: VendorRecord[];
  loading: boolean;
  onSelect: (vendor: VendorRecord) => void;
}

function YourVendorsTable({ vendors, loading, onSelect }: YourVendorsTableProps) {
  return (
    <div className="flex flex-col">
      <div className="grid grid-cols-[250px_minmax(0,1fr)] gap-6 border-b border-[rgba(154,149,139,0.25)] px-[25px] pt-[15px] pb-3 text-base font-medium leading-[1.5] text-off-black">
        <p>Vendor Name</p>
        <div className="grid grid-cols-[210px_110px_110px_140px] justify-end gap-[60px]">
          <p>Products</p>
          <p>Order days</p>
          <p>Lead/Response</p>
          <p className="text-center">Days to order</p>
        </div>
      </div>

      {loading ? (
        <p className="px-[25px] py-12 text-base text-gray-tan">
          Loading vendors...
        </p>
      ) : vendors.length === 0 ? (
        <p className="px-[25px] py-12 text-base text-gray-tan">
          No vendors match your filters.
        </p>
      ) : (
        vendors.map((v) => (
          <VendorPortalRow key={v.id} vendor={v} onSelect={() => onSelect(v)} />
        ))
      )}
    </div>
  );
}

