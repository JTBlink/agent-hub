import { useTranslation } from "react-i18next";
import {
  buildToolsWorkflowId,
  type Batch,
  type Change,
  type Mode,
} from "./api";

export function History({
  batches,
  busy,
  run,
}: {
  batches: Batch[];
  busy: boolean;
  run: (changes: Change[], mode: Mode, session: string) => void;
}) {
  const { t } = useTranslation();
  if (!batches.length)
    return (
      <p className="app-panel p-3 text-sm text-muted">
        {t("applications.noHistory")}
      </p>
    );
  return (
    <div className="app-panel divide-y divide-border-subtle">
      {batches.map((batch, index) => {
        const failed = batch.records.filter((item) => item.status === "failed");
        const unresolved = failed.filter(
          (item) =>
            item.change.app_id !== buildToolsWorkflowId &&
            !batches
              .slice(0, index)
              .some(
                (newer) =>
                  newer.session === batch.session &&
                  newer.records.some(
                    (result) =>
                      result.change.target_id === item.change.target_id &&
                      result.change.app_id === item.change.app_id &&
                      result.status !== "failed",
                  ),
              ),
        );
        return (
          <details
            key={batch.id}
            open={index === 0 || undefined}
            className="p-3"
          >
            <summary className="cursor-pointer break-words font-medium">
              {new Date(batch.started_at).toLocaleString()} ·{" "}
              {t(`applications.${batch.mode}`)} ·{" "}
              {t("applications.failedCount", { count: failed.length })}
            </summary>
            <ul className="my-2 space-y-2">
              {batch.records.map((item) => (
                <li
                  className="app-panel-muted p-2.5"
                  key={`${item.change.target_id}/${item.change.app_id}`}
                >
                  <div className="flex flex-wrap justify-between gap-2">
                    <span>
                      {item.target_name === "Local" &&
                      item.change.target_id === "local"
                        ? t("applications.local")
                        : item.target_name}{" "}
                      · {item.app_name}
                    </span>
                    <span
                      className={
                        item.status === "failed" ? "text-danger" : "text-muted"
                      }
                    >
                      {t(`applications.status.${item.status}`)}
                    </span>
                  </div>
                  {item.details && (
                    <pre className="mt-1 whitespace-pre-wrap break-words text-xs text-muted">
                      {item.details}
                    </pre>
                  )}
                </li>
              ))}
            </ul>
            {unresolved.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="app-button-secondary"
                  disabled={busy}
                  onClick={() =>
                    run(
                      unresolved.map((item) => item.change),
                      "direct",
                      batch.session,
                    )
                  }
                >
                  {t("applications.retryDirect")}
                </button>
              </div>
            )}
          </details>
        );
      })}
    </div>
  );
}
