import { Paperclip, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function AgentContextChip({
  title,
  disabled,
  onRemove,
}: {
  title: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const label = t("agentSidebar.removeContextCard", { title });
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded border border-border-subtle bg-surface px-1.5 text-xs text-secondary">
      <Paperclip size={12} className="shrink-0 text-muted" aria-hidden="true" />
      <span className="min-w-0 truncate" title={title}>
        {title}
      </span>
      <button
        type="button"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={onRemove}
        className="app-button-ghost h-5 w-5 shrink-0 justify-center p-0"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </span>
  );
}
