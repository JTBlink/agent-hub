import { ArrowDownToLine, ArrowUpRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Action, Change, Mode } from "./api";

export function Actions({
  action,
  changes,
  busy,
  batch = false,
  run,
}: {
  action: Action;
  changes: Change[];
  busy: boolean;
  batch?: boolean;
  run: (changes: Change[], mode: Mode) => void;
}) {
  const { t } = useTranslation();
  const Icon = action === "install" ? ArrowDownToLine : ArrowUpRight;
  return (
    <button
      type="button"
      className={
        action === "install" ? "app-button-primary" : "app-button-secondary"
      }
      disabled={busy || !changes.length}
      onClick={() => run(changes, "direct")}
    >
      <Icon size={14} aria-hidden="true" />
      {batch
        ? t("applications.installBatch", { count: changes.length })
        : t(`applications.${action}`)}
    </button>
  );
}
