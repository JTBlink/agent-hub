import { useState } from "react";
import { Check, RotateCcw, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import { targetLabel } from "./definitions";
import { receipts, type Run } from "./engine";

export function RunHistory({
  run,
  retry,
  blocked,
  busy,
  error,
}: {
  run: Run;
  retry?: () => void;
  blocked: boolean;
  busy: boolean;
  error: string;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const [confirm, setConfirm] = useState(false);
  const failed = run.events.at(-1);
  return (
    <>
      {run.recovery && (
        <p className="wf-muted">
          {t("attempt", { count: run.recovery.attempt })} · {t("retrySource")}{" "}
          {run.recovery.source}
        </p>
      )}
      {receipts(run).map((e, i) => (
        <div className="wf-event" key={e.request}>
          {["failed", "rejected", "cancelled"].includes(e.result) ? (
            <X size={17} />
          ) : (
            <Check size={17} />
          )}
          <div className="wf-fill">
            <strong>{run.plan.steps.find((s) => s.id === e.node)?.name}</strong>
            {i < (run.recovery?.completed.length ?? 0) && (
              <small> · {t("carried")}</small>
            )}
            {e.binding && <p>{targetLabel(e.binding, t)}</p>}
            {e.note && <p className="wf-wrap">{e.note}</p>}
            <small>
              {new Date(e.at).toLocaleString()} · {e.request}
            </small>
          </div>
          <span>{t(e.result)}</span>
        </div>
      ))}
      {retry && failed?.binding && (
        <div className="wf-actions">
          {blocked ? (
            <p>{t("pendingRun")}</p>
          ) : (
            <button
              className="app-button-primary"
              onClick={() => setConfirm(true)}
            >
              <RotateCcw size={14} />
              {t("retryStep")}
            </button>
          )}
          {confirm && (
            <AppDialog
              title={t("retryStep")}
              busy={busy}
              onClose={() => setConfirm(false)}
            >
              <div className="wf-confirm">
                <strong>
                  v{run.version} · {targetLabel(failed.binding, t)}
                </strong>
                <p>{t("retryHint")}</p>
                {error && <p role="alert">{error}</p>}
                <div className="wf-actions">
                  <button
                    className="app-button-secondary"
                    disabled={busy}
                    onClick={() => setConfirm(false)}
                  >
                    {t("cancel")}
                  </button>
                  <button
                    className="app-button-primary"
                    disabled={blocked || busy}
                    onClick={retry}
                  >
                    {t("retryCreate")}
                  </button>
                </div>
              </div>
            </AppDialog>
          )}
        </div>
      )}
    </>
  );
}
