import { useContext, useState } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../components/ThemedSelect";
import { AppInventory, MachineApps, MachineInventory } from "./Inventory";
import { ApplicationsSidebar } from "./ApplicationsSidebar";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { useApplications } from "./useApplications";
import type { Application } from "./api";

const sections = ["byApp", "byMachine", "configuration"] as const;
const scopes = ["all", "local", "remote"] as const;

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

export function ApplicationManager({
  openExecutions,
}: { openExecutions?: () => void } = {}) {
  const { t } = useTranslation();
  const [section, setSection] = useState<(typeof sections)[number] | "machine">(
    "byApp",
  );
  const [inventoryView, setInventoryView] = useState<"byApp" | "byMachine">(
    "byApp",
  );
  const [machineId, setMachineId] = useState<string | null>(null);
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const isOverview = section === "byApp" || section === "byMachine";
  const [scope, setScope] = useState<(typeof scopes)[number]>("all");
  const {
    overview,
    session,
    history,
    error,
    loading,
    inventoryComplete,
    checkedAt,
    inventoryTimedOut,
    busy,
    switchSession,
    refresh,
    run,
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
  const pageName =
    section === "machine" && machine
      ? machine.target.local
        ? t("applications.local")
        : machine.target.name
      : section === "configuration"
        ? t(`applications.${section}`)
        : t("applications.title");

  function selectSection(next: (typeof sections)[number]) {
    if (next === "byApp" || next === "byMachine") setInventoryView(next);
    setSection(next);
  }

  function selectMachine(id: string) {
    setMachineId(id);
    setSection("machine");
  }

  return (
    <main className="app-page applications-page mx-auto p-3">
      {sidebar &&
        createPortal(
          <ApplicationsSidebar
            machines={overview?.machines}
            loading={loading}
            section={isOverview ? "overview" : section}
            selectedMachine={machineId}
            selectSection={(next) =>
              setSection(next === "overview" ? inventoryView : next)
            }
            selectMachine={selectMachine}
          />,
          sidebar,
        )}
      <header className="app-page-header app-toolbar">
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
            {checkedAt && (
              <span className="text-xs text-muted">
                {t("applications.lastChecked", {
                  time: checkedAt.toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                })}
              </span>
            )}
            <button
              type="button"
              className="app-button-secondary"
              disabled={busy || loading}
              onClick={() => void refresh(true)}
            >
              <RefreshCw
                size={15}
                aria-hidden="true"
                className={loading ? "motion-safe:animate-spin" : undefined}
              />
              {t(loading ? "applications.checking" : "applications.refresh")}
            </button>
          </div>
        )}
      </header>
      {(isOverview || !sidebar) && (
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="app-segmented flex-wrap"
            role="group"
            aria-label={t("applications.title")}
          >
            {(sidebar ? sections.slice(0, 2) : sections).map((item) => (
              <button
                type="button"
                key={item}
                aria-pressed={section === item}
                className={`app-segmented-button ${section === item ? "app-segmented-button-active" : ""}`}
                onClick={() => selectSection(item)}
              >
                {t(`applications.${item}`)}
              </button>
            ))}
          </div>
          {isOverview && overview && (
            <div className="flex flex-wrap items-center gap-2">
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
              {overview.sessions.length > 1 && (
                <ThemedSelect
                  aria-label={t("applications.session")}
                  disabled={locked}
                  value={session}
                  onChange={(event) => switchSession(event.target.value)}
                >
                  {overview.sessions.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </ThemedSelect>
              )}
            </div>
          )}
          {overview?.agent && (
            <span className="ml-auto text-xs text-muted">
              {t("applications.defaultAgent", { agent: overview.agent })}
            </span>
          )}
        </div>
      )}
      {!overview && loading && (
        <LoadingFeedback label={t("applications.loadingInventory")} />
      )}
      {overview && loading && (
        <div
          role="status"
          className="flex items-center gap-2 text-xs text-muted"
        >
          <LoaderCircle
            size={14}
            className="shrink-0 text-accent-light motion-safe:animate-spin"
            aria-hidden="true"
          />
          {t("applications.loadingRemaining")}
        </div>
      )}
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
      {latest && (
        <div className="app-toolbar app-panel p-2.5">
          <span role="status" className="text-sm">
            {t(busy ? "applications.running" : "applications.lastExecution")} ·{" "}
            {t("applications.failedCount", {
              count: latest.records.filter(
                (record) => record.status === "failed",
              ).length,
            })}
          </span>
          {openExecutions && (
            <button
              type="button"
              className="app-button-ghost"
              onClick={openExecutions}
            >
              {t("applications.history")}
            </button>
          )}
        </div>
      )}
      {busy && !latest && (
        <p role="status" className="text-sm text-muted">
          {t("applications.running")}
        </p>
      )}
      {overview && section === "configuration" && (
        <CatalogEditor
          catalog={overview.catalog}
          disabled={locked}
          save={configure}
        />
      )}
      {overview &&
        section === "machine" &&
        (machine ? (
          <MachineApps
            key={machine.target.id}
            apps={overview.catalog}
            machine={machine}
            busy={locked}
            run={run}
            records={latest?.records}
          />
        ) : (
          <p className="text-sm text-muted" role="status">
            {t("applications.machineUnavailable")}
          </p>
        ))}
      {overview && isOverview && (
        <>
          {scope !== "local" && overview.remote_error && (
            <p role="status" className="break-words text-xs text-muted">
              {overview.remote_error}
            </p>
          )}
          {section === "byApp" ? (
            <AppInventory
              apps={overview.catalog}
              machines={scoped}
              busy={locked}
              run={run}
              records={latest?.records}
              onOpenMachine={selectMachine}
            />
          ) : (
            <MachineInventory
              key={`${scope}:${session}`}
              apps={overview.catalog}
              machines={scoped}
              busy={locked}
              agent={overview.agent}
              run={run}
              records={latest?.records}
            />
          )}
        </>
      )}
    </main>
  );
}
