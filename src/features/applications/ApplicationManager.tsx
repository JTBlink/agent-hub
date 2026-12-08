import { useAgentPageContext } from "../../hooks/useAgentSidebar";
import {
  useContext,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { machineConnectionLabel } from "./machineConnection";
import { createPortal } from "react-dom";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HerdrMachineSidebarControls } from "@app/herdr";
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
import { CatalogEditor } from "./CatalogEditor";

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

export interface ApplicationViewDraft {
  source: string;
  section: ApplicationSection;
  machineId: string | null;
  machineTab: MachineTab;
  multiple: boolean;
  extraTargets: ReadonlySet<string>;
  scope: (typeof scopes)[number];
}

export function ApplicationManager({
  initialMachineId = null,
  initialSource = "default",
  draft,
  onDraftChange,
  renderMachineAction,
}: {
  initialMachineId?: string | null;
  initialSource?: string;
  draft?: ApplicationViewDraft;
  onDraftChange?: (draft: ApplicationViewDraft) => void;
  renderMachineAction?: (id: string, source: string) => ReactNode;
} = {}) {
  const { t } = useTranslation();
  const [section, setSection] = useState<ApplicationSection>(
    draft?.section ?? (initialMachineId ? "machine" : "overview"),
  );
  const [machineId, setMachineId] = useState<string | null>(
    draft ? draft.machineId : initialMachineId,
  );
  const [machineTab, setMachineTab] = useState<MachineTab>(
    draft?.machineTab ?? "machineApps",
  );
  const [multiple, setMultiple] = useState(draft?.multiple ?? false);
  const [extraTargets, setExtraTargets] = useState<ReadonlySet<string>>(
    () => draft?.extraTargets ?? new Set(),
  );
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const overviewId = useId();
  const isOverview = section === "overview";
  const selectedTab = section === "machine" ? "overview" : section;
  const [scope, setScope] = useState<(typeof scopes)[number]>(
    draft?.scope ?? "all",
  );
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
  } = useApplications(draft?.source ?? initialSource);
  const currentSource = useRef<string | undefined>(session);
  useLayoutEffect(() => {
    currentSource.current = session;
    return () => {
      currentSource.current = undefined;
    };
  }, [session]);

  const scoped =
    overview?.machines.filter(
      (item) => scope === "all" || item.target.local === (scope === "local"),
    ) ?? [];
  const locked = busy || loading || !inventoryComplete;
  const latest = history[0];
  const machine = overview?.machines.find(
    ({ target }) => target.id === machineId,
  );
  const eligibleExtras =
    overview?.machines.filter(
      ({ target, error }) =>
        target.online && !error && extraTargets.has(target.id),
    ) ?? [];
  const eligibleExtraIds = new Set(
    eligibleExtras.map(({ target }) => target.id),
  );
  if (
    inventoryComplete &&
    overview &&
    eligibleExtraIds.size !== extraTargets.size
  )
    setExtraTargets(eligibleExtraIds);
  useLayoutEffect(() => {
    onDraftChange?.({
      source: session,
      section,
      machineId,
      machineTab,
      multiple,
      extraTargets,
      scope,
    });
  }, [
    onDraftChange,
    session,
    section,
    machineId,
    machineTab,
    multiple,
    extraTargets,
    scope,
  ]);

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

  useAgentPageContext(() => ({
    id: `applications:${session ?? "default"}:${section}:${machineId ?? ""}`,
    title: t("applications.title"),
    fields: [
      { label: t("agentSidebar.view"), value: pageName },
      {
        label: t("agentSidebar.visibleItems"),
        value: isOverview && overview ? scoped.length : undefined,
      },
      {
        label: t("applications.status"),
        value:
          machine && section === "machine"
            ? t(
                machine.target.online
                  ? "fleetMonitor.online"
                  : "fleetMonitor.offline",
              )
            : undefined,
      },
    ],
  }));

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
                ? eligibleExtras.filter(
                    ({ target }) => target.id !== machine.target.id,
                  )
                : []),
            ]}
            apps={overview.catalog}
            agent={overview.agent}
            busy={
              busy || (multiple && extraTargets.size > 0 && !inventoryComplete)
            }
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
            machineControls={
              <HerdrMachineSidebarControls
                session={session}
                selectedId={section === "machine" ? machineId : null}
                onSelect={(id) =>
                  id === null ? setSection("overview") : selectMachine(id)
                }
                onMachinesChanged={() => {
                  if (currentSource.current === session) void refresh();
                }}
              />
            }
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
                    disabled:
                      busy ||
                      (multiple && extraTargets.size > 0 && !inventoryComplete),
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
                t(machineConnectionLabel(machine.target)),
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
            {section === "machine" &&
              machine &&
              renderMachineAction?.(machine.target.id, session)}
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
