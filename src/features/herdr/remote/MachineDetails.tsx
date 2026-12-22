import { useRef, useLayoutEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Check, LogIn, RefreshCw, Trash2, Upload } from "lucide-react";
import { getErrorMessage } from "../../../lib/error";
import type { MachineUpdate } from "./useMachineUpdates";
import type { Machine, SshHost, manageMachine, Interactive } from "./api";

import { machineEndpoint } from "./useSshHosts";
import { MachineFacts } from "./MachineFacts";

export function MachineDetails({
  source,
  revision,
  machine,
  hosts,
  versionHint,
  upToDate,
  update,
  onUpdate,
  apply,
  onTerminal,
}: {
  source: string;
  revision: number;
  machine: Machine;
  hosts: SshHost[];
  versionHint?: ReactNode;
  upToDate: boolean;
  update?: MachineUpdate;
  onUpdate: () => void;
  apply: (action: Parameters<typeof manageMachine>[1]) => Promise<boolean>;
  onTerminal: (action: Interactive) => void;
}) {
  const { t } = useTranslation();
  const updating = update?.state === "updating";
  const [name, setName] = useState(machine.name);
  const [confirmation, setConfirm] = useState<"remove" | "update">();
  const confirm =
    confirmation === "update" && (upToDate || updating)
      ? undefined
      : confirmation;
  const updateButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const previous = useRef(confirm);
  useLayoutEffect(() => {
    if (confirm) cancelButton.current?.focus();
    else if (previous.current)
      (previous.current === "update"
        ? updateButton
        : removeButton
      ).current?.focus();
    previous.current = confirm;
  }, [confirm]);
  const { address, user, port } = machineEndpoint(machine.target, hosts);
  const fields = [
    [
      t("herdr.remote.sshTarget"),
      machine.target === address ? null : machine.target,
    ],
    [t("herdr.remote.sshUser"), user],
    [t("herdr.remote.port"), port],
    [t("herdr.remote.coreSession"), machine.session || "default"],
    [
      t("herdr.remote.coreVersion"),
      updating ? (
        <span role="status">{versionHint}</span>
      ) : upToDate ? (
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
          {machine.version}
          <span className="inline-flex items-center gap-1 font-sans text-xs text-success">
            <Check size={14} aria-hidden />
            {t("herdr.remote.coreUpToDate")}
          </span>
        </span>
      ) : (
        (versionHint ?? machine.version)
      ),
    ],
  ] as const;
  return (
    <>
      <form
        className="space-y-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() && name.trim() !== machine.name)
            void apply({ action: "rename", machine, name: name.trim() });
        }}
      >
        <label className="block text-muted" htmlFor="machine-alias">
          {t("herdr.remote.name")}
        </label>
        <div className="flex gap-2">
          <input
            id="machine-alias"
            className="app-input min-w-0 flex-1"
            maxLength={32}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="app-button-secondary"
            disabled={updating || !name.trim() || name.trim() === machine.name}
          >
            {t("common.save")}
          </button>
        </div>
      </form>
      <MachineFacts
        source={source}
        machine={machine}
        sshAddress={address}
        revision={revision}
        fields={fields}
      />
      {machine.temporary && <p>{t("herdr.remote.temporary")}</p>}
      {machine.why && <p className="break-words text-warning">{machine.why}</p>}
      {machine.keeps_running_after_logout === false && (
        <p className="text-warning">{t("herdr.remote.logoutStops")}</p>
      )}
      {confirm ? (
        <div
          className="space-y-3 rounded-lg border border-border p-3"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setConfirm(undefined);
            }
          }}
        >
          <p className="break-words leading-relaxed">
            {t(`herdr.remote.${confirm}Help`, { machine: machine.name })}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              className="app-button-secondary"
              ref={cancelButton}
              onClick={() => setConfirm(undefined)}
            >
              {t("common.cancel")}
            </button>
            <button
              className={
                confirm === "remove"
                  ? "app-button-secondary text-danger"
                  : "app-button-primary"
              }
              onClick={async () => {
                if (confirm === "remove") {
                  await apply({ action: "remove", machine, confirmed: true });
                } else {
                  setConfirm(undefined);
                  onUpdate();
                }
              }}
            >
              {t(`herdr.remote.${confirm}`)}
            </button>
          </div>
        </div>
      ) : (
        <fieldset
          disabled={updating}
          className="flex min-w-0 flex-wrap gap-3 [&>button]:min-h-9"
        >
          <button
            className="app-button-secondary"
            onClick={() => void apply({ action: "reconnect", machine })}
          >
            <RefreshCw size={14} aria-hidden />
            {t("herdr.remote.reconnect")}
          </button>
          <button
            className="app-button-secondary"
            onClick={() => onTerminal({ action: "login", machine })}
          >
            <LogIn size={14} aria-hidden />
            {t("herdr.remote.login")}
          </button>
          {!upToDate && !updating && (
            <button
              className="app-button-secondary"
              ref={updateButton}
              onClick={() => setConfirm("update")}
            >
              <Upload size={14} aria-hidden />
              {t("herdr.remote.update")}
            </button>
          )}
          <button
            className="app-button-ghost text-danger"
            ref={removeButton}
            onClick={() => setConfirm("remove")}
          >
            <Trash2 size={14} aria-hidden />
            {t("herdr.remote.remove")}
          </button>
        </fieldset>
      )}
      {update?.state === "failed" && !confirm && (
        <p role="alert" className="break-words text-danger">
          {getErrorMessage(update.error, t("common.error"))}
        </p>
      )}
      {update?.state === "done" && !upToDate && !confirm && (
        <p role="status" className="text-success">
          {t("herdr.remote.updateDone", { machine: machine.name })}
        </p>
      )}
    </>
  );
}
