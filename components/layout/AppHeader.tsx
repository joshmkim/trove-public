"use client";

import { usePathname } from "next/navigation";

/**
 * Routes that render their own top navigation bar (matching the Figma design)
 * inline in the page. AppHeader skips rendering for these so we don't stack two
 * sticky bars at the top of the page.
 */
const ROUTES_WITH_OWN_HEADER = ["/network-intelligence", "/inventory", "/harucake-inventory", "/vendors", "/ordering"];

function titleForPath(pathname: string): string {
  if (pathname === "/" || pathname.startsWith("/daily-report")) {
    return "Home";
  }
  if (pathname.startsWith("/restock")) {
    return "Restock";
  }
  if (pathname.startsWith("/ordering")) {
    return "Restock / Orders";
  }
  if (pathname.startsWith("/network-intelligence")) {
    return "Restock / Vendors";
  }
  if (pathname.startsWith("/inventory") || pathname.startsWith("/harucake-inventory")) {
    return "Inventory";
  }
  return "Trove";
}

interface AppHeaderProps {
  readonly onUploadClick?: () => void;
}

export default function AppHeader({ onUploadClick }: Readonly<AppHeaderProps>) {
  const pathname = usePathname();
  if (ROUTES_WITH_OWN_HEADER.some((p) => (pathname ?? "").startsWith(p))) {
    return null;
  }
  const title = titleForPath(pathname ?? "");

  return (
    <header className="flex shrink-0 items-center justify-between border-b border-[rgba(154,149,139,0.25)] bg-white px-6 py-4">
      <p className="text-base font-medium text-off-black">{title}</p>
      <div className="flex items-center gap-4">
        {onUploadClick && (
          <button
            type="button"
            onClick={onUploadClick}
            className="text-sm font-medium text-gray-tan underline-offset-2 hover:text-off-black hover:underline"
          >
            Upload invoice
          </button>
        )}
      </div>
    </header>
  );
}
