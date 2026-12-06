import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../../lib/error";
import * as api from "../api";

export function HerdrCoreUpdates({ onUpdated }: { onUpdated?: () => void }) {
  const { t, i18n } = useTranslation();
  const [installation, setInstallation] =
    useState<api.HerdrInstallation | null>();
  const [checked, setChecked] = useState<{
    result: api.HerdrUpdate;
    at: Date;
  }>();
  const [busy, setBusy] = useState<"checking" | "updating">();
  const [updated, setUpdated] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const fallback = t("common.error");
  const run = useCallback(
    async (action: "checking" | "updating", job: () => Promise<void>) => {
      if (pending.current) return;
      pending.current = true;
      setBusy(action);
      setError("");
      setUpdated(false);
      try {
        await job();
      } catch (cause) {
        setError(getErrorMessage(cause, fallback));
      } finally {
        pending.current = false;
        setBusy(undefined);
      }
    },
    [fallback],
  );
  const check = useCallback(
    () =>
      run("checking", async () => {
        setChecked(undefined);
        const detected = await api.detectHerdr();
        setInstallation(detected);
        if (detected) {
          const result = await api.checkHerdrUpdate();
          setChecked({ result, at: new Date() });
        }
      }),
    [run],
  );
  useEffect(() => {
    void check();
    const timer = window.setInterval(() => void check(), 60 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [check]);

  const result = checked?.result;
  const canUpdate =
    result?.has_update && (result.managed || result.self_update);
  const status = busy
    ? t(`herdr.coreUpdates.${busy}`)
    : updated
      ? t("herdr.coreUpdated")
      : installation === null
        ? t("herdr.coreUpdates.missing")
        : result?.has_update
          ? t("herdr.coreUpdates.available", { version: result.latest_version })
          : checked
            ? t("herdr.upToDate")
            : "";
  return (
    <section className="mt-4 space-y-1 border-t border-border-subtle pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-xs font-medium text-primary">
          {installation ? `Herdr Core ${installation.version}` : "Herdr Core"}
        </h3>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {result && canUpdate && (
            <button
              type="button"
              className="app-button-primary px-2 py-1 text-xs"
              disabled={!!busy}
              onClick={() =>
                void run("updating", async () => {
                  setInstallation(await api.updateHerdr(result.latest_version));
                  setChecked(undefined);
                  setUpdated(true);
                  onUpdated?.();
                })
              }
            >
              {t("herdr.updateVersion", { version: result.latest_version })}
            </button>
          )}
          <button
            type="button"
            className="app-button-secondary px-2 py-1 text-xs"
            disabled={!!busy}
            onClick={() => void check()}
          >
            {t("herdr.checkUpdate")}
          </button>
        </div>
      </div>
      <div role="status" className="text-xs leading-relaxed text-muted">
        <div className="flex flex-wrap gap-x-2">
          {status && <span>{status}</span>}
          {checked && (
            <time dateTime={checked.at.toISOString()}>
              {t("herdr.coreUpdates.checkedAt", {
                time: checked.at.toLocaleTimeString(i18n?.language, {
                  hour: "numeric",
                  minute: "2-digit",
                }),
              })}
            </time>
          )}
        </div>
        {result?.has_update && !canUpdate && (
          <p>{t("herdr.coreUpdates.external")}</p>
        )}
      </div>
      {error && (
        <p role="alert" className="break-words text-xs text-danger">
          {error}
        </p>
      )}
    </section>
  );
}
