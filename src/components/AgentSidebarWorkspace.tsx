import { FolderOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AgentSidebarLaunchResult } from "../lib/agentSidebarLaunch";
import type { Project } from "../lib/tauri";
import { worktreeDirectoryName } from "../lib/worktreeApi";
import { AgentDeliveryOpenTerminal } from "./AgentDeliveryFooter";
import { ThemedSelect } from "./ThemedSelect";

export function AgentSidebarWorkspace({
  projects,
  project,
  path,
  locked,
  selectProject,
  onOpen,
  command,
}: {
  projects: readonly Project[];
  project?: Project;
  path?: string;
  locked: boolean;
  selectProject: (id: string) => void;
  onOpen?: () => void;
  command?: AgentSidebarLaunchResult["launchCommand"];
}) {
  const { t } = useTranslation();
  const workspaceLabel = t("agentSidebar.workspace");
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2 px-3 pt-1">
      {onOpen && (
        <AgentDeliveryOpenTerminal
          command={command}
          className=""
          onOpen={onOpen}
        />
      )}
      <div className="ml-auto min-w-0">
        <ThemedSelect
          aria-label={workspaceLabel}
          title={path ?? workspaceLabel}
          renderValue={(_, name) =>
            path && path !== project?.path
              ? `${name} · ${worktreeDirectoryName(path)}`
              : name
          }
          leadingIcon={
            <FolderOpen
              size={13}
              className="shrink-0 text-muted"
              aria-hidden="true"
            />
          }
          className="h-7 min-w-0 max-w-full gap-1.5 rounded-md border-transparent bg-transparent px-1.5 py-0 text-xs text-secondary hover:bg-surface-hover"
          value={project?.id ?? ""}
          disabled={locked || !projects.length}
          onChange={(event) => selectProject(event.target.value)}
        >
          <option value="">{t("agentSidebar.chooseWorkspace")}</option>
          {projects.map((option) => (
            <option key={option.id} value={option.id}>
              {option.name}
            </option>
          ))}
        </ThemedSelect>
      </div>
    </div>
  );
}
