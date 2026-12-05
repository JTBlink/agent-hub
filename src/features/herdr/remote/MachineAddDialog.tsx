import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, Copy, RefreshCw, Server } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { CopyTextButton } from "../../../components/CopyTextButton";
import { ToggleSwitch } from "../../../components/ToggleSwitch";
import { VscodeButton } from "../../../components/VscodeButton";
import { openPathInVscode } from "../../../lib/openInVscode";
import { getErrorMessage } from "../../../lib/error";
import {
  listMachines,
  manageMachine,
  sshHosts,
  type Machine,
  type MachineInput,
  type SshHost,
} from "./api";

function findConnection(
  input: MachineInput,
  hosts: SshHost[],
  machines: Machine[],
) {
  const session = input.session || "default";
  const current = machines.filter(
    (machine) => (machine.session || "default") === session,
  );
  const exact = current.find((machine) => machine.target === input.target);
  if (exact) return exact;
  const key = hosts.find((host) => host.alias === input.target)?.connection_key;
  if (!key) return;
  const aliases = new Set(
    hosts
      .filter((host) => host.connection_key === key)
      .map((host) => host.alias),
  );
  const matches = current.filter((machine) => aliases.has(machine.target));
  return matches.length === 1 ? matches[0] : undefined;
}

export function MachineAddDialog({
  session,
  machines,
  onClose,
  onAdded,
  onUse,
  onTerminal,
}: {
  session: string;
  machines: Machine[];
  onClose: () => void;
  onAdded: (machines: Machine[]) => void;
  onUse: (machine: Machine) => void;
  onTerminal: (input: MachineInput) => void;
}) {
  const { t } = useTranslation();
  const targetId = useId();
  const [target, setTarget] = useState("");
  const [name, setName] = useState("");
  const [coreSession, setCoreSession] = useState("");
  const [install, setInstall] = useState(true);
  const [hosts, setHosts] = useState<SshHost[]>([]);
  const [revision, setRevision] = useState(0);
  const [failed, setFailed] = useState<{
    input: MachineInput;
    message: string;
  }>();
  const [configError, setConfigError] = useState("");
  const [busy, setBusy] = useState("");
  const request = useRef(false);
  useEffect(() => {
    let cancelled = false;
    void sshHosts()
      .then((next) => {
        if (!cancelled) {
          setHosts(next);
          setConfigError("");
        }
      })
      .catch((error) => {
        if (!cancelled) setConfigError(getErrorMessage(error, String(error)));
      });
    return () => {
      cancelled = true;
    };
  }, [revision]);

  async function add(input: MachineInput, closeOnSuccess = false) {
    if (!input.target || request.current) return;
    const existing = findConnection(input, hosts, machines);
    if (existing) {
      onUse(existing);
      return;
    }
    request.current = true;
    setBusy(input.target);
    setFailed(undefined);
    try {
      onAdded(await manageMachine(session, { action: "add", input }));
      if (closeOnSuccess) onClose();
    } catch (cause) {
      // A lost reply can leave an added connection. Read back before allowing another attempt.
      const current = await listMachines(session).catch(() => undefined);
      if (current) onAdded(current);
      const registered = current && findConnection(input, hosts, current);
      if (!registered) {
        setFailed({
          input,
          message: getErrorMessage(cause, t("common.error")),
        });
      } else if (closeOnSuccess) onClose();
    } finally {
      request.current = false;
      setBusy("");
    }
  }

  const duplicateCore =
    !!failed &&
    /"kind"\s*:\s*"already_added"|looks like a copy of/i.test(failed.message);

  function submit(event: FormEvent) {
    event.preventDefault();
    void add(
      {
        target: target.trim(),
        name: name.trim() || undefined,
        session: coreSession.trim() || undefined,
        install,
      },
      true,
    );
  }

  return (
    <AppDialog title={t("herdr.remote.add")} busy={!!busy} onClose={onClose}>
      <div className="flex flex-col gap-4 text-xs">
        <section aria-label={t("herdr.remote.sshHosts")}>
          <div className="mb-2 flex items-center gap-1.5">
            <h3 className="min-w-0 flex-1 font-medium text-muted">
              {t("herdr.remote.sshHosts")}
            </h3>
            <VscodeButton
              iconOnly
              title={t("herdr.remote.openSshConfig")}
              ariaLabel={t("herdr.remote.openSshConfig")}
              onOpen={() => openPathInVscode("~/.ssh/config")}
            />
            <button
              type="button"
              className="app-button-ghost p-1.5"
              title={t("herdr.remote.syncSsh")}
              aria-label={t("herdr.remote.syncSsh")}
              onClick={() => setRevision((value) => value + 1)}
            >
              <RefreshCw size={14} />
            </button>
          </div>
          {configError && (
            <p role="alert" className="break-words text-danger">
              {configError}
            </p>
          )}
          <ul className="max-h-60 divide-y divide-border-subtle overflow-y-auto">
            {hosts.map((host) => {
              const existing = findConnection(
                { target: host.alias },
                hosts,
                machines,
              );
              const endpoint = [
                host.user ? `${host.user}@` : "",
                host.hostname || host.alias,
                host.port ? `:${host.port}` : "",
              ].join("");
              return (
                <li
                  key={host.alias}
                  className="flex min-h-10 items-center gap-2 px-1 py-1"
                >
                  <Server size={15} className="shrink-0 text-muted" />
                  <div className="min-w-0 flex-1">
                    <div title={host.alias} className="truncate font-medium">
                      {host.alias}
                    </div>
                    <div title={endpoint} className="truncate text-muted">
                      {endpoint}
                    </div>
                  </div>
                  {existing?.target === host.alias ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <Check size={14} />
                      {t("herdr.remote.added")}
                    </span>
                  ) : existing ? (
                    <button
                      type="button"
                      className="app-button-ghost inline-flex max-w-[48%] items-center gap-1.5 px-2 py-1 text-accent-light"
                      title={t("herdr.remote.useAlias", {
                        name: existing.name,
                      })}
                      onClick={() => onUse(existing)}
                      disabled={!!busy}
                    >
                      <Check size={14} className="shrink-0" />
                      <span className="truncate">
                        {t("herdr.remote.useAlias", { name: existing.name })}
                      </span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="app-button-ghost px-2.5 py-1"
                      disabled={!!busy}
                      aria-label={t("herdr.remote.addAlias", {
                        name: host.alias,
                      })}
                      onClick={() => void add({ target: host.alias, install })}
                    >
                      {t(
                        busy === host.alias
                          ? "common.loading"
                          : "herdr.remote.addShort",
                      )}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <form className="flex flex-col gap-3" onSubmit={submit}>
          <div className="flex flex-col gap-1">
            <label htmlFor={targetId}>{t("herdr.remote.sshTarget")}</label>
            <div className="flex gap-2">
              <input
                id={targetId}
                data-initial-focus
                className="app-input min-w-0 flex-1"
                value={target}
                onChange={(event) => setTarget(event.target.value)}
                placeholder="user@host"
                required
                maxLength={255}
                disabled={!!busy}
              />
              <button
                type="submit"
                className="app-button-primary shrink-0 px-3 py-2"
                disabled={!!busy || !target.trim()}
              >
                {t(
                  busy && busy === target.trim()
                    ? "common.loading"
                    : "herdr.remote.addShort",
                )}
              </button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-muted">
            <span>{t("herdr.remote.autoInstallCore")}</span>
            <ToggleSwitch
              checked={install}
              onChange={() => setInstall((value) => !value)}
              title={t("herdr.remote.autoInstallCore")}
              disabled={!!busy}
            />
          </div>
          <details className="text-muted">
            <summary className="cursor-pointer">
              {t("herdr.remote.advanced")}
            </summary>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col gap-1">
                {t("herdr.remote.name")}
                <input
                  className="app-input"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={32}
                  disabled={!!busy}
                />
              </label>
              <label className="flex min-w-0 flex-col gap-1">
                {t("herdr.remote.session")}
                <input
                  className="app-input"
                  value={coreSession}
                  onChange={(event) => setCoreSession(event.target.value)}
                  placeholder="default"
                  maxLength={64}
                  disabled={!!busy}
                />
              </label>
            </div>
          </details>
        </form>

        {failed && (
          <div
            role="alert"
            className="rounded border border-border-subtle bg-bg-secondary p-2"
          >
            <p className="whitespace-pre-wrap break-words text-danger">
              {failed.input.target} ·{" "}
              {duplicateCore
                ? t("herdr.remote.coreIdentityInUse")
                : failed.message}
            </p>
            {duplicateCore && (
              <details className="mt-1 text-muted">
                <summary className="cursor-pointer">
                  {t("herdr.remote.errorDetails")}
                </summary>
                <p className="mt-1 whitespace-pre-wrap break-words">
                  {failed.message}
                </p>
              </details>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <CopyTextButton
                text={failed.message}
                label={t("herdr.remote.copyError")}
                copiedMessage={t("herdr.remote.errorCopied")}
                className="gap-1.5 px-2 py-1"
              >
                <Copy size={13} aria-hidden />
                {t("herdr.remote.copyError")}
              </CopyTextButton>
              {!duplicateCore && (
                <button
                  type="button"
                  className="app-button-ghost px-2 py-1"
                  disabled={!!busy}
                  onClick={() => onTerminal(failed.input)}
                >
                  {t("herdr.remote.continueTerminal")}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </AppDialog>
  );
}
