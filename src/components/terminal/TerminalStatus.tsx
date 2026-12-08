import { useTranslation } from "react-i18next";

export function TerminalStatus({
  message,
  paneId,
  notice,
  error = false,
}: {
  message: string;
  paneId?: string;
  notice?: string;
  error?: boolean;
}) {
  const { t } = useTranslation();
  const pane = paneId ? t("terminal.selectedPane", { id: paneId }) : undefined;
  return (
    <div
      role={error ? "alert" : "status"}
      className={`flex min-h-5 min-w-0 flex-1 items-center justify-end gap-2 text-xs ${error ? "text-danger" : "text-muted"}`}
    >
      <span className="min-w-0 truncate" title={notice}>
        {message}
      </span>
      {pane && (
        <span className="min-w-0 shrink truncate font-mono" title={pane}>
          {pane}
        </span>
      )}
    </div>
  );
}
