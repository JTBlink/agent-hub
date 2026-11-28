import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CopyTextButton } from "../CopyTextButton";

export function GitErrorBanner({
  message,
  retryDisabled,
  onRetry,
}: {
  message: string;
  retryDisabled: boolean;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 flex-wrap items-start gap-2 border-b border-border-subtle bg-danger-bg px-3 py-2 text-xs text-danger">
      <p
        role="alert"
        className="min-w-0 flex-1 select-text whitespace-pre-wrap [overflow-wrap:anywhere]"
      >
        {message}
      </p>
      <div className="flex items-center gap-1">
        <CopyTextButton
          className="app-button-ghost p-1"
          text={message}
          label={t("git.copyError")}
          copiedMessage={t("git.errorCopied")}
        />
        <Link to="/settings#logs" className="app-button-ghost px-2">
          {t("git.viewLogs")}
        </Link>
        <button
          type="button"
          disabled={retryDisabled}
          className="app-button-ghost px-2"
          onClick={onRetry}
        >
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}
