"use client";

import SearchInput from "@/components/ui/SearchInput";
import ViewToggle from "@/components/ui/ViewToggle";
import FilterDropdown from "@/components/ui/FilterDropdown";

interface AllItemsHeaderProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  activeView: "list" | "grid";
  onViewToggle: (view: "list" | "grid") => void;
  filter: string;
  onFilterChange: (value: string) => void;
  lastUpdated?: string;
}

const filterOptions = [
  { value: "all", label: "All" },
  { value: "low", label: "Low Stock" },
  { value: "okay", label: "Okay Stock" },
  { value: "high", label: "High Stock" },
];

export default function AllItemsHeader({
  searchQuery,
  onSearchChange,
  activeView,
  onViewToggle,
  filter,
  onFilterChange,
  lastUpdated,
}: AllItemsHeaderProps) {
  return (
    <div className="flex items-end justify-between border-b border-[rgba(154,149,139,0.25)] px-[20px] pb-[20px]">
      <div className="flex flex-col gap-[10px]">
        <h2 className="text-[24px] font-bold leading-none text-off-black">All Items</h2>
        {lastUpdated && (
          <p className="text-[16px] font-normal leading-[1.5] text-gray-tan">
            Last updated {lastUpdated}
          </p>
        )}
      </div>

      <div className="flex items-center gap-[10px]">
        <SearchInput
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          containerClassName="w-[250px]"
        />
        <ViewToggle activeView={activeView} onToggle={onViewToggle} />
        <FilterDropdown
          label="Show"
          options={filterOptions}
          value={filter}
          onChange={(e) => onFilterChange(e.target.value)}
        />
      </div>
    </div>
  );
}
