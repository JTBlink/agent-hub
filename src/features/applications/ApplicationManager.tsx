import { useContext, useId, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../components/ThemedSelect";
import { AppInventory } from "./Inventory";
import { MachineDetails, type MachineTab } from "./MachineDetails";
import {
  SegmentedTabPanel,
  SegmentedTabs,
} from "../../components/SegmentedTabs";
import {
  ApplicationsSidebar,
  type ApplicationSection,
} from "./ApplicationsSidebar";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { useApplications } from "./useApplications";
import type { Application } from "./api";

const scopes = ["all", "local", "remote"] as const;
const applicationSections = ["overview", "configuration"] as const;

function LoadingFeedback({ label }: { label: string }) {
  return (
    <div
      className="app-panel-muted flex min-h-40 items-center justify-center gap-2 p-4 text-center text-sm text-muted"
      role="status"
    >
      <LoaderCircle
        size={20}
        className="shrink-0 text-accent-light motion-safe:animate-spin"
        aria-hidden="true"
      />
      {label}
    </div>
  );
}

function CatalogEditor({
  catalog,
  disabled,
  save,
}: {
  catalog: Application[];
  disabled: boolean;
  save: (draft: string | null) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [appId, setAppId] = useState(catalog[0]?.id ?? "");
  const [system, setSystem] = useState("");
  const [draftUrl, setDraftUrl] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const app = catalog.find((item) => item.id === appId) ?? catalog[0];
  const systems = Object.keys(app?.recipes ?? {});
  const selectedSystem = systems.includes(system) ? system : (systems[0] ?? "");
  const recipe = app?.recipes[selectedSystem];
  const original = recipe?.download_url ?? "";
  const value = draftUrl ?? original;
  const hasChanges = value.trim() !== original;

  function resetDraft() {
    setDraftUrl(undefined);
    setSaved(false);
  }

  async function submit() {
    if (!app || !recipe || !hasChanges) return;
    const next = catalog.map((item) =>
      item.id === app.id
        ? {
            ...item,
            recipes: {
              ...item.recipes,
              [selectedSystem]: {
                ...recipe,
                download_url: value.trim() || undefined,
              },
            },
          }
        : item,
    );
    setSaving(true);
    if (await save(JSON.stringify(next))) {
      setDraftUrl(undefined);
      setSaved(true);
    }
    setSaving(false);
  }

  return (
    <form
      className="app-panel max-w-2xl space-y-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-sm text-muted">{t("applications.catalogHelp")}</p>
      <div className="flex flex-wrap gap-3">
        <label className="grid gap-1 text-xs text-secondary">
          {t("applications.catalogApplication")}
          <ThemedSelect
            aria-label={t("applications.catalogApplication")}
            disabled={saving}
            value={app?.id ?? ""}
            onChange={(event) => {
              setAppId(event.target.value);
              setSystem("");
              resetDraft();
            }}
          >
            {catalog.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </ThemedSelect>
        </label>
        <label className="grid gap-1 text-xs text-secondary">
          {t("applications.catalogSystem")}
          <ThemedSelect
            aria-label={t("applications.catalogSystem")}
            disabled={saving || !systems.length}
            value={selectedSystem}
            onChange={(event) => {
              setSystem(event.target.value);
              resetDraft();
            }}
          >
            {systems.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </ThemedSelect>
        </label>
      </div>
      {recipe ? (
        <label className="grid gap-1 text-xs text-secondary">
          {t("applications.downloadUrl")}
          <input
            type="url"
            className="app-input w-full font-mono"
            value={value}
            disabled={saving}
            placeholder="https://"
            onChange={(event) => {
              setDraftUrl(event.target.value);
              setSaved(false);
            }}
          />
        </label>
      ) : (
        <p className="text-sm text-muted">{t("applications.noRecipe")}</p>
      )}
      <div className="flex items-center justify-end gap-2">
        {saved && (
          <span className="text-xs text-success" role="status">
            {t("applications.saved")}
          </span>
        )}
        <button
          type="submit"
          className="app-button-primary"
          disabled={disabled || saving || !hasChanges}
        >
          {t("applications.save")}
        </button>
      </div>
    </form>
  );
}

export function ApplicationManager() {
  const { t } = useTranslation();
  const [section, setSection] = useState<ApplicationSection>("overview");
  const [machineId, setMachineId] = useState<string | null>(null);
  const [machineTab, setMachineTab] = useState<MachineTab>("machineApps");
  const [multiple, setMultiple] = useState(false);
  const [extraTargets, setExtraTargets] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const overviewId = useId();
  const isOverview = section === "overview";
  const selectedTab = section === "machine" ? "overview" : section;
  const [scope, setScope] = useState<(typeof scopes)[number]>("all");
  const {
    overview,
    session,
    history,
    error,
    loading,
    inventoryComplete,
    checkedAt,
    targetCheckedAt,
    inventoryTimedOut,
    busy,
    switchSession,
    refresh,
    checkMachine,
    run,
    runBuildTools,
    configure,
  } = useApplications();
  const scoped =
    overview?.machines.filter(
      (item) => scope === "all" || item.target.local === (scope === "local"),
    ) ?? [];
  const locked = busy || loading || !inventoryComplete;
  const latest = history[0];
  const machine = overview?.machines.find(
    ({ target }) => target.id === machineId,
  );
  const machineBatch =
    machine &&
    history.find(
      (batch) =>
        (machine.target.local || batch.session === session) &&
        batch.records.some(
          ({ change }) => change.target_id === machine.target.id,
        ),
    );
  const checking = isOverview ? loading : Boolean(machine?.checking_versions);
  const machineCheckedAt = machineId
    ? targetCheckedAt.get(machineId)
    : undefined;
  const lastChecked =
    !isOverview &&
    machineCheckedAt &&
    (!checkedAt || machineCheckedAt > checkedAt)
      ? machineCheckedAt
      : checkedAt;
  const pageName =
    section === "machine" && machine
      ? machine.target.local
        ? t("applications.local")
        : machine.target.name
      : t(
          section === "configuration"
            ? "applications.configuration"
            : "applications.title",
        );

  function selectMachine(id: string) {
    if (section !== "machine" || id !== machineId) {
      setMachineTab("machineApps");
      setMultiple(false);
      setExtraTargets(new Set());
    }
    setMachineId(id);
    setSection("machine");
  }

  const remoteSourcePicker = overview && overview.sessions.length > 1 && (
    <div
      className={
        sidebar
          ? "grid min-w-0 gap-1 px-2 py-2"
          : "flex min-w-0 items-center gap-1.5"
      }
    >
      <span className="shrink-0 text-xs text-muted" aria-hidden="true">
        {t("applications.remoteSource")}
      </span>
      <ThemedSelect
        aria-label={t("applications.remoteSource")}
        title={t("applications.remoteSourceHelp")}
        menuTitle={t("applications.session")}
        className={sidebar ? "w-full" : undefined}
        fitContent
        singleLineOptions
        disabled={busy || loading}
        value={session}
        onChange={(event) => {
          setMultiple(false);
          setExtraTargets(new Set());
          if (section === "machine" && !machine?.target.local) {
            setMachineId(null);
            setSection("overview");
          }
          switchSession(event.target.value);
        }}
      >
        {overview.sessions.map((item) => (
          <option key={item} value={item}>
            {item === "default"
              ? t("applications.defaultSession")
              : item.replace(/^hc:/, "")}
          </option>
        ))}
      </ThemedSelect>
    </div>
  );
  const inventoryFilters = isOverview && overview && (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <div
        className="app-segmented"
        role="group"
        aria-label={t("applications.machineScope")}
      >
        {scopes.map((item) => (
          <button
            type="button"
            key={item}
            aria-pressed={scope === item}
            className={`app-segmented-button ${scope === item ? "app-segmented-button-active" : ""}`}
            onClick={() => setScope(item)}
          >
            {t(`applications.${item}`)}
          </button>
        ))}
      </div>
      {!sidebar && remoteSourcePicker}
    </div>
  );
  const progressLabel = t(
    isOverview
      ? "applications.loadingRemaining"
      : "applications.loadingMachine",
  );
  const inventoryProgress = (isOverview
    ? overview && loading
    : machine?.checking_versions) && (
    <div
      role="status"
      className="flex min-w-0 items-center gap-2 text-xs text-muted"
    >
      <LoaderCircle
        size={14}
        className="shrink-0 text-accent-light motion-safe:animate-spin"
        aria-hidden="true"
      />
      <span className="truncate" title={progressLabel}>
        {progressLabel}
      </span>
    </div>
  );

  let content: ReactNode = null;
  if (overview) {
    switch (section) {
      case "overview":
        content = (
          <AppInventory
            apps={overview.catalog}
            machines={scoped}
            filters={inventoryFilters}
            progress={inventoryProgress}
            records={latest?.records.filter(
              ({ change }) =>
                change.target_id === "local" || latest.session === session,
            )}
            onOpenMachine={selectMachine}
          />
        );
        break;
      case "configuration":
        content = (
          <div className="applications-scroll">
            <CatalogEditor
              catalog={overview.catalog}
              disabled={locked}
              save={configure}
            />
          </div>
        );
        break;
      case "machine":
        content = machine ? (
          <MachineDetails
            key={`${session}:${machine.target.id}`}
            machine={machine}
            activeTab={machineTab}
            selectTab={setMachineTab}
            batchTargets={[
              machine,
              ...(multiple
                ? overview.machines.filter(
                    ({ target }) =>
                      target.id !== machine.target.id &&
                      extraTargets.has(target.id),
                  )
                : []),
            ]}
            apps={overview.catalog}
            agent={overview.agent}
            busy={busy}
            batch={machineBatch}
            run={run}
            runBuildTools={runBuildTools}
          />
        ) : (
          <p className="text-sm text-muted" role="status">
            {t("applications.machineUnavailable")}
          </p>
        );
        break;
    }
  }

  return (
    <main className="app-page applications-page mx-auto min-h-0 flex-1 p-3">
      {sidebar &&
        createPortal(
          <ApplicationsSidebar
            machines={overview?.machines}
            loading={loading}
            remoteSource={remoteSourcePicker}
            batchSelection={
              section === "machine" &&
              machineTab === "agentTools" &&
              overview?.machines.some(
                ({ target, error }) =>
                  target.id !== machineId && target.online && !error,
              )
                ? {
                    multiple,
                    extraTargets,
                    disabled: busy,
                    toggleMultiple: () => {
                      setMultiple(!multiple);
                      if (multiple) setExtraTargets(new Set());
                    },
                    toggleTarget: (id, checked) => {
                      setExtraTargets((current) => {
                        const next = new Set(current);
                        if (checked) next.add(id);
                        else next.delete(id);
                        return next;
                      });
                    },
                  }
                : undefined
            }
            section={section}
            selectedMachine={machineId}
            selectSection={setSection}
            selectMachine={selectMachine}
          />,
          sidebar,
        )}
      <header className="app-page-header app-toolbar shrink-0">
        <div>
          <h1 className="app-page-title">{pageName}</h1>
          {isOverview && (
            <p className="app-page-subtitle">{t("applications.subtitle")}</p>
          )}
          {section === "machine" && machine && (
            <p className="app-page-subtitle">
              {[
                t(
                  machine.target.online
                    ? "applications.online"
                    : "applications.offline",
                ),
                machine.target.os,
                machine.target.arch,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
        {(isOverview || section === "machine") && (
          <div className="flex flex-wrap items-center gap-2">
            {lastChecked && (
              <span className="text-xs text-muted">
                {t("applications.lastChecked", {
                  time: lastChecked.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })}
              </span>
            )}
            <button
              type="button"
              className="app-button-secondary"
              disabled={
                busy || checking || (!isOverview && !machine?.target.online)
              }
              onClick={() => {
                if (isOverview) void refresh(true);
                else if (machine) void checkMachine(machine.target.id);
              }}
            >
              <RefreshCw
                size={15}
                aria-hidden="true"
                className={checking ? "motion-safe:animate-spin" : undefined}
              />
              {t(checking ? "applications.checking" : "applications.refresh")}
            </button>
          </div>
        )}
      </header>
      {!sidebar && (
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedTabs
            id={overviewId}
            label={t("applications.title")}
            tabs={applicationSections.map((item) => ({
              id: item,
              label: t(`applications.${item}`),
            }))}
            selected={selectedTab}
            onSelect={setSection}
          />
        </div>
      )}
      {!overview && loading && (
        <LoadingFeedback label={t("applications.loadingInventory")} />
      )}
      {section === "machine" && inventoryProgress}
      {(error || inventoryTimedOut) && (
        <div role="alert" className="app-panel app-toolbar p-2">
          <p className="min-w-0 break-words text-danger">
            {inventoryTimedOut ? t("applications.inventoryTimeout") : error}
          </p>
          {(!overview || inventoryTimedOut) && (
            <button
              type="button"
              className="app-button-secondary"
              onClick={() => void refresh()}
              disabled={loading}
            >
              {t("common.retry")}
            </button>
          )}
        </div>
      )}
      {isOverview && scope !== "local" && overview?.remote_error && (
        <p role="status" className="break-words text-xs text-muted">
          {overview.remote_error}
        </p>
      )}
      {sidebar
        ? content
        : applicationSections.map((item) => (
            <SegmentedTabPanel
              key={item}
              id={overviewId}
              tab={item}
              active={selectedTab === item}
              className="applications-pane"
            >
              {selectedTab === item && content}
            </SegmentedTabPanel>
          ))}
    </main>
  );
}
