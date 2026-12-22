import { useEffect, useState, type ReactNode } from "react";
import { Pin, Plus, RefreshCw } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { CardActionMenu } from "../../../components/CardActionMenu";
import {
  MachineList,
  type MachineListItem,
} from "../../../components/MachineList";
import { SidebarSettingsPage } from "../../../components/SidebarSettingsPage";
import { getErrorMessage } from "../../../lib/error";
import { openPathInVscode } from "../../../lib/openInVscode";
import { VscodeButton } from "../../../components/VscodeButton";
import { detectHerdr } from "../lib/herdrToolsApi";
import {
  machineConfigPath,
  manageMachine,
  type Interactive,
  type Machine,
} from "./api";
import { MachineAddDialog } from "./MachineAddDialog";
import { forgetMachinePin, type useMachinePins } from "./useMachinePins";
import { machineStatus } from "./machineStatus";

function recoveryCommand(session: string, action: Interactive) {
  const args = ["machine", action.action];
  if (action.action === "add") {
    if (action.input.name) args.push("--name", action.input.name);
    if (action.input.session) args.push("--session", action.input.session);
    if (action.input.install) args.push("--install");
    args.push("--", action.input.target);
  } else args.push(action.machine.name);
  const windows = /Windows/i.test(navigator.userAgent);
  const quote = (value: string) =>
    `'${value.replaceAll("'", windows ? "''" : "'\\''")}'`;
  const nativeSession = session.replace(/^hc:/, "");
  const prefix = windows
    ? `$env:HC_SESSION=${quote(nativeSession)}; `
    : `HC_SESSION=${quote(nativeSession)} `;
  return `${prefix}hc ${args.map(quote).join(" ")}`;
}

type Dialog =
  | { kind: "add" }
  | { kind: "rename" | "remove" | "update"; machine: Machine }
  | { kind: "terminal"; action: Interactive }
  | { kind: "details"; row: MachineListItem & { remote?: Machine } };

export function MachineManagerPanel({
  session,
  machines,
  pins,
  localRunning,
  error,
  onChange,
  onUse,
  onBack,
  refresh,
  addOnly = false,
  renderTerminal,
}: {
  session: string;
  machines: Machine[];
  pins: ReturnType<typeof useMachinePins>;
  localRunning: boolean;
  error?: string;
  onChange: (machines: Machine[]) => void;
  onUse: (machine: Machine) => void;
  onBack: () => void;
  refresh: () => void;
  addOnly?: boolean;
  renderTerminal: (action: Interactive) => ReactNode;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<Dialog | null>(
    addOnly ? { kind: "add" } : null,
  );
  const [name, setName] = useState("");
  const [failure, setFailure] = useState("");
  const [reconnecting, setReconnecting] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [version, setVersion] = useState("");
  useEffect(() => {
    if (addOnly) return;
    let stale = false;
    void detectHerdr()
      .then((value) => {
        if (!stale) setVersion(value?.version ?? "");
      })
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [addOnly, session]);

  function close() {
    setDialog(null);
    setFailure("");
    setCopied(false);
    refresh();
    if (addOnly) onBack();
  }
  async function apply(action: Parameters<typeof manageMachine>[1]) {
    try {
      onChange(await manageMachine(session, action));
      setFailure("");
      return true;
    } catch (cause) {
      setFailure(getErrorMessage(cause, t("common.error")));
      refresh();
      return false;
    }
  }
  const terminal = dialog?.kind === "terminal" ? dialog.action : undefined;

  function pinButton(machine: Machine) {
    const pinned = pins.has(machine);
    const label = t(pinned ? "herdr.unpinAgent" : "herdr.pinAgent");
    return (
      <button
        type="button"
        className="app-button-ghost inline-flex size-6 shrink-0 items-center justify-center p-0 text-muted aria-pressed:text-accent"
        title={label}
        aria-label={`${label} ${machine.name}`}
        aria-pressed={pinned}
        onClick={async () => {
          try {
            await pins.toggle(machine);
            setFailure("");
          } catch (cause) {
            setFailure(getErrorMessage(cause, t("common.error")));
          }
        }}
      >
        <Pin
          size={14}
          fill={pinned ? "currentColor" : "none"}
          aria-hidden="true"
        />
      </button>
    );
  }

  const rows: (MachineListItem & { remote?: Machine })[] = [
    {
      id: "local",
      name: t("herdr.remote.local"),
      local: true,
      online: localRunning,
      status: t(localRunning ? "applications.online" : machineStatus()),
    },
    ...machines.map((remote) => ({
      id: JSON.stringify([remote.id, remote.session, remote.name]),
      name: remote.name,
      local: false,
      online: remote.state === "connected",
      status: t(
        remote.state === "connected"
          ? "applications.online"
          : remote.state === "unreachable" || remote.state === "disconnected"
            ? "applications.offline"
            : machineStatus(remote.state),
      ),
      remote,
    })),
  ];

  return (
    <>
      {!addOnly && (
        <SidebarSettingsPage title={t("herdr.remote.manage")} onBack={onBack}>
          <div className="mb-2 flex items-center justify-end gap-1.5">
            <VscodeButton
              variant="ghost"
              label={t("herdr.remote.sshConfigLabel")}
              title={t("herdr.remote.openSshConfig")}
              ariaLabel={t("herdr.remote.openSshConfig")}
              onOpen={() => openPathInVscode("~/.ssh/config")}
            />
            <VscodeButton
              key={session}
              variant="ghost"
              label={t("herdr.remote.coreConfigLabel")}
              title={t("herdr.remote.openCoreConfig")}
              ariaLabel={t("herdr.remote.openCoreConfig")}
              onOpen={async () => {
                const path = await machineConfigPath(session);
                if (!path) throw new Error(t("herdr.remote.noCoreConfig"));
                await openPathInVscode(path);
              }}
            />
            <button
              type="button"
              className="app-button-ghost p-1.5"
              aria-label={t("common.retry")}
              onClick={refresh}
            >
              <RefreshCw size={14} />
            </button>
          </div>
          {(error || (!dialog && failure)) && (
            <p role="alert" className="mb-3 break-words text-xs text-danger">
              {failure || error}
            </p>
          )}
          <ul className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-bg-secondary">
            <MachineList
              machines={rows}
              selectedId={dialog?.kind === "details" ? dialog.row.id : null}
              buttonClassName="applications-sidebar-item min-w-0 text-xs"
              onSelect={(id) => {
                const row = rows.find((item) => item.id === id);
                if (row) setDialog({ kind: "details", row });
              }}
              renderRow={({ remote: machine }, { button }) => (
                <li className="flex min-w-0 items-center gap-1 p-1">
                  {button}
                  {machine && pinButton(machine)}
                  {machine && (
                    <CardActionMenu
                      label={machine.name}
                      triggerClassName="h-6 w-6 shrink-0"
                      actions={[
                        {
                          key: "reconnect",
                          label: t("herdr.remote.reconnect"),
                          disabled: !!reconnecting,
                          onSelect: () => {
                            setReconnecting(machine.name);
                            void apply({
                              action: "reconnect",
                              machine,
                            }).finally(() => setReconnecting(undefined));
                          },
                        },
                        {
                          key: "login",
                          label: t("herdr.remote.login"),
                          onSelect: () =>
                            setDialog({
                              kind: "terminal",
                              action: { action: "login", machine },
                            }),
                        },
                        {
                          key: "update",
                          label: t("herdr.remote.update"),
                          onSelect: () =>
                            setDialog({ kind: "update", machine }),
                        },
                        {
                          key: "rename",
                          label: t("herdr.remote.rename"),
                          separatorBefore: true,
                          onSelect: () => {
                            setName(machine.name);
                            setDialog({ kind: "rename", machine });
                          },
                        },
                        {
                          key: "remove",
                          label: t("herdr.remote.remove"),
                          danger: true,
                          onSelect: () =>
                            setDialog({ kind: "remove", machine }),
                        },
                      ]}
                    />
                  )}
                </li>
              )}
            />
            <li className="p-2">
              <button
                type="button"
                className="app-button-ghost inline-flex items-center gap-1 px-1.5 py-1 text-xs"
                onClick={() => setDialog({ kind: "add" })}
              >
                <Plus size={14} />
                {t("herdr.remote.add")}
              </button>
            </li>
          </ul>
        </SidebarSettingsPage>
      )}
      {dialog?.kind === "details" && (
        <AppDialog title={dialog.row.name} onClose={() => setDialog(null)}>
          <div className="space-y-2 break-words text-sm text-secondary">
            <p>{dialog.row.status}</p>
            {dialog.row.remote ? (
              <>
                <p>{dialog.row.remote.target}</p>
                {dialog.row.remote.session && (
                  <p>Herdr Core / {dialog.row.remote.session}</p>
                )}
                {dialog.row.remote.version && (
                  <p>HC {dialog.row.remote.version}</p>
                )}
                {dialog.row.remote.temporary && (
                  <p>{t("herdr.remote.temporary")}</p>
                )}
                {dialog.row.remote.why && <p>{dialog.row.remote.why}</p>}
                {dialog.row.remote.keeps_running_after_logout === false && (
                  <p className="text-warning">
                    {t("herdr.remote.logoutStops")}
                  </p>
                )}
              </>
            ) : (
              version && <p>HC {version}</p>
            )}
          </div>
        </AppDialog>
      )}
      {dialog?.kind === "add" && (
        <MachineAddDialog
          session={session}
          machines={machines}
          onClose={close}
          onAdded={onChange}
          onUse={(machine) => {
            onUse(machine);
            onBack();
          }}
          onTerminal={(input) =>
            setDialog({ kind: "terminal", action: { action: "add", input } })
          }
        />
      )}
      {dialog &&
        (dialog.kind === "rename" ||
          dialog.kind === "remove" ||
          dialog.kind === "update") && (
          <ConfirmDialog
            open
            title={t(`herdr.remote.${dialog.kind}`)}
            confirmLabel={t(
              dialog.kind === "rename"
                ? "common.save"
                : `herdr.remote.${dialog.kind}`,
            )}
            confirmDisabled={
              dialog.kind === "rename" &&
              (!name.trim() || name.trim() === dialog.machine.name)
            }
            tone={dialog.kind === "remove" ? "danger" : "warning"}
            message={t(`herdr.remote.${dialog.kind}Help`, {
              machine: dialog.machine.name,
            })}
            onClose={close}
            onConfirm={async () => {
              if (dialog.kind === "update") {
                setDialog({
                  kind: "terminal",
                  action: { action: "update", machine: dialog.machine },
                });
                // Keep the successor dialog open when ConfirmDialog completes.
                return false;
              }
              const action =
                dialog.kind === "rename"
                  ? {
                      action: "rename" as const,
                      machine: dialog.machine,
                      name: name.trim(),
                    }
                  : {
                      action: "remove" as const,
                      machine: dialog.machine,
                      confirmed: true as const,
                    };
              if (!(await apply(action))) return false;
              if (action.action === "remove") {
                try {
                  await forgetMachinePin(session, action.machine);
                } catch {
                  // The machine is already removed. Never retry its removal for a storage error.
                }
              }
            }}
          >
            {dialog.kind === "rename" && (
              <input
                className="app-input w-full"
                aria-label={t("herdr.remote.name")}
                maxLength={32}
                value={name}
                onChange={(event) => setName(event.target.value)}
              />
            )}
            {failure && (
              <p role="alert" className="mt-2 break-words text-xs text-danger">
                {failure}
              </p>
            )}
          </ConfirmDialog>
        )}
      {terminal && (
        <AppDialog
          title={t("herdr.remote.connectionTerminal")}
          className="max-w-3xl"
          onClose={close}
          closeOnBackdrop={false}
        >
          <div className="flex h-[22rem] max-h-[46vh] min-h-0 flex-col overflow-hidden rounded border border-border">
            {renderTerminal(terminal)}
          </div>
          <div className="mt-3 flex justify-end">
            <button
              type="button"
              className="app-button-ghost px-2 py-1 text-xs"
              onClick={() => {
                void writeText(recoveryCommand(session, terminal))
                  .then(() => setCopied(true))
                  .catch((error) =>
                    setFailure(getErrorMessage(error, t("common.error"))),
                  );
              }}
            >
              {t(
                copied
                  ? "terminal.selectionCopied"
                  : "herdr.remote.copyCommand",
              )}
            </button>
          </div>
          {failure && (
            <p role="alert" className="break-words text-xs text-danger">
              {failure}
            </p>
          )}
        </AppDialog>
      )}
    </>
  );
}
