import { Activity } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { fleetMonitorMachineUrl } from "@app/fleet-monitor";
import {
  ApplicationManager,
  type ApplicationViewDraft,
} from "../features/applications/ApplicationManager";

let lastApplicationDraft: ApplicationViewDraft | undefined;

function saveApplicationDraft(draft: ApplicationViewDraft) {
  lastApplicationDraft = draft;
}

export function ApplicationManagerRoute() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const machine = params.get("machine");
  const source = params.get("source");
  const draft =
    lastApplicationDraft &&
    (!source || lastApplicationDraft.source === source) &&
    (!machine ||
      (lastApplicationDraft.machineId === machine &&
        lastApplicationDraft.section === "machine"))
      ? lastApplicationDraft
      : undefined;
  return (
    <ApplicationManager
      key={JSON.stringify([machine, source])}
      initialMachineId={machine}
      initialSource={source ?? undefined}
      draft={draft}
      onDraftChange={saveApplicationDraft}
      renderMachineAction={(id, session) => {
        const url = fleetMonitorMachineUrl(id, session);
        return (
          url && (
            <Link to={url} className="app-button-secondary">
              <Activity size={15} aria-hidden="true" />
              {t("fleetMonitor.openMonitor")}
            </Link>
          )
        );
      }}
    />
  );
}
