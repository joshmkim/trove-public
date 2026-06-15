interface StockLevelBadgeProps {
  level: "Low" | "Okay" | "High";
  percent: number;
}

export default function StockLevelBadge({ level, percent }: StockLevelBadgeProps) {
  const clamped = Math.min(100, Math.max(0, percent));

  return (
    <div className="flex w-[146px] flex-col gap-[10px]">
      <div className="flex items-end justify-between px-[10px]">
        <span className="text-[14px] leading-[1.11] text-off-black">{level}</span>
        <span className="font-mono text-[8px] font-medium uppercase tracking-[0.24px] text-dark-green">
          {clamped}%
        </span>
      </div>
      <div className="h-[4px] w-full overflow-hidden rounded-full bg-tan">
        <div
          className="h-full rounded-full bg-dark-green"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
