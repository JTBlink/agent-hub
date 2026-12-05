import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Plus, RefreshCw, Server } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { CardActionMenu } from "../../../components/CardActionMenu";
import { SidebarSettingsPage } from "../../../components/SidebarSettingsPage";
import { TerminalPane } from "../../../components/terminal/TerminalPane";
import { getErrorMessage } from "../../../lib/error";
import {
  machineTerminal,
  manageMachine,
  sshHosts,
  type Interactive,
  type Machine,
  type MachineInput,
} from "./api";
import { machineStatus } from "./machineStatus";

function recoveryCommand(session: string, action: Interactive) {
  const args = ["machine", action.action];
  if (action.action === "add") {
    if (action.input.name) args.push("--name", action.input.name);
    if (action.input.session) args.push("--session", action.input.session);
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
  error,
  onChange,
  onBack,
  refresh,
  addOnly = false,
}: {
  session: string;
  machines: Machine[];
  error?: string;
  onChange: (machines: Machine[]) => void;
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
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              className="app-button-ghost inline-flex items-center gap-1 px-1.5 py-1 text-xs"
              onClick={() => setDialog({ kind: "add" })}
            >
              <Plus size={14} />
              {t("herdr.remote.add")}
            </button>
            <button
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
          {!machines.length && !error && (
            <p className="text-xs text-muted">{t("herdr.remote.noMachines")}</p>
          )}
          <ul className="divide-y divide-border-subtle">
            {machines.map((machine) => (
              <li key={machine.name} className="flex items-start gap-2 py-3">
                <Server size={15} className="mt-0.5 shrink-0 text-muted" />
                <div className="min-w-0 flex-1 text-xs">
                  <p className="truncate font-medium" title={machine.name}>
                    {machine.name}
                  </p>
                  <p className="truncate text-muted" title={machine.target}>
                    {machine.target}
                  </p>
                  <p className="break-words text-muted">
                    {t(machineStatus(machine.state))} ·{" "}
                    {machine.session || "default"} · HC {machine.version}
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
                <CardActionMenu
                  label={machine.name}
                  actions={[
                    {
                      key: "rename",
                      label: t("herdr.remote.rename"),
                      onSelect: () => {
                        setName(machine.name);
                        setDialog({ kind: "rename", machine });
                      },
                    },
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
                    {
                      key: "remove",
                      label: t("herdr.remote.remove"),
                      danger: true,
                      separatorBefore: true,
                      onSelect: () => setDialog({ kind: "remove", machine }),
                    },
                  ]}
                />
              </li>
            ))}
          </ul>
        </SidebarSettingsPage>
      )}
      {dialog?.kind === "add" && (
        <MachineAddDialog
          session={session}
          onClose={close}
          onAdded={onChange}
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

function MachineAddDialog({
  session,
  onClose,
  onAdded,
  onTerminal,
}: {
  session: string;
  onClose: () => void;
  onAdded: (machines: Machine[]) => void;
  onTerminal: (input: MachineInput) => void;
}) {
  const { t } = useTranslation();
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const [remoteSession, setRemoteSession] = useState("");
  const [hosts, setHosts] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    void sshHosts()
      .then((hosts) => {
        if (!cancelled) setHosts(hosts);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);
  const input: MachineInput = {
    target: target.trim(),
    name: name.trim() || undefined,
    session: remoteSession.trim() || undefined,
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !input.target) return;
    setBusy(true);
    setError("");
    try {
      onAdded(await manageMachine(session, { action: "add", input }));
      onClose();
    } catch (cause) {
      setError(getErrorMessage(cause, t("common.error")));
    } finally {
      setBusy(false);
    }
  }
  const suggestions = hosts
    .filter(
      (host) =>
        host !== input.target &&
        host.toLowerCase().includes(input.target.toLowerCase()),
    )
    .slice(0, 8);
  return (
    <AppDialog title={t("herdr.remote.add")} busy={busy} onClose={onClose}>
      <form
        onSubmit={(event) => void submit(event)}
        className="flex flex-col gap-3 text-xs"
      >
        <label className="flex flex-col gap-1">
          {t("herdr.remote.sshTarget")}
          <input
            data-initial-focus
            className="app-input"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder="user@host:22"
            required
            maxLength={255}
            disabled={busy}
          />
        </label>
        {!!suggestions.length && (
          <ul
            aria-label={t("herdr.remote.sshHosts")}
            className="flex flex-wrap gap-1"
          >
            {suggestions.map((host) => (
              <li key={host}>
                <button
                  type="button"
                  className="app-button-ghost max-w-full truncate px-2 py-1 text-muted"
                  onClick={() => setTarget(host)}
                  disabled={busy}
                >
                  {host}
                </button>
              </li>
            ))}
          </ul>
        )}
        <label className="flex flex-col gap-1">
          {t("herdr.remote.name")}
          <input
            className="app-input"
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={32}
            disabled={busy}
          />
        </label>
        <label className="flex flex-col gap-1">
          {t("herdr.remote.session")}
          <input
            className="app-input"
            value={remoteSession}
            onChange={(event) => setRemoteSession(event.target.value)}
            placeholder="default"
            maxLength={64}
            disabled={busy}
          />
        </label>
        {error && (
          <p role="alert" className="break-words text-danger">
            {error}
          </p>
        )}
        <p className="text-muted">{t("herdr.remote.addHelp")}</p>
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="app-button-ghost px-3 py-2"
            disabled={busy || !input.target}
            onClick={() => onTerminal(input)}
          >
            {t("herdr.remote.continueTerminal")}
          </button>
          <button
            type="submit"
            className="app-button-primary px-3 py-2"
            disabled={busy || !input.target}
          >
            {t(busy ? "common.loading" : "herdr.remote.add")}
          </button>
        </div>
      </form>
    </AppDialog>
  );
}
