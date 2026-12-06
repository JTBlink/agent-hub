import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Search,
  Package,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentIcon } from "../../components/AgentIcon";
import { Actions } from "./Actions";
import { matchesApp, recipe, updateVersion } from "./catalogView";
import type { Application, Batch, Change, Machine, Mode } from "./api";

type Run = (changes: Change[], mode: Mode) => void;
const pageSize = 8;

export function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="app-input inline-flex max-w-full items-center gap-2 focus-within:border-border">
      <Search size={15} className="shrink-0" aria-hidden="true" />
      <input
        className="min-w-0 flex-1 bg-transparent outline-none"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={label}
        aria-label={label}
      />
    </label>
  );
}

function AppMark({ app }: { app: Application }) {
  return (
    <AgentIcon
      agentKey={app.id}
      className="size-7"
      fallback={<Package size={15} aria-hidden="true" />}
    />
  );
}

function OperationState({
  records,
  appId,
  targetId,
}: {
  records: Batch["records"];
  appId: string;
  targetId?: string;
}) {
  const { t } = useTranslation();
  const matching = records.filter(
    ({ change }) =>
      change.app_id === appId && (!targetId || change.target_id === targetId),
  );
  const status = matching.some((record) => record.status === "running")
    ? "running"
    : matching.some((record) => record.status === "pending")
      ? "pending"
      : undefined;
  return status ? (
    <span
      className="flex items-center gap-1.5 text-xs text-muted"
      role="status"
    >
      <LoaderCircle
        size={12}
        className={
          status === "running" ? "motion-safe:animate-spin" : undefined
        }
        aria-hidden="true"
      />
      {t(`applications.status.${status}`)}
    </span>
  ) : null;
}

function VersionProgress() {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5 text-muted" role="status">
      <LoaderCircle
        size={13}
        className="shrink-0 text-accent-light motion-safe:animate-spin"
        aria-hidden="true"
      />
      <span className="sr-only">{t("applications.checking")}</span>
    </span>
  );
}

function AvailableVersion({ version }: { version?: string | null }) {
  const { t } = useTranslation();
  return version ? (
    <span className="block text-xs text-warning">
      {t("applications.newVersion", { version })}
    </span>
  ) : null;
}

function sourceLabel(machine: Machine, app: Application) {
  const installed = machine.installed[app.id];
  const manager = installed
    ? installed.upgrade_recipe?.manager
    : recipe(machine, app)?.manager;
  if (manager === "brew_cask" || manager === "brew") return "Homebrew";
  if (manager === "winget") return "WinGet";
  return manager;
}

function change(machine: Machine, app: Application): Change {
  return {
    target_id: machine.target.id,
    app_id: app.id,
    action: machine.installed[app.id] ? "upgrade" : "install",
  };
}

function MachineLabel({ machine }: { machine: Machine }) {
  const { t } = useTranslation();
  const { target } = machine;
  return (
    <span className="min-w-0 flex-1 text-left">
      <strong className="block break-words text-sm text-primary">
        {target.local ? t("applications.local") : target.name}
      </strong>
      <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
        <span className={target.online ? "text-success" : ""}>
          {t(target.online ? "applications.online" : "applications.offline")}
        </span>
        {[target.os, target.arch].filter(Boolean).join(" · ")}
      </span>
    </span>
  );
}

export function AppInventory({
  apps,
  machines,
  filters,
  progress,
  records = [],
  onOpenMachine,
}: {
  apps: Application[];
  machines: Machine[];
  filters: ReactNode;
  progress: ReactNode;
  records?: Batch["records"];
  onOpenMachine: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const visible = apps.filter((app) =>
    matchesApp(
      app,
      query,
      t(`applications.categories.${app.category}`, {
        defaultValue: app.category,
      }),
    ),
  );
  const installedIds = new Set(
    machines.flatMap((machine) => Object.keys(machine.installed)),
  );
  const installedApps = visible.filter((app) => installedIds.has(app.id));
  const uninstalledApps = visible.filter((app) => !installedIds.has(app.id));
  return (
    <section className="space-y-2">
      <header className="applications-inventory-toolbar">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h2 className="whitespace-nowrap text-sm font-semibold">
            {t("applications.catalog")}{" "}
            <span className="font-normal text-muted">{visible.length}</span>
          </h2>
          <span className="whitespace-nowrap text-xs text-muted">
            {t("applications.installed")} · {installedApps.length}
          </span>
        </div>
        {filters}
        <div className="min-w-0 empty:hidden">{progress}</div>
        <div className="applications-inventory-search">
          <SearchBox
            label={t("applications.searchApps")}
            value={query}
            onChange={setQuery}
          />
        </div>
      </header>
      {[
        { installedGroup: true, group: installedApps },
        { installedGroup: false, group: uninstalledApps },
      ].map(({ installedGroup, group }) => {
        if (!group.length) return null;
        return (
          <section key={String(installedGroup)} className="space-y-1.5">
            <h3
              className={
                installedGroup
                  ? "sr-only"
                  : "text-sm font-medium text-secondary"
              }
            >
              {t(
                installedGroup
                  ? "applications.installed"
                  : "applications.notInstalled",
              )}{" "}
              · {group.length}
            </h3>
            <ul className="app-panel divide-y divide-border-subtle">
              {group.map((app) => {
                const installed = machines.filter(
                  (machine) => machine.installed[app.id],
                );
                const currentVersions = [
                  ...new Set(
                    installed.flatMap(
                      (machine) => machine.installed[app.id]?.version ?? [],
                    ),
                  ),
                ];
                const candidateVersions = [
                  ...new Set(
                    installed.flatMap(
                      (machine) => updateVersion(machine, app) ?? [],
                    ),
                  ),
                ];
                return (
                  <li key={app.id} className="p-2.5">
                    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
                      <button
                        type="button"
                        className="flex min-w-0 items-center gap-2 rounded p-1 text-left hover:bg-surface-hover"
                        aria-expanded={open === app.id}
                        onClick={() => setOpen(open === app.id ? null : app.id)}
                      >
                        {open === app.id ? (
                          <ChevronDown size={14} aria-hidden="true" />
                        ) : (
                          <ChevronRight size={14} aria-hidden="true" />
                        )}
                        <AppMark app={app} />
                        <span>
                          <strong className="block">{app.name}</strong>
                          <OperationState records={records} appId={app.id} />
                          <span className="text-xs text-muted">
                            {t(`applications.categories.${app.category}`, {
                              defaultValue: app.category,
                            })}{" "}
                            ·{" "}
                            {machines.length
                              ? t("applications.installationCount", {
                                  installed: installed.length,
                                  total: machines.length,
                                })
                              : t("applications.checking")}
                          </span>
                        </span>
                      </button>
                      <div className="text-right text-xs text-muted">
                        {currentVersions.length === 1 && (
                          <code className="text-secondary">
                            {currentVersions[0]}
                          </code>
                        )}
                        {currentVersions.length > 1 && (
                          <span>{t("applications.platformVersions")}</span>
                        )}
                        {candidateVersions.length === 1 && (
                          <AvailableVersion version={candidateVersions[0]} />
                        )}
                        {candidateVersions.length > 1 && (
                          <span className="block">
                            {t("applications.platformVersions")}
                          </span>
                        )}
                      </div>
                    </div>
                    {open === app.id && (
                      <ul className="app-panel-muted mt-2 divide-y divide-border-subtle overflow-hidden">
                        {machines.map((machine) => (
                          <li key={machine.target.id}>
                            <button
                              type="button"
                              className="group flex w-full min-w-0 items-center gap-3 px-2.5 py-2 text-left hover:bg-surface-hover focus-visible:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                              onClick={() => onOpenMachine(machine.target.id)}
                            >
                              <MachineLabel machine={machine} />
                              <span className="flex max-w-[55%] min-w-0 flex-wrap items-center justify-end gap-x-3 gap-y-1 text-right text-xs text-muted">
                                <span className="min-w-0 break-words font-mono">
                                  {machine.installed[app.id]?.version ??
                                    (!machine.checking_versions &&
                                      (machine.installed[app.id]
                                        ? t("applications.installed")
                                        : machine.target.online
                                          ? t("applications.notInstalled")
                                          : "—"))}
                                  {machine.checking_versions && (
                                    <VersionProgress />
                                  )}
                                  <AvailableVersion
                                    version={updateVersion(machine, app)}
                                  />
                                </span>
                                <span className="min-w-0 break-words">
                                  {sourceLabel(machine, app) ??
                                    (machine.target.online &&
                                    !machine.checking_versions
                                      ? t(
                                          machine.installed[app.id]
                                            ? "applications.unknownInstallSource"
                                            : "applications.noRecipe",
                                        )
                                      : "")}
                                </span>
                              </span>
                              <span className="flex shrink-0 items-center gap-1 text-xs text-muted">
                                <span className="applications-machine-action opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                                  {t("applications.viewMachineApps")}
                                </span>
                                <ChevronRight
                                  size={13}
                                  className="shrink-0"
                                  aria-hidden="true"
                                />
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
      {!visible.length && (
        <p className="p-3 text-sm text-muted">{t("applications.noApps")}</p>
      )}
    </section>
  );
}

function PagedApps({
  apps,
  children,
}: {
  apps: Application[];
  children: (app: Application) => ReactNode;
}) {
  const { t } = useTranslation();
  const [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(apps.length / pageSize) - 1);
  const current = Math.min(page, last);
  return (
    <div className="app-panel">
      <ul className="divide-y divide-border-subtle">
        {apps.slice(current * pageSize, (current + 1) * pageSize).map(children)}
      </ul>
      {last > 0 && (
        <div className="flex items-center justify-end gap-2 border-t border-border-subtle p-2 text-xs text-muted">
          <button
            type="button"
            className="app-button-ghost"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            {t("applications.previous")}
          </button>
          <span>
            {current + 1} / {last + 1}
          </span>
          <button
            type="button"
            className="app-button-ghost"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            {t("applications.next")}
          </button>
        </div>
      )}
    </div>
  );
}

export function MachineApps({
  apps,
  agent,
  machine,
  busy,
  run,
  records = [],
}: {
  apps: Application[];
  agent?: string | null;
  machine: Machine;
  busy: boolean;
  run: Run;
  records?: Batch["records"];
}) {
  const { t } = useTranslation();
  return (
    <div className="space-y-3">
      {machine.error && (
        <p role="alert" className="text-xs text-danger">
          {machine.error}
        </p>
      )}
      {[true, false].map((installed) => {
        const group = apps.filter(
          (app) => Boolean(machine.installed[app.id]) === installed,
        );
        return (
          <section key={String(installed)} className="space-y-1.5">
            <h3 className={installed ? "sr-only" : "text-sm font-medium"}>
              {t(
                installed
                  ? "applications.installed"
                  : "applications.notInstalled",
              )}{" "}
              <span className="text-muted">{group.length}</span>
            </h3>
            {group.length ? (
              <PagedApps apps={group}>
                {(app) => (
                  <li
                    key={app.id}
                    className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-2 p-2.5 xl:grid-cols-[1.75rem_minmax(0,1fr)_8rem_14rem]"
                  >
                    <AppMark app={app} />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <strong>{app.name}</strong>
                        {installed && sourceLabel(machine, app) && (
                          <span className="rounded border border-border-subtle px-1 text-xs text-muted">
                            {sourceLabel(machine, app)}
                          </span>
                        )}
                      </span>
                      <OperationState
                        records={records}
                        appId={app.id}
                        targetId={machine.target.id}
                      />
                      <span className="break-all text-xs text-muted">
                        {machine.installed[app.id]?.path ??
                          sourceLabel(machine, app) ??
                          t(
                            installed
                              ? "applications.unknownInstallSource"
                              : "applications.noRecipe",
                          )}
                      </span>
                    </span>
                    <span className="col-start-2 font-mono text-xs text-muted xl:col-start-3">
                      {machine.installed[app.id]?.version}
                      {machine.checking_versions && <VersionProgress />}
                      <AvailableVersion version={updateVersion(machine, app)} />
                    </span>
                    {(!installed || updateVersion(machine, app)) && (
                      <div className="col-start-2 xl:col-start-4">
                        <Actions
                          action={installed ? "upgrade" : "install"}
                          changes={
                            machine.target.online &&
                            !machine.error &&
                            (installed
                              ? updateVersion(machine, app)
                              : recipe(machine, app))
                              ? [change(machine, app)]
                              : []
                          }
                          busy={busy}
                          agent={agent}
                          run={run}
                        />
                      </div>
                    )}
                  </li>
                )}
              </PagedApps>
            ) : (
              <p className="text-xs text-muted">{t("applications.noApps")}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}
