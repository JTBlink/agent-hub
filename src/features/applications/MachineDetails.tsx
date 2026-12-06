import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentPlan } from "./AgentPlan";
import { ApplicationTabPanel, ApplicationTabs } from "./ApplicationTabs";
import { MachineApps, SearchBox } from "./Inventory";
import { QuickBuildTools } from "./QuickBuildTools";
import { matchesApp } from "./catalogView";
import type {
  Application,
  Batch,
  BuildToolsRequest,
  Change,
  Machine,
  Mode,
} from "./api";

const tabs = ["machineApps", "agentTools"] as const;
export type MachineTab = (typeof tabs)[number];

export function MachineDetails({
  machine,
  activeTab,
  selectTab,
  batchTargets,
  apps,
  agent,
  busy,
  batch,
  run,
  runBuildTools,
}: {
  machine: Machine;
  activeTab: MachineTab;
  selectTab: (tab: MachineTab) => void;
  batchTargets: Machine[];
  apps: Application[];
  agent: string | null;
  busy: boolean;
  batch?: Batch;
  run: (changes: Change[], mode: Mode) => void;
  runBuildTools: (request: BuildToolsRequest) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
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
  const installedCount = visible.filter(
    (app) => machine.installed[app.id],
  ).length;

  return (
    <div className="space-y-3">
      <div className="app-toolbar">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
          <ApplicationTabs
            id={id}
            label={
              machine.target.local
                ? t("applications.local")
                : machine.target.name
            }
            tabs={tabs.map((tab) => ({
              id: tab,
              label: t(`applications.${tab}`),
            }))}
            selected={activeTab}
            onSelect={selectTab}
          />
          {activeTab === "machineApps" && (
            <span className="text-xs text-muted">
              {t("applications.installed")} · {installedCount}
            </span>
          )}
        </div>
        {activeTab === "machineApps" ? (
          <div className="applications-inventory-search">
            <SearchBox
              label={t("applications.searchApps")}
              value={query}
              onChange={setQuery}
            />
          </div>
        ) : (
          agent && (
            <span className="text-xs text-muted">
              {t("applications.defaultAgent", { agent })}
            </span>
          )
        )}
      </div>
      <ApplicationTabPanel
        id={id}
        tab="machineApps"
        active={activeTab === "machineApps"}
      >
        <MachineApps
          key={query}
          apps={visible}
          agent={agent}
          machine={machine}
          busy={busy || Boolean(machine.checking_versions)}
          run={run}
          records={batch?.records}
        />
      </ApplicationTabPanel>
      <ApplicationTabPanel
        id={id}
        tab="agentTools"
        active={activeTab === "agentTools"}
      >
        <QuickBuildTools
          machine={machine}
          agent={agent}
          busy={busy}
          batch={batch}
          submit={runBuildTools}
        />
        <AgentPlan
          apps={apps}
          machines={batchTargets}
          agent={agent}
          busy={busy || batchTargets.some((target) => target.checking_versions)}
          run={run}
        />
      </ApplicationTabPanel>
    </div>
  );
}
