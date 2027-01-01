import { useState } from "react";
import { useVolumes } from "./useVolumes";
import { setLogin, setMount, type Drive } from "./volumeApi";
import { HardDrive, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cloudSyncEnabled } from "@app/cloud-sync";
import { ToggleSwitch } from "../../components/ToggleSwitch";
import { ConfirmDialog } from "../../components/ConfirmDialog";
export default function Volumes() {
  const { t } = useTranslation();
  const { status, busy, error, refresh, change } = useVolumes();
  const [remove, setRemove] = useState<{ drive: Drive; revision: string }>();
  return (
    <section className="min-w-0 flex-1 space-y-4">
      <header className="workbench-document-header flex flex-wrap items-center justify-between gap-2">
        <h1 className="app-page-title">{t("toolbox.volumes")}</h1>
        <button
          type="button"
          className="app-button-ghost"
          disabled={busy}
          onClick={() => void refresh()}
        >
          <RefreshCw
            aria-hidden
            size={14}
            className={busy ? "motion-safe:animate-spin" : ""}
          />
          {t("toolbox.refresh")}
        </button>
      </header>
      {error && !remove && (
        <div
          role="alert"
          className="break-words rounded-lg bg-danger-bg p-3 text-sm text-danger"
        >
          {error}
        </div>
      )}
      {status && (
        <>
          {status.supported ? (
            <div className="flex items-center justify-between gap-4 rounded-xl border border-border bg-surface p-4">
              <div>
                <h2 className="text-sm font-medium text-primary">
                  {t("toolbox.login")}
                </h2>
                <p className="mt-1 text-xs leading-5 text-secondary">
                  {t(status.login_stale ? "toolbox.stale" : "toolbox.local")}
                </p>
                {status.login_stale && (
                  <button
                    type="button"
                    disabled={busy || !!error}
                    className="app-button-secondary mt-2"
                    onClick={() => void change(() => setLogin(true))}
                  >
                    {t("toolbox.repair")}
                  </button>
                )}
              </div>
              <ToggleSwitch
                title={t("toolbox.login")}
                disabled={busy || !!error}
                checked={status.login}
                onChange={() => void change(() => setLogin(!status.login))}
              />
            </div>
          ) : (
            <p role="status" className="text-sm text-secondary">
              {t("toolbox.unsupported")}
            </p>
          )}
          <div>
            <h2 className="text-sm font-semibold text-primary">
              {t("toolbox.selection")}
            </h2>
            <p className="mt-1 text-xs leading-5 text-secondary">
              {t(cloudSyncEnabled ? "toolbox.shared" : "toolbox.private")}
            </p>
          </div>
          <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
            {status.drives.map((drive) => (
              <DriveRow
                key={drive.uuid}
                drive={drive}
                supported={status.supported}
                disabled={busy || !!error}
                onClick={() =>
                  drive.selected
                    ? setRemove({ drive, revision: status.revision })
                    : void change(() =>
                        setMount(drive.uuid, true, status.revision),
                      )
                }
              />
            ))}
            {!status.drives.length && (
              <li className="px-4 py-8 text-center text-sm text-muted">
                {t("toolbox.empty")}
              </li>
            )}
          </ul>
        </>
      )}
      {remove && (
        <ConfirmDialog
          open
          title={t("toolbox.removeTitle")}
          message={t("toolbox.removeMessage", { name: remove.drive.name })}
          confirmLabel={t("toolbox.remove")}
          onClose={() => setRemove(undefined)}
          onConfirm={() =>
            change(() => setMount(remove.drive.uuid, false, remove.revision))
          }
        >
          {error && (
            <p role="alert" className="break-words text-sm text-danger">
              {error}
            </p>
          )}
        </ConfirmDialog>
      )}
    </section>
  );
}

function DriveRow({
  drive,
  supported,
  disabled,
  onClick,
}: {
  drive: Drive;
  supported: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <HardDrive
        aria-hidden
        size={18}
        className={drive.selected ? "text-accent" : "text-muted"}
      />
      <div className="min-w-0 flex-1 basis-52">
        <div className="flex flex-wrap items-center gap-2">
          <strong className="break-all text-sm font-medium text-primary">
            {drive.name}
          </strong>
          <span className="rounded bg-bg-secondary px-2 py-0.5 text-xs text-secondary">
            {t(
              !drive.connected
                ? "toolbox.offline"
                : drive.mount_point
                  ? "toolbox.ready"
                  : "toolbox.idle",
            )}
          </span>
        </div>
        <p className="mt-1 break-all font-mono text-xs text-muted">
          {drive.mount_point && <>{drive.mount_point} · </>}
          {drive.uuid}
        </p>
      </div>
      {supported && (
        <button
          type="button"
          className={
            drive.selected ? "app-button-ghost" : "app-button-secondary"
          }
          disabled={disabled}
          onClick={onClick}
        >
          {t(drive.selected ? "toolbox.remove" : "toolbox.add")}
          <span className="sr-only"> {drive.name}</span>
        </button>
      )}
    </li>
  );
}
