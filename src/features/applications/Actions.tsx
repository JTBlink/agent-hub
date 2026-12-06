import { ArrowDownToLine, ArrowUpRight, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Action, Change, Mode } from "./api";

export function Actions({
  action,
  changes,
  busy,
  agent,
  run,
}: {
  action: Action;
  changes: Change[];
  busy: boolean;
  agent?: string | null;
  run: (changes: Change[], mode: Mode) => void;
}) {
  const { t } = useTranslation();
  const Icon = action === "install" ? ArrowDownToLine : ArrowUpRight;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        className={
          action === "install" ? "app-button-primary" : "app-button-secondary"
        }
        disabled={busy || !changes.length}
        onClick={() => run(changes, "direct")}
      >
        <Icon size={14} aria-hidden="true" />
        {t(`applications.${action}`)}
      </button>
      {action === "install" && agent && (
        <button
          type="button"
          className="app-button-secondary"
          disabled={busy || !changes.length}
          title={t("applications.defaultAgent", { agent })}
          onClick={() => run(changes, "agent")}
        >
          <Terminal size={14} aria-hidden="true" />
          {t("applications.agentInstall")}
        </button>
      )}
    </div>
  );
}
