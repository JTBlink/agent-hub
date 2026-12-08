import { Bot } from "lucide-react";
import type { MouseEventHandler } from "react";
import { useTranslation } from "react-i18next";

export function TaskLaunchSidebarButton({
  controls,
  disabled,
  showLabel = false,
  onClick,
}: {
  controls?: string;
  disabled?: boolean;
  showLabel?: boolean;
  onClick: MouseEventHandler<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const label = t("tasks.launch.focus");
  return (
    <button
      type="button"
      className={`app-button-secondary h-7 shrink-0 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-accent ${showLabel ? "gap-1.5 px-2" : "w-7 p-0"}`}
      aria-label={label}
      aria-controls={controls}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Bot size={16} aria-hidden="true" />
      {showLabel && label}
    </button>
  );
}
