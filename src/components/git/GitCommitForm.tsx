import { useId, useState, type ReactNode } from "react";
import { Check, LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";

export function GitCommitForm({
  branch,
  enabled,
  busy,
  committing,
  onCommit,
  toolbar,
  sync,
}: {
  branch: string;
  enabled: boolean;
  busy: boolean;
  committing: boolean;
  onCommit: (message: string) => Promise<boolean>;
  toolbar?: (formId: string, canCommit: boolean) => ReactNode;
  sync?: {
    ahead: number;
    behind: number;
    enabled: boolean;
    onSync: () => void;
  };
}) {
  const { t } = useTranslation();
  const formId = useId();
  const [message, setMessage] = useState("");
  const canCommit = enabled && !busy && !!message.trim();
  const syncCounts = sync
    ? [
        sync.behind > 0 ? `${sync.behind}↓` : "",
        sync.ahead > 0 ? `${sync.ahead}↑` : "",
      ]
        .filter(Boolean)
        .join(" ")
    : "";
  const submit = async () => {
    if (!canCommit) return;
    if (await onCommit(message)) setMessage("");
  };
  return (
    <form
      id={formId}
      className="git-commit-form space-y-1.5 px-3 pb-2 pt-2"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      {toolbar?.(formId, canCommit)}
      <textarea
        aria-label={t("git.commitMessage")}
        placeholder={t("git.commitPlaceholder", { branch })}
        value={message}
        disabled={busy}
        rows={1}
        onChange={(event) => setMessage(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            void submit();
          }
        }}
        className="block h-7 min-h-7 w-full resize-y rounded-sm border border-border bg-background px-2 py-1 text-xs text-primary placeholder:text-faint focus:border-accent focus:outline-none disabled:opacity-50"
      />
      <button
        type={sync ? "button" : "submit"}
        onClick={sync?.onSync}
        disabled={sync ? busy || !sync.enabled : !canCommit}
        aria-label={sync ? `${t("git.syncChanges")} ${syncCounts}` : undefined}
        title={t(sync ? "git.syncChangesHint" : "git.commitStagedHint")}
        className="app-button-primary flex h-7 w-full items-center justify-center gap-1.5 rounded-sm py-0 text-xs"
      >
        {committing || (sync && busy) ? (
          <LoaderCircle size={14} className="animate-spin" />
        ) : sync ? (
          <RefreshCw size={14} aria-hidden="true" />
        ) : (
          <Check size={14} />
        )}
        {sync ? `${t("git.syncChanges")} ${syncCounts}` : t("git.commit")}
      </button>
    </form>
  );
}
