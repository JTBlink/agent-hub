import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { TerminalSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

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
  const detail = notice || (paneId ? undefined : message);
  const copyLabel = paneId && t("terminal.copyPaneId", { id: paneId });
  return (
    <div
      role={error ? "alert" : "status"}
      className={`flex min-h-5 min-w-0 flex-1 items-center justify-end gap-2 text-xs ${error ? "text-danger" : "text-muted"}`}
    >
      {detail && (
        <span className="min-w-0 truncate" title={notice}>
          {detail}
        </span>
      )}
      {paneId && (
        <button
          type="button"
          aria-label={copyLabel}
          title={copyLabel}
          className="app-button-ghost min-w-0 gap-1 px-1 py-0 text-xs"
          onPointerDown={(event) => {
            if (event.button === 0) event.preventDefault();
          }}
          onClick={() =>
            void writeText(paneId).then(
              () => toast.success(t("terminal.paneIdCopied")),
              () => toast.error(t("terminal.clipboardFailed")),
            )
          }
        >
          <TerminalSquare aria-hidden="true" size={12} className="shrink-0" />
          <span className="truncate">{paneId}</span>
        </button>
      )}
    </div>
  );
}
