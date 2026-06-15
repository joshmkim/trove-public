"use client";

import { useEffect, useMemo, useState } from "react";
import { cadenceLabel, type VendorRecord } from "@/lib/vendorPortal";
import { buildOutreachTemplate } from "@/lib/storeConfig";

interface VendorInlineExpandProps {
  vendor: VendorRecord;
}

export default function VendorInlineExpand({ vendor }: VendorInlineExpandProps) {
  const [storeDisplayName, setStoreDisplayName] = useState("Your Store");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/store/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { displayName?: string } | null) => {
        if (cancelled || !data?.displayName) return;
        setStoreDisplayName(data.displayName);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const primaryContact = vendor.contactValue || "Not provided";

  const emailTemplate = useMemo(
    () => buildOutreachTemplate(vendor.name, storeDisplayName),
    [vendor.name, storeDisplayName],
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(emailTemplate);
    } catch {
      // ignore clipboard failures
    }
  };

  return (
    <tr className="bg-yellow-tan/40">
      <td colSpan={7} className="px-4 py-4">
        <div className="flex flex-col gap-2 text-sm text-off-black">
          <div className="flex flex-wrap gap-4">
            <div>
              <span className="text-xs text-gray-tan">Primary contact</span>
              <div className="text-sm">
                <span className="mr-2 capitalize">{vendor.contactMethod}:</span>
                <span className="text-gray-tan">{primaryContact}</span>
              </div>
            </div>
            <div>
              <span className="text-xs text-gray-tan">Advance order</span>
              <div>{vendor.advanceOrderDays} days</div>
            </div>
            <div>
              <span className="text-xs text-gray-tan">Typical response time</span>
              <div>{vendor.responseTimeHours} hours</div>
            </div>
          </div>

          <div className="mt-2">
            <div className="mb-3">
              <span className="text-xs text-gray-tan">Cadence by product</span>
              <div className="mt-1 flex flex-wrap gap-2">
                {vendor.products.map((p) => (
                  <span
                    key={`${vendor.id}-${p.itemId}`}
                    className="inline-flex rounded outline outline-1 outline-offset-[-1px] outline-stone-400/30 bg-white px-2 py-1 text-xs text-off-black"
                  >
                    {p.productName}: {cadenceLabel(p.orderCadence, p.cadenceDays)}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs text-gray-tan">
                Outreach template (copy and paste into email or SMS)
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="text-xs font-medium text-dark-green hover:underline"
              >
                Copy
              </button>
            </div>
            <pre className="whitespace-pre-wrap rounded-sm outline outline-1 outline-offset-[-1px] outline-stone-400/30 bg-white px-3 py-2 text-xs text-off-black max-h-40 overflow-auto">
{emailTemplate}
            </pre>
          </div>
        </div>
      </td>
    </tr>
  );
}
