import { useId, useState, type ReactNode } from "react";
import { machineConnectionLabel } from "./machineConnection";
import {
  ChevronDown,
  ChevronRight,
  LoaderCircle,
  Search,
  Package,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { AgentIcon } from "../../components/AgentIcon";
import {
  SegmentedTabPanel,
  SegmentedTabs,
} from "../../components/SegmentedTabs";
import { Actions } from "./Actions";
import { matchesApp, recipe, updateVersion } from "./catalogView";
import type { Application, Batch, Change, Machine, Mode } from "./api";

type Run = (changes: Change[], mode: Mode) => void;

const installationTabs = ["installed", "notInstalled"] as const;
type InstallationTab = (typeof installationTabs)[number];

function groupApplications(
  apps: Application[],
  query: string,
  t: TFunction,
  isInstalled: (app: Application) => boolean,
) {
  const groups: Record<InstallationTab, Application[]> = {
    installed: [],
    notInstalled: [],
  };
  for (const app of apps) {
    const category = t(`applications.categories.${app.category}`, {
      defaultValue: app.category,
    });
    if (matchesApp(app, query, category)) {
      groups[isInstalled(app) ? "installed" : "notInstalled"].push(app);
    }
  }
  return groups;
}

function InstallationTabs({
  id,
  label,
  groups,
  selected,
  onSelect,
}: {
  id: string;
  label: string;
  groups: Record<InstallationTab, Application[]>;
  selected: InstallationTab;
  onSelect: (tab: InstallationTab) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="applications-status-tabs min-w-0">
      <SegmentedTabs
        id={id}
        label={label}
        tabs={installationTabs.map((tab) => ({
          id: tab,
          label: t(`applications.${tab}`),
          count: String(groups[tab].length),
        }))}
        selected={selected}
        onSelect={onSelect}
      />
    </div>
  );
}

function InventoryPanels({
  id,
  groups,
  selected,
  query,
  renderRow,
}: {
  id: string;
  groups: Record<InstallationTab, Application[]>;
  selected: InstallationTab;
  query: string;
  renderRow: (app: Application) => ReactNode;
}) {
  const { t } = useTranslation();
  return installationTabs.map((tab) => (
    <SegmentedTabPanel
      key={tab === selected ? `${tab}:${query}` : tab}
      id={id}
      tab={tab}
      active={selected === tab}
      className="applications-scroll focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      tabIndex={selected === tab ? 0 : undefined}
    >
      {selected === tab &&
        (groups[tab].length ? (
          <ul className="app-panel divide-y divide-border-subtle">
            {groups[tab].map(renderRow)}
          </ul>
        ) : (
          <p className="p-3 text-sm text-muted">
            {t(
              query.trim()
                ? "applications.noApps"
                : tab === "installed"
                  ? "applications.noInstalledApps"
                  : "applications.noUninstalledApps",
            )}
          </p>
        ))}
    </SegmentedTabPanel>
  ));
}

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
  // Pi uses a legacy catalog ID in existing execution records.
  const agentKey =
    app.id === "omp_agent" && app.program === "pi" ? "pi" : app.id;
  return (
    <AgentIcon
      agentKey={agentKey}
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
          {t(machineConnectionLabel(target))}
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
  const id = useId();
  const [query, setQuery] = useState("");
  const [selectedTab, setSelectedTab] = useState<InstallationTab>();
  const [open, setOpen] = useState<string | null>(null);
  const installedIds = new Set(
    machines.flatMap((machine) => Object.keys(machine.installed)),
  );
  const groups = groupApplications(apps, query, t, (app) =>
    installedIds.has(app.id),
  );
  const selected =
    selectedTab ?? (groups.installed.length ? "installed" : "notInstalled");

  return (
    <section className="applications-pane gap-2">
      <header className="applications-inventory-toolbar">
        <InstallationTabs
          id={id}
          label={t("applications.catalog")}
          groups={groups}
          selected={selected}
          onSelect={setSelectedTab}
        />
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
      <InventoryPanels
        id={id}
        groups={groups}
        selected={selected}
        query={query}
        renderRow={(app) => (
          <OverviewAppRow
            key={app.id}
            app={app}
            machines={machines}
            records={records}
            expanded={open === app.id}
            onToggle={() => {
              setOpen(open === app.id ? null : app.id);
              setSelectedTab(selected);
            }}
            onOpenMachine={onOpenMachine}
          />
        )}
      />
    </section>
  );
}

function OverviewAppRow({
  app,
  machines,
  records,
  expanded,
  onToggle,
  onOpenMachine,
}: {
  app: Application;
  machines: Machine[];
  records: Batch["records"];
  expanded: boolean;
  onToggle: () => void;
  onOpenMachine: (id: string) => void;
}) {
  const { t } = useTranslation();
  const installed = machines.filter((machine) => machine.installed[app.id]);
  const currentVersions = [
    ...new Set(
      installed.flatMap((machine) => machine.installed[app.id]?.version ?? []),
    ),
  ];
  const candidateVersions = [
    ...new Set(
      installed.flatMap((machine) => updateVersion(machine, app) ?? []),
    ),
  ];
  return (
    <li className="p-2.5">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4">
        <button
          type="button"
          className="flex min-w-0 items-center gap-2 rounded p-1 text-left hover:bg-surface-hover"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {expanded ? (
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
            <code className="text-secondary">{currentVersions[0]}</code>
          )}
          {currentVersions.length > 1 && (
            <span>{t("applications.platformVersions")}</span>
          )}
          {candidateVersions.length === 1 && (
            <AvailableVersion version={candidateVersions[0]} />
          )}
          {candidateVersions.length > 1 && (
            <span className="block">{t("applications.platformVersions")}</span>
          )}
        </div>
      </div>
      {expanded && (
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
                    {machine.checking_versions && <VersionProgress />}
                    <AvailableVersion version={updateVersion(machine, app)} />
                  </span>
                  <span className="min-w-0 break-words">
                    {sourceLabel(machine, app) ??
                      (machine.target.online && !machine.checking_versions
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
}

function MachineAppRow({
  app,
  machine,
  busy,
  agent,
  records,
  run,
}: {
  app: Application;
  machine: Machine;
  busy: boolean;
  agent?: string | null;
  records: Batch["records"];
  run: Run;
}) {
  const { t } = useTranslation();
  const installed = machine.installed[app.id];
  const source = sourceLabel(machine, app);
  const available = updateVersion(machine, app);
  const actionable =
    machine.target.online &&
    !machine.error &&
    (installed ? available : recipe(machine, app));

  return (
    <li className="grid grid-cols-[1.75rem_minmax(0,1fr)] items-center gap-2 p-2.5 xl:grid-cols-[1.75rem_minmax(0,1fr)_8rem_14rem]">
      <AppMark app={app} />
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-1.5">
          <strong>{app.name}</strong>
          {installed && source && (
            <span className="rounded border border-border-subtle px-1 text-xs text-muted">
              {source}
            </span>
          )}
        </span>
        <OperationState
          records={records}
          appId={app.id}
          targetId={machine.target.id}
        />
        <span className="break-all text-xs text-muted">
          {installed?.path ??
            source ??
            t(
              installed
                ? "applications.unknownInstallSource"
                : "applications.noRecipe",
            )}
        </span>
      </span>
      <span className="col-start-2 font-mono text-xs text-muted xl:col-start-3">
        {installed?.version}
        {machine.checking_versions && <VersionProgress />}
        <AvailableVersion version={available} />
      </span>
      {(!installed || available) && (
        <div className="col-start-2 xl:col-start-4">
          <Actions
            action={installed ? "upgrade" : "install"}
            changes={actionable ? [change(machine, app)] : []}
            busy={busy}
            agent={agent}
            run={run}
          />
        </div>
      )}
    </li>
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
  const id = useId();
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<InstallationTab>("installed");
  const groups = groupApplications(apps, query, t, (app) =>
    Boolean(machine.installed[app.id]),
  );

  return (
    <div className="applications-pane gap-3">
      <div className="app-toolbar shrink-0">
        <InstallationTabs
          id={id}
          label={t("applications.machineApps")}
          groups={groups}
          selected={selected}
          onSelect={setSelected}
        />
        <div className="applications-inventory-search">
          <SearchBox
            label={t("applications.searchApps")}
            value={query}
            onChange={setQuery}
          />
        </div>
      </div>
      {machine.error && (
        <p role="alert" className="shrink-0 break-words text-xs text-danger">
          {machine.error}
        </p>
      )}
      <InventoryPanels
        id={id}
        groups={groups}
        selected={selected}
        query={query}
        renderRow={(app) => (
          <MachineAppRow
            key={app.id}
            app={app}
            machine={machine}
            busy={busy}
            agent={agent}
            records={records}
            run={run}
          />
        )}
      />
    </div>
  );
}
