"use client";

import SearchInput from "@/components/ui/SearchInput";

interface OrderFiltersProps {
  vendorQuery: string;
  onVendorChange: (q: string) => void;
  fromDate: string;
  onFromDateChange: (d: string) => void;
  count: number;
}

export default function OrderFilters({
  vendorQuery,
  onVendorChange,
  fromDate,
  onFromDateChange,
  count,
}: OrderFiltersProps) {
  return (
    <div className="px-5 py-3 flex items-center gap-3 border-b border-tan">
      <SearchInput
        containerClassName="w-52"
        placeholder="Search by vendor name"
        value={vendorQuery}
        onChange={(e) => onVendorChange(e.target.value)}
      />
      <div className="flex items-center gap-2">
        <span className="text-xs text-gray-tan whitespace-nowrap">Created from</span>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => onFromDateChange(e.target.value)}
          className="px-3 py-2 text-sm border border-tan rounded-sm text-off-black focus:outline-none focus:border-gray-tan transition-colors"
        />
        {fromDate && (
          <button
            type="button"
            onClick={() => onFromDateChange("")}
            className="text-xs text-gray-tan hover:text-off-black transition-colors"
          >
            Clear
          </button>
        )}
      </div>
      <span className="ml-auto text-xs text-gray-tan whitespace-nowrap">
        {count} {count === 1 ? "order" : "orders"}
      </span>
    </div>
  );
}
