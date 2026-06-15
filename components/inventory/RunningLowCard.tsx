"use client";

import { useRef } from "react";
import type { InventoryItem } from "@/lib/types";

interface RunningLowCardProps {
  items: InventoryItem[];
  productImages?: Record<string, string>;
  formatRemaining: (item: InventoryItem) => string;
}

function ChevronRightIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="m7.5 5 5 5-5 5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LowItemTile({ item, remaining }: { item: InventoryItem; remaining: string }) {
  return (
    <div className="flex w-[209px] shrink-0 flex-col gap-[9px] rounded-[10px] border border-[rgba(154,149,139,0.25)] bg-white px-[25px] py-[15px]">
      <p className="truncate text-[20px] font-semibold leading-[1.11] text-off-black">
        {item.productName}
      </p>
      <p className="truncate text-[12px] font-medium tracking-[0.12px] text-gray-tan">
        {remaining} remaining
      </p>
    </div>
  );
}

export default function RunningLowCard({
  items,
  formatRemaining,
}: RunningLowCardProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);

  const scrollByOne = () => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: 280, behavior: "smooth" });
  };

  const isEmpty = items.length === 0;

  return (
    <section className="flex w-full flex-col gap-[33px] rounded-[10px] bg-white p-[35px]">
      <div className="flex w-full flex-col gap-[10px]">
        <h2 className="text-[24px] font-bold leading-none text-off-black">
          Running Low
        </h2>
        <p className="text-[12px] font-medium tracking-[0.12px] text-gray-tan">
          {isEmpty
            ? "Nothing is running low right now. You're fully stocked."
            : items.length === 1
              ? "1 item is running low. Restock now?"
              : `${items.length} items are running low. Restock now?`}
        </p>
      </div>

      {!isEmpty && (
        <div className="flex items-center gap-[33px] px-[25px]">
          <div
            ref={scrollerRef}
            className="flex flex-1 items-start gap-[33px] overflow-x-auto scroll-smooth pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            {items.map((item) => (
              <LowItemTile
                key={item.id}
                item={item}
                remaining={formatRemaining(item)}
              />
            ))}
          </div>
          {items.length > 3 && (
            <button
              type="button"
              onClick={scrollByOne}
              aria-label="Scroll to next low items"
              className="flex shrink-0 items-center justify-center rounded-[20px] bg-gray-tan p-[5px] text-white transition-opacity hover:opacity-80"
            >
              <ChevronRightIcon className="size-[20px]" />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
