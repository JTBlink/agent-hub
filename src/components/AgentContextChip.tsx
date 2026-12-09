import { Paperclip, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function AgentContextChip({
  title,
  thumbnail,
  disabled,
  onRemove,
}: {
  title: string;
  thumbnail?: string;
  disabled: boolean;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const label = t("agentSidebar.removeContextCard", { title });
  return (
    <span
      className="agent-sidebar-context-chip inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md border py-0.5 pl-2 pr-0.5 text-xs text-primary"
      data-image={thumbnail ? "" : undefined}
    >
      {thumbnail ? (
        <img
          src={thumbnail}
          alt=""
          className="h-5 w-5 shrink-0 rounded-sm object-cover"
        />
      ) : (
        <Paperclip
          size={12}
          className="shrink-0 text-[var(--color-brand-teal)]"
          aria-hidden="true"
        />
      )}
      <span className="min-w-0 truncate" title={title}>
        {title}
      </span>
      <button
        type="button"
        aria-label={label}
        title={label}
        disabled={disabled}
        onClick={onRemove}
        className="app-button-ghost h-5 w-5 shrink-0 rounded p-0"
      >
        <X size={12} aria-hidden="true" />
      </button>
    </span>
  );
}
