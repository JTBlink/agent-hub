import { useCallback, useEffect, useState } from "react";
import { Monitor, Plus, RefreshCw } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { CardActionMenu } from "../../../components/CardActionMenu";
import { SidebarSettingsPage } from "../../../components/SidebarSettingsPage";
import { TerminalPane } from "../../../components/terminal/TerminalPane";
import { getErrorMessage } from "../../../lib/error";
import { openPathInVscode } from "../../../lib/openInVscode";
import { VscodeButton } from "../../../components/VscodeButton";
import { cn } from "../../../utils";
import { detectHerdr } from "../lib/herdrToolsApi";
import {
  machineTerminal,
  manageMachine,
  type Interactive,
  type Machine,
} from "./api";
import { MachineAddDialog } from "./MachineAddDialog";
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
  | { kind: "terminal"; action: Interactive };

export function MachineManager({
  session,
  machines,
  localRunning,
  error,
  onChange,
  onUse,
  onBack,
  refresh,
  addOnly = false,
}: {
  session: string;
  machines: Machine[];
  localRunning: boolean;
  error?: string;
  onChange: (machines: Machine[]) => void;
  onUse: (machine: Machine) => void;
  onBack: () => void;
  refresh: () => void;
  addOnly?: boolean;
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
  const createSession = useCallback<
    NonNullable<React.ComponentProps<typeof TerminalPane>["createSession"]>
  >(
    (size, onEvent) => {
      if (!terminal)
        return Promise.reject(new Error("Machine action is unavailable"));
      return machineTerminal(session, terminal, size, onEvent);
    },
    [session, terminal],
  );

  return (
    <>
      {!addOnly && (
        <SidebarSettingsPage title={t("herdr.remote.manage")} onBack={onBack}>
          <div className="mb-2 flex items-center justify-end gap-1.5">
            <VscodeButton
              iconOnly
              title={t("herdr.remote.openSshConfig")}
              ariaLabel={t("herdr.remote.openSshConfig")}
              onOpen={() => openPathInVscode("~/.ssh/config")}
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
            <li className="flex items-center gap-2 px-2.5 py-2.5 text-xs">
              <Monitor size={15} className="shrink-0 text-muted" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{t("herdr.remote.local")}</p>
                <p className="text-muted">
                  {[
                    t(machineStatus(localRunning ? "connected" : "unknown")),
                    version && `HC ${version}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  localRunning ? "bg-success" : "bg-muted",
                )}
                aria-hidden
              />
            </li>
            {machines.map((machine) => (
              <li
                key={machine.name}
                className="flex flex-wrap items-center gap-2 px-2.5 py-2.5"
              >
                <span
                  className={cn(
                    "size-1.5 shrink-0 rounded-full",
                    machine.state === "connected" ? "bg-success" : "bg-muted",
                  )}
                  aria-hidden
                />
                <div className="min-w-24 flex-1 text-xs">
                  <p className="truncate font-medium" title={machine.name}>
                    {machine.name}
                  </p>
                  <p className="truncate text-muted" title={machine.target}>
                    {machine.target}
                  </p>
                  <p className="break-words text-muted">
                    {[
                      t(machineStatus(machine.state)),
                      machine.session && machine.session !== "default"
                        ? machine.session
                        : null,
                      machine.version ? `HC ${machine.version}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {machine.temporary && (
                    <p className="text-muted">{t("herdr.remote.temporary")}</p>
                  )}
                  {machine.why && (
                    <p className="break-words text-muted">{machine.why}</p>
                  )}
                  {machine.keeps_running_after_logout === false && (
                    <p className="text-warning">
                      {t("herdr.remote.logoutStops")}
                    </p>
                  )}
                </div>
                <div className="ml-auto flex shrink-0 gap-1 text-xs">
                  <button
                    type="button"
                    className="app-button-ghost px-1.5 py-1"
                    title={t("herdr.remote.rename")}
                    aria-label={`${t("herdr.remote.rename")} ${machine.name}`}
                    onClick={() => {
                      setName(machine.name);
                      setDialog({ kind: "rename", machine });
                    }}
                  >
                    {t("herdr.remote.renameShort")}
                  </button>
                  <button
                    type="button"
                    className="app-button-ghost px-1.5 py-1"
                    title={t("herdr.remote.remove")}
                    aria-label={`${t("herdr.remote.remove")} ${machine.name}`}
                    onClick={() => setDialog({ kind: "remove", machine })}
                  >
                    {t("herdr.remote.removeShort")}
                  </button>
                  <CardActionMenu
                    label={machine.name}
                    triggerClassName="h-6 w-6"
                    actions={[
                      {
                        key: "reconnect",
                        label: t("herdr.remote.reconnect"),
                        disabled: !!reconnecting,
                        onSelect: () => {
                          setReconnecting(machine.name);
                          void apply({ action: "reconnect", machine }).finally(
                            () => setReconnecting(undefined),
                          );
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
                        onSelect: () => setDialog({ kind: "update", machine }),
                      },
                    ]}
                  />
                </div>
              </li>
            ))}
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
            <TerminalPane
              projectId=""
              createSession={createSession}
              active
              onReady={() => {}}
              onExit={refresh}
            />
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
