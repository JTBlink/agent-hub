import { useTranslation } from "react-i18next";

export function TaskPromptPanel({
  prompt,
  template,
  disabled,
  onTemplateChange,
  onTemplateReset,
}: {
  prompt: string;
  template: string;
  disabled: boolean;
  onTemplateChange: (value: string) => void;
  onTemplateReset?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <pre aria-label={t("herdr.initialTask")} className="text-secondary">
        {prompt}
      </pre>
      <details className="mt-2">
        <summary className="cursor-pointer text-xs text-muted">
          {t("tasks.launch.editTemplate")}
        </summary>
        <label className="mt-2 block space-y-2 text-xs">
          <span>
            {t(
              onTemplateReset
                ? "tasks.launch.issueTemplateHint"
                : "tasks.launch.templateHint",
            )}
          </span>
          <textarea
            aria-label={t("tasks.launch.promptTemplate")}
            className="app-input min-h-40 w-full resize-y text-xs leading-6"
            value={template}
            disabled={disabled}
            onChange={(event) => onTemplateChange(event.target.value)}
          />
        </label>
        {onTemplateReset && (
          <button
            type="button"
            className="app-button-ghost mt-2 text-xs"
            disabled={disabled}
            onClick={onTemplateReset}
          >
            {t("tasks.launch.resetIssueTemplate")}
          </button>
        )}
      </details>
    </>
  );
}
