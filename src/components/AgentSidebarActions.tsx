import { Bot, ScanText, Settings2, X } from "lucide-react";
import { useTranslation } from "react-i18next";

export function AgentSidebarActions({
  busy,
  contextLoading,
  onTaskLaunch,
  onCaptureContext,
  onAgentSettings,
  onClose,
}: {
  busy: boolean;
  contextLoading: boolean;
  onTaskLaunch?: () => void;
  onCaptureContext?: () => void;
  onAgentSettings?: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {onTaskLaunch && (
        <button
          type="button"
          className="agent-sidebar-secondary-action app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
          aria-label={t("agentSidebar.taskLaunch")}
          title={t("agentSidebar.taskLaunch")}
          disabled={busy}
          onClick={onTaskLaunch}
        >
          <Bot size={15} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
        title={t("agentSidebar.captureContext")}
        aria-label={t("agentSidebar.captureContext")}
        disabled={busy || contextLoading || !onCaptureContext}
        onClick={onCaptureContext}
      >
        <ScanText size={15} aria-hidden="true" />
      </button>
      {onAgentSettings && (
        <button
          type="button"
          className="agent-sidebar-secondary-action app-button-ghost h-7 w-7 shrink-0 justify-center p-0"
          aria-label={t("agentSidebar.agentSettings")}
          title={t("agentSidebar.agentSettings")}
          onClick={onAgentSettings}
        >
          <Settings2 size={15} aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="app-button-ghost h-7 w-7 justify-center p-0"
        aria-label={t("common.close")}
        onClick={onClose}
      >
        <X size={15} aria-hidden="true" />
      </button>
    </>
  );
}
