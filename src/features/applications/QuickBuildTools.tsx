import { LoaderCircle, Wrench } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../components/ThemedSelect";
import {
  buildToolsWorkflowId,
  type Batch,
  type BuildToolsRequest,
  type Machine,
} from "./api";

const platforms = ["native", "linux", "macos", "windows", "harmony"] as const;
const architectures = ["auto", "x86_64", "aarch64"] as const;

export function QuickBuildTools({
  machine,
  agent,
  busy,
  batch,
  submit,
}: {
  machine: Machine;
  agent: string | null;
  busy: boolean;
  batch: Batch | undefined;
  submit: (request: BuildToolsRequest) => void;
}) {
  const { t } = useTranslation();
  const { target } = machine;
  const ready = target.online;
  const [platform, setPlatform] =
    useState<BuildToolsRequest["platform"]>("native");
  const [architecture, setArchitecture] =
    useState<BuildToolsRequest["architecture"]>("auto");
  const [developer, setDeveloper] = useState(false);
  const [qt, setQt] = useState(false);
  const result = batch?.records.find(
    ({ change }) =>
      change.app_id === buildToolsWorkflowId && change.target_id === target.id,
  );
  const active = result?.status === "running" || result?.status === "pending";

  return (
    <form
      className="app-panel space-y-3 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (ready && !busy && agent)
          submit({
            target_id: target.id,
            platform,
            architecture,
            developer_workstation: developer,
            include_qt: qt,
          });
      }}
    >
      <header className="app-toolbar">
        <div className="min-w-0 space-y-1">
          <h2 className="text-sm font-semibold">
            {t("applications.quickBuild")}
          </h2>
          <p className="text-xs text-muted">
            {t("applications.quickBuildHelp")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            className="app-button-primary"
            disabled={!ready || !agent || busy}
            title={!agent ? t("applications.agentUnavailable") : undefined}
          >
            <Wrench size={14} aria-hidden="true" />
            {t("applications.startQuickBuild")}
          </button>
          {result && (
            <span
              role="status"
              className="flex items-center gap-1.5 self-end py-1 text-xs text-muted"
            >
              {active && (
                <LoaderCircle
                  size={14}
                  className="motion-safe:animate-spin"
                  aria-hidden="true"
                />
              )}
              {t(`applications.status.${result.status}`)}
            </span>
          )}
        </div>
      </header>
      {!ready && (
        <p role="status" className="text-sm text-muted">
          {t("applications.buildMachineOffline")}
        </p>
      )}
      <details className="app-panel-muted max-w-2xl p-2">
        <summary className="cursor-pointer text-sm text-secondary">
          {t("applications.quickBuildOptions")}
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-secondary">
            {t("applications.quickBuildPlatform")}
            <ThemedSelect
              aria-label={t("applications.quickBuildPlatform")}
              value={platform}
              disabled={busy}
              onChange={(event) => {
                const selected = platforms.find(
                  (value) => value === event.target.value,
                );
                if (selected) setPlatform(selected);
              }}
            >
              {platforms.map((value) => (
                <option key={value} value={value}>
                  {t(`applications.buildPlatforms.${value}`)}
                </option>
              ))}
            </ThemedSelect>
          </label>
          <label className="grid gap-1 text-xs text-secondary">
            {t("applications.quickBuildArchitecture")}
            <ThemedSelect
              aria-label={t("applications.quickBuildArchitecture")}
              value={architecture}
              disabled={busy}
              onChange={(event) => {
                const selected = architectures.find(
                  (value) => value === event.target.value,
                );
                if (selected) setArchitecture(selected);
              }}
            >
              {architectures.map((value) => (
                <option key={value} value={value}>
                  {t(`applications.buildArchitectures.${value}`)}
                </option>
              ))}
            </ThemedSelect>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={developer}
              disabled={busy}
              onChange={(event) => setDeveloper(event.target.checked)}
            />
            {t("applications.quickBuildVscode")}
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={qt}
              disabled={busy}
              onChange={(event) => setQt(event.target.checked)}
            />
            {t("applications.quickBuildQt")}
          </label>
        </div>
      </details>
    </form>
  );
}
