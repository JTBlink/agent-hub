import { useEffect, useState, type ReactNode } from "react";
import { lt, valid } from "semver";
import { CircleArrowUp, Pin, Plus, RefreshCw } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import {
  MachineList,
  type MachineListItem,
} from "../../../components/MachineList";
import { getErrorMessage } from "../../../lib/error";
import { openPathInVscode } from "../../../lib/openInVscode";
import { VscodeButton } from "../../../components/VscodeButton";
import { detectHerdr } from "../lib/herdrToolsApi";
import {
  machineConfigPath,
  manageMachine,
  type Interactive,
  type Machine,
  type MachineRef,
} from "./api";
import { MachineAddForm } from "./MachineAddForm";
import { MachineDetails } from "./MachineDetails";
import { machineEndpoint, useSshHosts } from "./useSshHosts";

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

function rowId(machine: MachineRef) {
  return JSON.stringify([machine.id, machine.session, machine.name]);
}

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
  startAdding = false,
  initialMachine,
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
  startAdding?: boolean;
  initialMachine?: MachineRef;
  renderTerminal: (action: Interactive) => ReactNode;
}) {
  const { t } = useTranslation();
  const inventory = useSshHosts();
  const [selection, setSelection] = useState(() =>
    startAdding
      ? "add"
      : initialMachine
        ? rowId(initialMachine)
        : machines[0]
          ? rowId(machines[0])
          : undefined,
  );
  const [terminal, setTerminal] = useState<Interactive>();
  const [busy, setBusy] = useState(false);
  const [pinFailure, setPinFailure] = useState<{
    id: string;
    message: string;
  }>();
  const [failure, setFailure] = useState("");
  const [copied, setCopied] = useState(false);
  const [detection, setDetection] = useState(0);
  const [version, setVersion] = useState("");
  useEffect(() => {
    let stale = false;
    void detectHerdr()
      .then((value) => {
        if (!stale) setVersion(value?.version ?? "");
      })
      .catch(() => {
        if (!stale) setVersion("");
      });
    return () => {
      stale = true;
    };
  }, [session, detection]);

  function select(id: string | undefined) {
    setFailure("");
    setSelection(id);
  }
  async function apply(action: Parameters<typeof manageMachine>[1]) {
    setFailure("");
    setBusy(true);
    try {
      const values = await manageMachine(session, action);
      onChange(values);
      if (action.action === "rename")
        select(rowId({ ...action.machine, name: action.name }));
      else if (action.action === "remove") {
        select(undefined);
        try {
          await forgetMachinePin(session, action.machine);
        } catch {
          // The connection was removed even if local storage is unavailable.
        }
      } else setFailure("");
      return true;
    } catch (cause) {
      setFailure(getErrorMessage(cause, t("common.error")));
      refresh();
      return false;
    } finally {
      setBusy(false);
    }
  }

  function pinButton(machine: Machine) {
    const pinned = pins.has(machine);
    const label = t(pinned ? "herdr.unpinAgent" : "herdr.pinAgent");
    return (
      <button
        type="button"
        className="app-button-ghost inline-flex size-8 shrink-0 items-center justify-center p-0 text-muted aria-pressed:text-accent"
        title={label}
        aria-label={`${label} ${machine.name}`}
        aria-pressed={pinned}
        onClick={async () => {
          try {
            await pins.toggle(machine);
            setPinFailure((previous) =>
              previous?.id === rowId(machine) ? undefined : previous,
            );
          } catch (cause) {
            setPinFailure({
              id: rowId(machine),
              message: getErrorMessage(cause, t("common.error")),
            });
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

  const localVersion = valid(version);
  const rows: (MachineListItem & { remote?: Machine })[] = [
    {
      id: "local",
      name: t("herdr.remote.local"),
      description: version ? "Core " + version : undefined,
      local: true,
      online: localRunning,
      status: t(localRunning ? "applications.online" : machineStatus()),
    },
    ...machines.map((remote) => ({
      id: rowId(remote),
      detail:
        localVersion &&
        valid(remote.version) &&
        lt(remote.version, localVersion) ? (
          <span className="mt-1 inline-flex flex-wrap items-center gap-x-1.5 text-xs font-medium text-warning">
            <CircleArrowUp size={13} aria-hidden />
            <span>{t("herdr.remote.olderCore")}</span>
            <span className="break-all font-mono">
              {remote.version} → {version}
            </span>
          </span>
        ) : undefined,
      description: machineEndpoint(remote.target, inventory.hosts).description,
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

  const adding = selection === "add";
  const selected =
    rows.find((row) => row.id === selection) ?? rows[1] ?? rows[0];
  const machine = selected.remote;
  return (
    <AppDialog
      title={t("herdr.remote.manage")}
      className="max-h-[calc(90vh/var(--app-scale))] max-w-5xl md:min-h-[min(37rem,calc(90vh/var(--app-scale)))] md:p-7"
      busy={busy}
      onClose={onBack}
      closeOnBackdrop={!terminal}
    >
      {terminal ? (
        <>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="truncate text-sm font-medium">
              {t("herdr.remote.connectionTerminal")} ·{" "}
              {terminal.action === "add"
                ? terminal.input.target
                : terminal.machine.name}
            </h3>
            <button
              className="app-button-secondary"
              onClick={() => {
                setTerminal(undefined);
                setCopied(false);
                setFailure("");
                refresh();
              }}
            >
              {t("common.back")}
            </button>
          </div>
          <div className="flex h-[26rem] max-h-[calc(60vh/var(--app-scale))] min-h-0 flex-col overflow-hidden rounded border border-border">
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
        </>
      ) : (
        <fieldset
          disabled={busy}
          className="grid min-w-0 gap-5 text-sm md:gap-7 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
        >
          <div className="flex min-w-0 flex-col gap-4">
            <div className="flex items-center justify-end gap-1">
              <h3 className="mr-auto text-sm font-medium">
                {t("fleetMonitor.machine")} · {rows.length}
              </h3>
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
                onClick={() => {
                  refresh();
                  inventory.reload();
                  setDetection((value) => value + 1);
                }}
              >
                <RefreshCw size={14} aria-hidden />
              </button>
            </div>

            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-lg border border-border-subtle bg-bg-secondary p-1.5 md:max-h-[min(24rem,calc(90vh/var(--app-scale)-14rem))]">
              <MachineList
                machines={rows}
                selectedId={adding ? null : selected.id}
                currentPage
                buttonClassName="applications-sidebar-item min-w-0 py-2.5 text-sm [&_small]:text-xs"
                onSelect={select}
                renderRow={({ remote, id }, { button }) => (
                  <li>
                    <div className="flex min-w-0 items-center gap-1">
                      {button}
                      {remote && pinButton(remote)}
                    </div>
                    {pinFailure?.id === id && (
                      <p
                        role="alert"
                        className="break-words px-2 text-xs text-danger"
                      >
                        {pinFailure.message}
                      </p>
                    )}
                  </li>
                )}
              />
            </ul>
            <button
              className="app-button-primary min-h-9 w-full"
              aria-pressed={adding}
              onClick={() => select("add")}
            >
              <Plus size={15} aria-hidden />
              {t("herdr.remote.add")}
            </button>
          </div>
          <section className="min-w-0 space-y-5 md:space-y-6 md:border-l md:border-border-subtle md:pl-7">
            <div className="flex min-h-8 items-center justify-between gap-3">
              <h3 className="min-w-0 break-all text-base font-semibold">
                {adding ? t("herdr.remote.add") : selected.name}
              </h3>
              {!adding && (
                <span
                  className={
                    selected.online
                      ? "shrink-0 text-success"
                      : "shrink-0 text-muted"
                  }
                >
                  {selected.status}
                </span>
              )}
            </div>
            {adding ? (
              <MachineAddForm
                inventory={inventory}
                onBusyChange={setBusy}
                session={session}
                machines={machines}
                onRegistered={(added) =>
                  select(added ? rowId(added) : undefined)
                }
                onAdded={onChange}
                onUse={(value) => {
                  onUse(value);
                  onBack();
                }}
                onTerminal={(input) => setTerminal({ action: "add", input })}
              />
            ) : machine ? (
              <MachineDetails
                key={selected.id}
                machine={machine}
                versionHint={selected.detail}
                hosts={inventory.hosts}
                apply={apply}
                onTerminal={setTerminal}
              />
            ) : (
              <div className="space-y-3 rounded-lg border border-border-subtle bg-bg-secondary p-4">
                <p>
                  {t("herdr.remote.coreSession")} ·{" "}
                  {session.replace(/^hc:/, "")}
                </p>
                <p>
                  {t("herdr.remote.coreVersion")} · {version || "—"}
                </p>
                {!machines.length && (
                  <p className="text-muted">{t("herdr.remote.noMachines")}</p>
                )}
              </div>
            )}
            {busy && <p role="status">{t("common.loading")}</p>}
          </section>
        </fieldset>
      )}
      {(failure || error || (!adding && inventory.configError)) && (
        <p role="alert" className="mt-3 break-words text-xs text-danger">
          {failure || error || inventory.configError}
        </p>
      )}
    </AppDialog>
  );
}
