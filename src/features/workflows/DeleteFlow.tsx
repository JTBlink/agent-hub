import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { hasPendingRun, type Flow, type Run } from "./engine";

export function DeleteFlow({
  flow,
  runs,
  disabled,
  error,
  remove,
}: {
  flow: Flow;
  runs: Run[];
  disabled: boolean;
  error: string;
  /** Resolves to false when nothing was deleted. */
  remove: () => Promise<boolean>;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const [confirm, setConfirm] = useState(false);
  const [failed, setFailed] = useState(false);
  const pending = hasPendingRun(runs, flow.id);
  const label = t("deleteFlow");
  return (
    <>
      <button
        type="button"
        className="app-button-ghost"
        aria-label={label}
        title={pending ? t("pendingRun") : label}
        disabled={disabled || pending}
        onClick={() => {
          setFailed(false);
          setConfirm(true);
        }}
      >
        <Trash2 size={15} />
      </button>
      <ConfirmDialog
        open={confirm}
        title={label}
        confirmLabel={t("deleteFlowConfirm")}
        confirmDisabled={pending}
        message={
          <>
            <strong className="mb-2 block [overflow-wrap:anywhere]">
              {flow.draft.name}
            </strong>
            {t("deleteFlowHint", {
              versions: flow.versions.length,
              runs: runs.filter((r) => r.flowId === flow.id).length,
            })}
          </>
        }
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          const removed = await remove();
          setFailed(!removed);
          return removed ? undefined : false;
        }}
      >
        {failed && error && <p role="alert">{error}</p>}
      </ConfirmDialog>
    </>
  );
}
