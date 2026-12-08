import { useTranslation } from "react-i18next";

export function AgentSidebarModeSwitch({
  mode,
  disabled,
  onComposer,
  onTaskLaunch,
}: {
  mode: "composer" | "taskLaunch";
  disabled: boolean;
  onComposer?: () => void;
  onTaskLaunch?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t("agentSidebar.mode")}
      className="app-segmented mx-3 mt-2 shrink-0"
    >
      {(
        [
          ["composer", onComposer],
          ["taskLaunch", onTaskLaunch],
        ] as const
      ).map(([value, onSelect]) => (
        <button
          key={value}
          type="button"
          aria-pressed={mode === value}
          disabled={disabled}
          className={`app-segmented-button flex-1 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${mode === value ? "app-segmented-button-active" : ""}`}
          onClick={onSelect}
        >
          {t(`agentSidebar.${value}`)}
        </button>
      ))}
    </div>
  );
}
