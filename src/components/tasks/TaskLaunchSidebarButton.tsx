import { PanelRight } from "lucide-react";
import { useTranslation } from "react-i18next";

export function TaskLaunchSidebarButton({
  controls,
  disabled,
  onClick,
}: {
  controls?: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const label = t("tasks.launch.focus");
  return (
    <button
      type="button"
      className="app-button-secondary h-7 w-7 shrink-0 p-0 focus-visible:ring-2 focus-visible:ring-accent"
      aria-label={label}
      aria-controls={controls}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <PanelRight size={14} aria-hidden="true" />
    </button>
  );
}
