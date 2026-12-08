import type { ReactNode } from "react";
import { cn } from "../utils";

export function WorkspaceToolbar({
  children,
  context,
  actions,
  compact = false,
  className,
}: {
  children: ReactNode;
  context?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex min-w-0 shrink-0 items-center gap-y-1",
        compact ? "gap-x-1.5 pb-1" : "min-h-9 flex-wrap gap-x-2 pb-2",
        className,
      )}
    >
      {children}
      {context}
      {actions && (
        <div
          className={cn(
            "ml-auto flex shrink-0 items-center gap-1",
            !compact && "border-l border-border-subtle pl-2",
          )}
        >
          {actions}
        </div>
      )}
    </header>
  );
}
