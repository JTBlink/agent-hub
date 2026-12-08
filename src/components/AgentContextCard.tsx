import type { ReactNode } from "react";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function AgentContextCard({
  title,
  disabled,
  onRemove,
  children,
}: {
  title: string;
  disabled: boolean;
  onRemove: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const removeLabel = t("agentSidebar.removeContextCard", { title });
  return (
    <section className="space-y-2 break-words rounded-md border border-border-subtle bg-background p-3 text-xs leading-relaxed text-secondary">
      <header className="flex items-start justify-between gap-2">
        <h3 className="min-w-0 py-1 text-sm font-semibold text-primary">
          {title}
        </h3>
        <button
          type="button"
          className="app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
          title={removeLabel}
          aria-label={removeLabel}
          disabled={disabled}
          onClick={onRemove}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </header>
      {children}
    </section>
  );
}
