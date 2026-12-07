import type { Ref } from "react";
import { Play } from "lucide-react";
import { useTranslation } from "react-i18next";

export function TaskStartButton({
  disabled,
  onClick,
  ref,
}: {
  disabled: boolean;
  onClick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const { t } = useTranslation();
  const label = t("tasks.launch.title");
  return (
    <button
      ref={ref}
      type="button"
      className="app-button-secondary h-7 w-7 shrink-0 p-0 focus-visible:ring-2 focus-visible:ring-accent"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <Play size={14} aria-hidden="true" />
    </button>
  );
}
