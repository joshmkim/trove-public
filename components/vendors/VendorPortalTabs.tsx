"use client";

export type VendorPortalTab = "your_vendors" | "discover";
export type VendorPortalSort = "urgent" | "alphabetical";

interface VendorPortalTabsProps {
  tab: VendorPortalTab;
  onTabChange: (tab: VendorPortalTab) => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  sort: VendorPortalSort;
  onSortChange: (sort: VendorPortalSort) => void;
}

const SORT_LABELS: Record<VendorPortalSort, string> = {
  urgent: "Most urgent",
  alphabetical: "Alphabetical",
};

function SearchIcon() {
  return (
    <svg
      className="size-3 shrink-0 text-[#958f84]"
      fill="none"
      viewBox="0 0 12 12"
      aria-hidden
    >
      <circle cx="5" cy="5" r="3.5" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M8 8l2.5 2.5"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function ChevronDownIcon() {
  return (
    <svg
      className="size-5 shrink-0 text-off-black"
      fill="none"
      viewBox="0 0 20 20"
      aria-hidden
    >
      <path
        d="M5 8l5 5 5-5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface TabButtonProps {
  active: boolean;
  label: string;
  onClick: () => void;
}

function TabButton({ active, label, onClick }: TabButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-[110px] items-center justify-center p-1.5 text-[15px] font-medium leading-[1.11] transition-colors ${
        active
          ? "border-b border-dark-green text-dark-green"
          : "text-gray-tan hover:text-off-black"
      }`}
    >
      {label}
    </button>
  );
}

export default function VendorPortalTabs({
  tab,
  onTabChange,
  searchQuery,
  onSearchChange,
  sort,
  onSortChange,
}: VendorPortalTabsProps) {
  return (
    <div className="flex w-full flex-wrap items-end justify-between gap-4">
      <div className="flex items-end gap-[25px] border-b border-[rgba(154,149,139,0.25)]">
        <TabButton
          active={tab === "your_vendors"}
          label="Your Vendors"
          onClick={() => onTabChange("your_vendors")}
        />
        <TabButton
          active={tab === "discover"}
          label="Discover"
          onClick={() => onTabChange("discover")}
        />
      </div>

      {tab === "your_vendors" ? (
        <div className="flex flex-wrap items-center gap-[25px]">
          <label className="inline-flex h-[35px] items-center gap-2.5 rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px]">
            <SearchIcon />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search vendor by item or name"
              className="w-[16rem] bg-transparent font-sans text-base font-normal leading-[1.5] tracking-[-0.176px] text-off-black placeholder:text-[#958f84] focus:outline-none"
            />
          </label>
          <div className="relative inline-flex h-[35px] items-center gap-5 rounded-[10px] border border-[rgba(149,143,132,0.35)] bg-white px-[15px]">
            <span className="text-base font-normal leading-[1.5] tracking-[-0.176px] text-[#958f84]">
              Show:{" "}
              <span className="font-medium text-off-black">
                {SORT_LABELS[sort]}
              </span>
            </span>
            <ChevronDownIcon />
            <select
              value={sort}
              onChange={(e) => onSortChange(e.target.value as VendorPortalSort)}
              className="absolute inset-0 cursor-pointer opacity-0"
              aria-label="Sort vendors"
            >
              {(Object.keys(SORT_LABELS) as VendorPortalSort[]).map((value) => (
                <option key={value} value={value}>
                  {SORT_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}
    </div>
  );
}
