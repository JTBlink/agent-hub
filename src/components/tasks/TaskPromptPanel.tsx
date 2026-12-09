import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { useIssuePromptFile } from "../../hooks/useIssuePromptTemplate";
import { ThemedSelect } from "../ThemedSelect";

interface IssueEditor {
  project: ReturnType<typeof useIssuePromptFile>;
  global: ReturnType<typeof useIssuePromptFile>;
  defaultTemplate: string;
}
type Scope = "project" | "global";

export function TaskPromptPanel({
  prompt,
  template,
  disabled,
  onTemplateChange,
  issueEditor,
}: {
  prompt: string;
  template: string;
  disabled: boolean;
  onTemplateChange: (value: string) => void;
  issueEditor?: IssueEditor;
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
        {issueEditor ? (
          <IssuePromptEditor {...issueEditor} disabled={disabled} />
        ) : (
          <label className="mt-2 block space-y-2 text-xs">
            <span>{t("tasks.launch.templateHint")}</span>
            <textarea
              aria-label={t("tasks.launch.promptTemplate")}
              className="app-input min-h-40 w-full resize-y text-xs leading-6"
              value={template}
              disabled={disabled}
              onChange={(event) => onTemplateChange(event.target.value)}
            />
          </label>
        )}
      </details>
    </>
  );
}

function IssuePromptEditor({
  project,
  global,
  defaultTemplate,
  disabled,
}: IssueEditor & { disabled: boolean }) {
  const { t } = useTranslation();
  const [requestedScope, setScope] = useState<Scope>("project");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const scope = project.enabled ? requestedScope : "global";
  const file = scope === "project" ? project : global;
  const inherited =
    scope === "project" ? (global.value ?? defaultTemplate) : defaultTemplate;
  const value = file.value ?? inherited;
  const draft = drafts[file.key];
  const blocked = disabled || file.loading || file.saving || !!file.readError;
  const save = async (template: string | null) => {
    if (await file.save(template)) {
      setDrafts((current) => {
        const next = { ...current };
        delete next[file.key];
        return next;
      });
    }
  };

  return (
    <div className="mt-2 space-y-2 text-xs">
      <ThemedSelect
        aria-label={t("tasks.launch.issueTemplateScope")}
        value={scope}
        disabled={disabled || project.saving || global.saving}
        onChange={(event) =>
          setScope(event.target.value === "global" ? "global" : "project")
        }
        className="w-full"
      >
        <option value="project" disabled={!project.enabled}>
          {t("tasks.launch.issueProjectTemplate")}
        </option>
        <option value="global">{t("tasks.launch.issueGlobalTemplate")}</option>
      </ThemedSelect>
      <p className="text-muted">
        {t(
          scope === "project"
            ? "tasks.launch.issueProjectTemplateHint"
            : "tasks.launch.issueGlobalTemplateHint",
        )}
      </p>
      <textarea
        aria-label={t("tasks.launch.promptTemplate")}
        className="app-input min-h-40 w-full resize-y text-xs leading-6"
        value={draft ?? value}
        disabled={blocked}
        onChange={(event) => {
          const text = event.target.value;
          setDrafts((current) => ({ ...current, [file.key]: text }));
        }}
      />
      {file.error && (
        <p role="alert" className="text-danger">
          {file.error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="app-button-secondary text-xs"
          disabled={
            blocked ||
            draft === undefined ||
            (draft === value && file.value !== undefined)
          }
          onClick={() => void save(draft ?? null)}
        >
          {t(file.saving ? "tasks.launch.issueTemplateSaving" : "common.save")}
        </button>
        <button
          type="button"
          className="app-button-ghost text-xs"
          disabled={
            blocked || (file.value === undefined && draft === undefined)
          }
          onClick={() => void save(null)}
        >
          {t(
            scope === "project"
              ? "tasks.launch.resetProjectIssueTemplate"
              : "tasks.launch.resetIssueTemplate",
          )}
        </button>
        {file.error && (
          <button
            type="button"
            className="app-button-ghost text-xs"
            disabled={disabled || file.saving}
            onClick={file.reload}
          >
            {t("tasks.launch.reloadIssueTemplates")}
          </button>
        )}
      </div>
    </div>
  );
}
