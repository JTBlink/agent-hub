import type { ReactNode } from "react";

export function TerminalToolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-9 shrink-0 flex-nowrap items-center gap-1 overflow-x-auto border-b border-border bg-bg-secondary px-2">
      {children}
    </div>
  );
}
