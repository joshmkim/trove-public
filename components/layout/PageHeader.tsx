import { ReactNode } from "react";

interface PageHeaderProps {
  /** When omitted, only `actionButton` is shown in a compact toolbar row (page title lives in AppHeader). */
  title?: string;
  actionButton?: ReactNode;
}

export default function PageHeader({ title, actionButton }: PageHeaderProps) {
  if (!title && !actionButton) {
    return null;
  }

  const compact = !title;

  return (
    <div
      className={`border-b border-tan px-6 ${compact ? "flex justify-end py-4" : "pb-4 pt-6"}`}
    >
      <div className={`flex items-center gap-4 ${compact ? "justify-end" : "justify-between"}`}>
        {!compact && (
          <h1 className="break-words text-[32px] font-medium leading-[35.52px] text-off-black">
            {title}
          </h1>
        )}
        {actionButton && <div className="shrink-0">{actionButton}</div>}
      </div>
    </div>
  );
}
