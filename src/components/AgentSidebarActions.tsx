import { Bot, SquarePen, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CopyTextButton } from "./CopyTextButton";

export function AgentSidebarActions({
  busy,
  prompt,
  contextLoading,
  onTaskLaunch,
  onNewRequest,
  onClose,
}: {
  busy: boolean;
  prompt: string;
  contextLoading: boolean;
  onTaskLaunch?: () => void;
  onNewRequest: () => void;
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
        className="app-button-ghost h-7 shrink-0 gap-1.5 whitespace-nowrap rounded-md px-2 py-0 text-xs font-medium text-secondary"
        title={t("agentSidebar.newDraftHint")}
        aria-label={t("agentSidebar.newDraft")}
        disabled={busy}
        onClick={onNewRequest}
      >
        <SquarePen size={13} aria-hidden="true" />
        <span className="agent-sidebar-new-draft-label">
          {t("agentSidebar.newDraft")}
        </span>
      </button>
      <CopyTextButton
        text={prompt}
        label={t("agentSidebar.copy")}
        copiedMessage={t("agentSidebar.copied")}
        disabled={contextLoading}
        className="agent-sidebar-secondary-action h-7 w-7 justify-center"
      />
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
