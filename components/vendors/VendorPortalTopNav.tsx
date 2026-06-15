"use client";

interface VendorPortalTopNavProps {
  onOnboardClick: () => void;
}

/**
 * Top navigation bar for the vendor portal, matching Figma node 647:3367 —
 * `Restock / Vendors` breadcrumb on the left and an `Onboard vendor` action on
 * the right. Replaces the global AppHeader on /network-intelligence (see
 * `ROUTES_WITH_OWN_HEADER` in AppHeader).
 */
export default function VendorPortalTopNav({ onOnboardClick }: VendorPortalTopNavProps) {
  return (
    <header className="sticky top-0 z-20 flex shrink-0 items-center justify-between border-b border-[rgba(154,149,139,0.25)] bg-white p-[25px]">
      <nav
        aria-label="Breadcrumb"
        className="flex items-center gap-[5px] text-[15px] font-medium leading-[1.11]"
      >
        <span className="whitespace-pre text-gray-tan">{`Restock  /`}</span>
        <span className="text-off-black">Vendors</span>
      </nav>
      <button
        type="button"
        onClick={onOnboardClick}
        className="inline-flex items-center justify-center rounded-[10px] bg-dark-green px-[15px] py-2.5 text-[15px] font-medium leading-[1.11] text-yellow-tan transition-opacity hover:opacity-90"
      >
        Onboard vendor
      </button>
    </header>
  );
}
