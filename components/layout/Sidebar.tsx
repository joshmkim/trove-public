"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { PublicStoreConfig } from "@/lib/storeConfig";

/** Navbar pictograms in `public/branding/`. */
const NAV_HOME = "/branding/home.svg";
const NAV_RESTOCK = "/branding/restock.svg";
const NAV_INVENTORY = "/branding/inventory.svg";
/** Vertical stroke between Vendors and Orders sub-nav dots (`public/Vector 1.svg`). */
const NAV_SUBNAV_CONNECTOR = "/Vector%201.svg";

function NavItemIcon({ src }: { readonly src: string }) {
  return (
    <Image
      src={src}
      alt=""
      width={10}
      height={10}
      className="pointer-events-none size-[10px] shrink-0 object-contain"
      aria-hidden
    />
  );
}

function ChevronDownIcon({ className }: { readonly className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function HelpIcon({ className }: { readonly className?: string }) {
  return (
    <svg className={className} viewBox="0 0 10 10" fill="none" aria-hidden>
      <path
        d="M5 9a4 4 0 100-8 4 4 0 000 8Z"
        stroke="currentColor"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <path
        d="M5 6.5V6c0-.75.42-1.08.85-1.35.42-.26.65-.54.65-.9 0-.52-.43-.92-.92-.92-.54 0-.93.42-.93.92"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
      <circle cx="5" cy="8.125" r="0.35" fill="currentColor" />
    </svg>
  );
}

export default function Sidebar() {
  const pathname = usePathname() ?? "";
  const [storeConfig, setStoreConfig] = useState<PublicStoreConfig>({
    displayName: "Your Store",
    supportEmail: "",
  });

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/store/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { displayName?: string; supportEmail?: string } | null) => {
        if (cancelled || !data) return;
        setStoreConfig({
          displayName: data.displayName ?? "Your Store",
          supportEmail: data.supportEmail ?? "",
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const restockSectionActive =
    pathname.startsWith("/restock") ||
    pathname.startsWith("/ordering") ||
    pathname.startsWith("/vendors");

  const [restockOpen, setRestockOpen] = useState(true);

  useEffect(() => {
    if (restockSectionActive) {
      setRestockOpen(true);
    }
  }, [restockSectionActive]);

  const expanded = useMemo(
    () => restockSectionActive || restockOpen,
    [restockSectionActive, restockOpen]
  );

  const helpHref = storeConfig.supportEmail
    ? `mailto:${storeConfig.supportEmail}`
    : undefined;

  const primaryRow =
    "inline-flex min-w-0 w-full items-center gap-[10px] px-[10px] py-[5px] text-sm font-medium break-words transition-colors";

  const subRow =
    "inline-flex min-w-0 w-full items-center gap-[15px] rounded-[10px] px-[10px] py-[5px] text-xs font-medium break-words transition-colors";

  /** Tighter vertical rhythm so sub-nav dots sit close to the connector line. */
  const subRowCompact =
    "inline-flex min-w-0 w-full items-center gap-[15px] rounded-[10px] px-[10px] py-[2px] text-xs font-medium leading-tight break-words transition-colors";

  return (
    <aside className="box-border flex h-full min-h-screen w-[185px] min-w-[185px] max-w-[185px] shrink-0 flex-col items-start justify-between border-r border-[rgba(154,149,139,0.25)] bg-white p-[35px]">
      <div className="flex w-full flex-col items-start gap-[50px]">
        <div className="flex w-full flex-col items-start gap-[10px] px-[10px]">
          <Link href="/" className="relative block h-[15px] w-[77px] shrink-0">
            <Image
              src="/branding/trovelogo.svg"
              alt="Trove"
              fill
              className="object-contain object-left"
              priority
            />
          </Link>
        </div>

        <nav className="flex w-full min-w-0 flex-col gap-[5px]">
          <Link
            href="/"
            className={`${primaryRow} rounded-[5px] text-off-black hover:bg-yellow-tan/60 ${
              pathname === "/" ? "bg-off-white" : ""
            }`}
          >
            <NavItemIcon src={NAV_HOME} />
            Home
          </Link>

          <div
            className={`flex w-full items-center rounded-[10px] px-[10px] py-[5px] text-sm font-medium transition-colors ${
              restockSectionActive ? "bg-off-white" : "hover:bg-yellow-tan/60"
            }`}
          >
            <Link
              href="/restock"
              className="inline-flex min-w-0 flex-1 items-center gap-[10px] text-off-black"
            >
              <NavItemIcon src={NAV_RESTOCK} />
              Restock
            </Link>
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={expanded ? "Collapse Restock menu" : "Expand Restock menu"}
              className="flex shrink-0 items-center justify-center rounded p-0 text-off-black hover:opacity-80"
              onClick={() => setRestockOpen((v) => !v)}
            >
              <ChevronDownIcon
                className={`size-[15px] shrink-0 transition-transform ${expanded ? "rotate-0" : "-rotate-90"}`}
              />
            </button>
          </div>

          {expanded && (
            <div className="flex w-full min-w-0 flex-col gap-0">
              <Link
                href="/vendors"
                className={`${subRowCompact} ${
                  pathname.startsWith("/vendors")
                    ? "text-off-black"
                    : "text-gray-tan hover:text-off-black"
                }`}
              >
                <span
                  className={`size-[5px] shrink-0 rounded-full border ${
                    pathname.startsWith("/vendors")
                      ? "border-off-black bg-off-black"
                      : "border-tan bg-tan"
                  }`}
                  aria-hidden
                />
                Vendors
              </Link>
              <div
                className="-mt-[6px] -mb-[6px] flex h-[14px] w-full shrink-0 items-stretch pl-[10px]"
                aria-hidden
              >
                <div className="flex w-[5px] shrink-0 justify-center">
                  <Image
                    src={NAV_SUBNAV_CONNECTOR}
                    alt=""
                    width={1}
                    height={26}
                    className="pointer-events-none h-full min-h-[10px] w-px object-cover object-center"
                  />
                </div>
              </div>
              <Link
                href="/ordering"
                className={`${subRowCompact} ${
                  pathname.startsWith("/ordering")
                    ? "text-off-black"
                    : "text-gray-tan hover:text-off-black"
                }`}
              >
                <span
                  className={`size-[5px] shrink-0 rounded-full border ${
                    pathname.startsWith("/ordering")
                      ? "border-off-black bg-off-black"
                      : "border-tan bg-tan"
                  }`}
                  aria-hidden
                />
                Orders
              </Link>
            </div>
          )}

          <Link
            href="/inventory"
            className={`${primaryRow} rounded-[10px] text-off-black hover:bg-yellow-tan/60 ${
              pathname.startsWith("/inventory") ? "bg-off-white" : ""
            }`}
          >
            <NavItemIcon src={NAV_INVENTORY} />
            Inventory
          </Link>
        </nav>
      </div>

      <div className="flex flex-col gap-[6px]">
        <div
          className={`${primaryRow} justify-start self-stretch rounded-[5px] text-off-black`}
          title={storeConfig.displayName}
        >
          <img
            src="/harucake.png"
            alt={storeConfig.displayName}
            className="h-[18px] w-[18px] shrink-0 rounded-full object-cover"
          />
          <span className="truncate">{storeConfig.displayName}</span>
        </div>
        <a
          href="mailto:yihanhon@usc.edu"
          className={`${primaryRow} justify-start self-stretch rounded-[5px] text-off-black hover:bg-yellow-tan/60`}
        >
          <div className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-full bg-transparent">
            <HelpIcon className="size-[10px] text-gray-tan" />
          </div>
          <span>Help</span>
        </a>
      </div>
    </aside>
  );
}
