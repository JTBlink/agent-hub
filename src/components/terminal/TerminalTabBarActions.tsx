import type { ComponentProps, ReactNode } from "react";
import { FileText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { TerminalPanelTools } from "./TerminalPanelTools";
import { TerminalSessions } from "./TerminalSessions";

export function TerminalTabBarActions({
  contextTitle,
  onToggleContext,
  panel,
  children,
  ...sessions
}: ComponentProps<typeof TerminalSessions> & {
  contextTitle?: string;
  onToggleContext: () => void;
  panel: ComponentProps<typeof TerminalPanelTools>;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex shrink-0 items-center gap-1 whitespace-nowrap">
      <TerminalSessions {...sessions} />
      {contextTitle !== undefined && (
        <button
          type="button"
          className="app-button-ghost size-7 shrink-0 p-0"
          aria-label={t("tasks.context")}
          title={contextTitle}
          onClick={onToggleContext}
        >
          <FileText size={15} />
        </button>
      )}
      {children}
      <TerminalPanelTools {...panel} />
    </div>
  );
}
