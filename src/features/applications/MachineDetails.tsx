import { CoreInstallGuide } from "../../components/CoreInstallGuide";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { AgentPlan } from "./AgentPlan";
import {
  SegmentedTabPanel,
  SegmentedTabs,
} from "../../components/SegmentedTabs";
import { MachineApps } from "./Inventory";
import { QuickBuildTools } from "./QuickBuildTools";
import type {
  Application,
  Batch,
  BuildToolsRequest,
  Change,
  Machine,
  Mode,
} from "./api";

const HERDR_UNRESPONSIVE = "The Herdr connection stopped responding";
const tabs = ["machineApps", "agentTools"] as const;
export type MachineTab = (typeof tabs)[number];

function MachineError({ machine }: { machine: Machine }) {
  const { t } = useTranslation();
  const [guideError, setGuideError] = useState("");
  const unresponsive =
    !machine.target.local && machine.error === HERDR_UNRESPONSIVE;
  return (
    <div role="alert" className="shrink-0 break-words text-xs text-danger">
      {unresponsive ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {t("applications.herdrUnresponsive", { name: machine.target.name })}
          </span>
          <CoreInstallGuide
            label={t("herdr.coreInstall")}
            onError={setGuideError}
          />
          {guideError && <span>{guideError}</span>}
        </div>
      ) : (
        machine.error
      )}
    </div>
  );
}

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
  return (
    <div className="applications-pane gap-3">
      <div className="app-toolbar shrink-0">
        <SegmentedTabs
          id={id}
          label={
            machine.target.local ? t("applications.local") : machine.target.name
          }
          tabs={tabs.map((tab) => ({
            id: tab,
            label: t(`applications.${tab}`),
          }))}
          selected={activeTab}
          onSelect={selectTab}
        />
        {activeTab === "agentTools" && agent && (
          <span className="text-xs text-muted">
            {t("applications.defaultAgent", { agent })}
          </span>
        )}
      </div>
      {machine.error && <MachineError machine={machine} />}
      <SegmentedTabPanel
        id={id}
        tab="machineApps"
        active={activeTab === "machineApps"}
        className="applications-pane"
      >
        <MachineApps
          apps={apps}
          agent={agent}
          machine={machine}
          busy={busy || Boolean(machine.checking_versions)}
          run={run}
          records={batch?.records}
        />
      </SegmentedTabPanel>
      <SegmentedTabPanel
        id={id}
        tab="agentTools"
        active={activeTab === "agentTools"}
        className="applications-scroll space-y-3"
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
      </SegmentedTabPanel>
    </div>
  );
}
