import { useTranslation } from "react-i18next";
import type {
  AutomationDraft,
  AutomationExecutionDevice,
  AutomationSyncScope,
  AutomationTask,
} from "../lib/tauri";
import { ThemedSelect } from "./ThemedSelect";

export function AutomationSyncField({
  task,
  scope,
  remote,
  busy,
  localName,
  executionDevices,
  update,
}: {
  task?: AutomationTask;
  scope: AutomationSyncScope;
  remote?: AutomationExecutionDevice;
  busy: boolean;
  localName?: string;
  executionDevices: AutomationExecutionDevice[];
  update: (patch: Partial<AutomationDraft>) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-2">
      <label className="block space-y-2">
        <span className="text-xs font-medium text-muted">
          {t("automation.syncScope.label")}
        </span>
        <ThemedSelect
          aria-label={t("automation.syncScope.label")}
          value={scope}
          disabled={busy}
          onChange={(e) =>
            update({
              sync_scope: e.target.value as AutomationSyncScope,
              execution_device: task?.definition?.execution_device,
            })
          }
          className="app-input w-full"
        >
          {(["backup", "local", "shared"] as const).map((value) => (
            <option key={value} value={value}>
              {t(`automation.syncScope.${value}`)}
            </option>
          ))}
        </ThemedSelect>
      </label>
      <p className="text-xs leading-5 text-muted">
        {t(`automation.syncScope.${scope}Help`)}
      </p>
      {(!task || task.is_package) && (
        <>
          <label className="block space-y-2">
            <span className="text-xs font-medium text-muted">
              {t("automation.syncScope.device")}
            </span>
            <ThemedSelect
              aria-label={t("automation.syncScope.device")}
              className="app-input w-full"
              disabled={busy || scope === "local" || task?.status === "running"}
              value={remote?.id ?? ""}
              onChange={(e) =>
                update({
                  ...(e.target.value ? { sync_scope: "shared" as const } : {}),
                  execution_device:
                    executionDevices.find(
                      (device) => device.id === e.target.value,
                    ) ?? task?.definition?.execution_device,
                })
              }
            >
              <option value="">{localName || t("automation.localHost")}</option>
              {!executionDevices.length && (
                <option disabled value="empty">
                  {t("automation.syncScope.noPeers")}
                </option>
              )}
              {executionDevices.map((device) => (
                <option value={device.id} key={device.id}>
                  {device.name} · {device.id.slice(0, 6)}
                </option>
              ))}
            </ThemedSelect>
          </label>
        </>
      )}
      {task &&
        scope !== (task.definition?.sync_scope ?? "shared") &&
        (task.definition?.sync_scope ?? "shared") === "shared" && (
          <p className="text-xs leading-5 text-secondary">
            {t("automation.syncScope.stopSharing")}
          </p>
        )}
    </div>
  );
}
