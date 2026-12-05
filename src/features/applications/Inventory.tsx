import { useState, type ReactNode } from "react";
import {
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Search,
  Monitor,
  Package,
  Terminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentIcon } from "../../components/AgentIcon";
import { Actions } from "./Actions";
import type { Application, Batch, Change, Machine, Mode } from "./api";

type Run = (changes: Change[], mode: Mode) => void;
const pageSize = 8;

function SearchBox({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  return (
    <label className="app-input inline-flex max-w-full items-center gap-2">
      <Search size={15} aria-hidden="true" />
      <input
        className="min-w-0 bg-transparent outline-none"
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

function matchesApp(app: Application, query: string, category: string) {
  return `${app.name} ${app.id} ${category}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}

function recipe(machine: Machine, app: Application) {
  return machine.target.os ? app.recipes[machine.target.os] : undefined;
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

function updateVersion(machine: Machine, app: Application) {
  const installed = machine.installed[app.id];
  return installed?.available !== installed?.version
    ? installed?.available
    : undefined;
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
    <span className="min-w-0 text-left">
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
  busy,
  run,
  records = [],
  onOpenMachine,
}: {
  apps: Application[];
  machines: Machine[];
  busy: boolean;
  run: Run;
  records?: Batch["records"];
  onOpenMachine: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(() =>
    apps.some((app) => app.id === "codex") ? "codex" : null,
  );
  const visible = apps.filter((app) =>
    matchesApp(
      app,
      query,
      t(`applications.categories.${app.category}`, {
        defaultValue: app.category,
      }),
    ),
  );
  return (
    <section className="space-y-2">
      <div className="app-toolbar">
        <h2 className="text-sm font-semibold">
          {t("applications.catalog")}{" "}
          <span className="ml-1 font-normal text-muted">{visible.length}</span>
        </h2>
        <SearchBox
          label={t("applications.searchApps")}
          value={query}
          onChange={setQuery}
        />
      </div>
      {[true, false].map((installedGroup) => {
        const group = visible.filter(
          (app) =>
            machines.some((machine) => Boolean(machine.installed[app.id])) ===
            installedGroup,
        );
        if (!group.length) return null;
        return (
          <section key={String(installedGroup)} className="space-y-1.5">
            <h3 className="text-sm font-medium text-secondary">
              {t(
                installedGroup
                  ? "applications.installed"
                  : "applications.notInstalled",
              )}{" "}
              · {group.length}
            </h3>
            <ul className="app-panel divide-y divide-border-subtle">
              {group.map((app) => {
                const available = machines
                  .filter(
                    (machine) =>
                      machine.target.online &&
                      !machine.error &&
                      recipe(machine, app),
                  )
                  .map((machine) => change(machine, app));
                const installs = available.filter(
                  (item) => item.action === "install",
                );
                const singleTarget =
                  machines.length === 1 ? machines[0] : undefined;
                const directUpgrade =
                  singleTarget?.target.online &&
                  !singleTarget.error &&
                  updateVersion(singleTarget, app)
                    ? change(singleTarget, app)
                    : undefined;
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
                    <div className="applications-catalog-row">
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
                      <div className="text-xs text-muted">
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
                      <div className="applications-catalog-actions">
                        {directUpgrade && (
                          <Actions
                            action="upgrade"
                            changes={[directUpgrade]}
                            busy={busy}
                            run={run}
                          />
                        )}

                        {installs.length > 0 && (
                          <Actions
                            action="install"
                            changes={installs}
                            batch
                            busy={busy}
                            run={run}
                          />
                        )}
                        {!installed.length && !installs.length && (
                          <span className="text-xs text-muted">
                            {t("applications.noOperations")}
                          </span>
                        )}
                      </div>
                    </div>
                    {open === app.id && (
                      <ul className="app-panel-muted mt-2 divide-y divide-border-subtle">
                        {machines.map((machine) => (
                          <li
                            key={machine.target.id}
                            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-2"
                          >
                            <button
                              type="button"
                              className="flex min-w-0 items-center gap-1 rounded px-1 text-left hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent"
                              onClick={() => onOpenMachine(machine.target.id)}
                            >
                              <MachineLabel machine={machine} />
                              <ChevronRight
                                size={13}
                                className="shrink-0 text-muted"
                                aria-hidden="true"
                              />
                            </button>
                            <span className="ml-auto font-mono text-xs text-muted">
                              {machine.installed[app.id]?.version ??
                                (!machine.checking_versions &&
                                  (machine.installed[app.id]
                                    ? t("applications.installed")
                                    : machine.target.online
                                      ? t("applications.notInstalled")
                                      : "—"))}
                              {machine.checking_versions && <VersionProgress />}
                              <AvailableVersion
                                version={updateVersion(machine, app)}
                              />
                            </span>
                            <span className="min-w-14 text-xs text-muted">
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
                            {!directUpgrade &&
                              machine.target.online &&
                              !machine.error &&
                              updateVersion(machine, app) && (
                                <Actions
                                  action="upgrade"
                                  changes={[change(machine, app)]}
                                  busy={busy}
                                  run={run}
                                />
                              )}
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
  machine,
  busy,
  run,
  records = [],
}: {
  apps: Application[];
  machine: Machine;
  busy: boolean;
  run: Run;
  records?: Batch["records"];
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const visible = apps.filter((app) =>
    matchesApp(
      app,
      query,
      t(`applications.categories.${app.category}`, {
        defaultValue: app.category,
      }),
    ),
  );
  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <SearchBox
          label={t("applications.searchApps")}
          value={query}
          onChange={setQuery}
        />
      </div>
      {machine.error && (
        <p role="alert" className="text-xs text-danger">
          {machine.error}
        </p>
      )}
      {[true, false].map((installed) => {
        const group = visible.filter(
          (app) => Boolean(machine.installed[app.id]) === installed,
        );
        return (
          <section key={String(installed)} className="space-y-1.5">
            <h3 className="text-sm font-medium">
              {t(
                installed
                  ? "applications.installed"
                  : "applications.notInstalled",
              )}{" "}
              <span className="text-muted">{group.length}</span>
            </h3>
            {group.length ? (
              <PagedApps key={query} apps={group}>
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

export function MachineInventory({
  apps,
  machines,
  busy,
  agent,
  run,
  records = [],
}: {
  apps: Application[];
  machines: Machine[];
  busy: boolean;
  agent: string | null;
  run: Run;
  records?: Batch["records"];
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState("");
  const [checked, setChecked] = useState<string[]>([]);
  const visible = machines.filter(({ target }) =>
    `${target.local ? t("applications.local") : target.name} ${target.os ?? ""} ${target.arch ?? ""}`
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  const candidates = (machine: Machine) => {
    if (!machine.target.online || machine.error) return [];
    return apps.flatMap((app) => {
      const version = machine.installed[app.id];
      const source =
        version?.upgrade_download_url ??
        version?.upgrade_recipe?.download_url ??
        recipe(machine, app)?.download_url;
      const candidate = updateVersion(machine, app);
      if (!version || !candidate || !source) return [];
      return [
        {
          change: change(machine, app),
          name: app.name,
          machine: machine.target.local
            ? t("applications.local")
            : machine.target.name,
          current: version.version,
          version: candidate,
          source,
        },
      ];
    });
  };
  const plan = visible
    .filter((machine) => checked.includes(machine.target.id))
    .flatMap(candidates);
  const upgrades = plan.map((item) => item.change);
  const selectable = visible
    .filter((machine) => candidates(machine).length > 0)
    .map((machine) => machine.target.id);
  const allSelected =
    selectable.length > 0 && selectable.every((id) => checked.includes(id));
  return (
    <section className="app-panel">
      <header className="app-toolbar p-3">
        <h2 className="text-sm font-semibold">{t("applications.machines")}</h2>
        <SearchBox
          label={t("applications.searchMachines")}
          value={query}
          onChange={setQuery}
        />
      </header>
      <label className="flex items-center gap-2 border-t border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-muted">
        <input
          type="checkbox"
          disabled={busy || !selectable.length}
          checked={allSelected}
          onChange={() =>
            setChecked(
              allSelected
                ? checked.filter((id) => !selectable.includes(id))
                : [...new Set([...checked, ...selectable])],
            )
          }
        />
        {t("applications.selectAllMachines")}
      </label>
      <ul className="divide-y divide-border-subtle border-t border-border-subtle">
        {visible.map((machine) => {
          const id = machine.target.id;
          const open = expanded === id;
          const canUpgrade = candidates(machine).length;
          return (
            <li key={id}>
              <div className="flex items-center gap-2 p-2.5">
                <input
                  type="checkbox"
                  checked={checked.includes(id) && canUpgrade > 0}
                  disabled={busy || canUpgrade === 0}
                  aria-label={t("applications.selectMachine", {
                    name: machine.target.local
                      ? t("applications.local")
                      : machine.target.name,
                  })}
                  onChange={(event) =>
                    setChecked(
                      event.target.checked
                        ? [...checked, id]
                        : checked.filter((selected) => selected !== id),
                    )
                  }
                />
                <button
                  type="button"
                  aria-expanded={open}
                  className="flex min-w-0 flex-1 flex-wrap items-center gap-2 rounded p-1 hover:bg-surface-hover"
                  onClick={() => setExpanded(open ? "" : id)}
                >
                  {open ? (
                    <ChevronDown size={15} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={15} aria-hidden="true" />
                  )}
                  <Monitor
                    size={15}
                    className="text-muted"
                    aria-hidden="true"
                  />
                  <MachineLabel machine={machine} />
                  <span className="ml-auto text-xs text-muted">
                    {t("applications.detectedApps", {
                      count: Object.keys(machine.installed).length,
                    })}
                    {machine.target.online && !machine.error && (
                      <>
                        {" "}
                        ·{" "}
                        {t("applications.updatesDetected", {
                          count: canUpgrade,
                        })}
                      </>
                    )}
                  </span>
                </button>
              </div>
              {open && (
                <div className="bg-bg-secondary p-3">
                  <MachineApps
                    apps={apps}
                    machine={machine}
                    busy={busy}
                    run={run}
                    records={records}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {plan.length > 0 && (
        <section
          className="border-t border-border-subtle p-2.5"
          aria-label={t("applications.upgradePlan")}
        >
          <h3 className="mb-1 text-xs font-semibold">
            {t("applications.upgradePlan")}
          </h3>
          <ul className="app-panel-muted max-h-44 divide-y divide-border-subtle overflow-y-auto">
            {plan.map((item) => (
              <li
                key={`${item.change.target_id}/${item.change.app_id}`}
                className="px-2.5 py-2 text-xs"
              >
                <div className="flex flex-wrap gap-x-2 gap-y-1">
                  <strong>{item.name}</strong>
                  <span className="text-muted">{item.machine}</span>
                  <code>
                    {item.current ? `${item.current} → ` : ""}
                    {item.version}
                  </code>
                </div>
                <p className="mt-0.5 break-all text-muted">
                  {t("applications.downloadUrl")} <code>{item.source}</code>
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <footer className="app-toolbar border-t border-border-subtle p-2.5">
        <span className="text-xs text-muted">
          {selectable.length
            ? t("applications.selectedApps", { count: upgrades.length })
            : t("applications.noVerifiedUpgrades")}
        </span>
        <button
          type="button"
          className="app-button-primary"
          disabled={busy || !upgrades.length || !agent}
          title={
            agent
              ? t("applications.defaultAgent", { agent })
              : t("applications.agentUnavailable")
          }
          onClick={() => run(upgrades, "agent")}
        >
          <Terminal size={14} aria-hidden="true" />
          {t("applications.upgradeAgent")}
        </button>
      </footer>
    </section>
  );
}
