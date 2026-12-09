import type { ReactNode } from "react";
import { Pencil, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AgentContextSection } from "../lib/agentSidebarContext";
import { cn } from "../utils";

export function AgentContextCard({
  title,
  showTitle = true,
  disabled,
  onRemove,
  onEdit,
  fields,
  children,
  className,
}: {
  title: string;
  showTitle?: boolean;
  disabled?: boolean;
  onRemove?: () => void;
  onEdit?: () => void;
  fields?: AgentContextSection["fields"];
  children?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  const removeLabel = t("agentSidebar.removeContextCard", { title });
  const editLabel = t("agentSidebar.editContextCard", { title });
  return (
    <section
      className={cn(
        "space-y-2 break-words rounded-md border border-border-subtle bg-background p-3 text-xs leading-relaxed text-secondary",
        className,
      )}
    >
      {(showTitle || onEdit || onRemove) && (
        <header className="flex items-start justify-between gap-2">
          {showTitle && (
            <h3 className="min-w-0 py-1 text-sm font-semibold text-primary">
              {title}
            </h3>
          )}
          <div className="flex shrink-0 items-center">
            {onEdit && (
              <button
                type="button"
                className="app-button-ghost h-7 w-7 justify-center p-0"
                title={editLabel}
                aria-label={editLabel}
                disabled={disabled}
                onClick={onEdit}
              >
                <Pencil size={14} aria-hidden="true" />
              </button>
            )}
            {onRemove && (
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
            )}
          </div>
        </header>
      )}
      {!!fields?.length && (
        <dl className="space-y-1">
          {fields.map(({ label, value }) => (
            <div key={label} className="flex flex-wrap gap-x-2">
              <dt className="text-muted">{label}</dt>
              <dd className="min-w-0 flex-1 whitespace-pre-wrap">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}
