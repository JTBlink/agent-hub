import { HerdrProjectGroups } from "./HerdrProjectGroups";
import { localMachineLabel } from "../remote/machineStatus";
import { useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";
import { HerdrAgentList } from "./HerdrAgentList";
import { HerdrWorkspaceList } from "./HerdrWorkspaceList";
import {
  HerdrWorkspaceHeading,
  type GroupActions,
} from "./HerdrWorkspaceHeading";
import { countHerdrWorkspaces } from "../lib/herdrWorkspaces";
import { navigateHerdrList } from "./herdrListNavigation";
import { HerdrMachineGroupHeading } from "./HerdrMachineGroupHeading";
import type { HerdrSidebarView } from "./HerdrSidebarViewTabs";

export function HerdrSidebarLists({
  id,
  view,
  compact,
  ready,
  onCreate,
  disableCreate,
  activeSpace,
  onOrganize,
  onOpenProject,
  workspaces,
  workspaceGroups,
  localGroup,
  agents,
}: {
  id: string;
  view: HerdrSidebarView;
  compact: boolean;
  ready: boolean;
  onCreate?: () => void;
  disableCreate: boolean;
  activeSpace?: string;
  onOpenProject?: (id: string, path: string) => void;
  onOrganize?: (groups: string[][]) => Promise<boolean>;
  workspaces: ComponentProps<typeof HerdrWorkspaceList>;
  workspaceGroups?: ReactNode;
  localGroup?: {
    session?: string;
    hostname?: string;
    folded: boolean;
    connected: boolean;
    onFold: () => void;
    onCreate?: () => void;
  };
  agents: ComponentProps<typeof HerdrAgentList>;
}) {
  const { t } = useTranslation();
  const [folded, fold] = useState(false);
  const localMachine = localMachineLabel(
    t("herdr.remote.local"),
    localGroup?.hostname,
  );
  const localId = `${id}-local-workspaces`;
  const panel = (rows: ReactNode, groups?: GroupActions) => (
    <>
      <HerdrWorkspaceHeading
        folded={folded}
        toggle={() => fold(!folded)}
        count={localGroup ? undefined : countHerdrWorkspaces(workspaces.spaces)}
        onCreate={onCreate}
        groups={groups}
        disableCreate={disableCreate}
      />
      <div
        className="min-h-0 flex-1 overflow-y-auto px-1 pb-1"
        hidden={folded}
        onKeyDown={navigateHerdrList}
      >
        {localGroup && (
          <HerdrMachineGroupHeading
            name={localMachine.label}
            copyName={localMachine.name}
            session={localGroup.session}
            listId={localId}
            local
            folded={localGroup.folded}
            connected={localGroup.connected}
            status={t(
              localGroup.connected
                ? "herdr.remote.states.connected"
                : "herdr.remote.states.unknown",
            )}
            onFold={localGroup.onFold}
            onCreate={localGroup.onCreate}
            createDisabled={disableCreate}
          />
        )}
        <div
          id={localGroup ? localId : undefined}
          hidden={localGroup?.folded}
          className={localGroup ? "pl-1" : undefined}
        >
          {!localGroup?.folded && (ready || groups) && rows}
          {ready &&
            !localGroup?.folded &&
            !workspaces.spaces.length &&
            !groups?.hasGroups && (
              <p className="px-3 py-2 text-xs text-muted">
                {t(
                  localGroup
                    ? "herdr.noWorkspaces"
                    : compact
                      ? "herdr.noCoreWorkspaces"
                      : "herdr.noWorkspaces",
                )}
              </p>
            )}
        </div>
        {workspaceGroups}
      </div>
    </>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section
        id={`${id}-panel-workspaces`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-workspaces`}
        hidden={view !== "workspaces"}
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          view !== "workspaces" && "hidden",
        )}
      >
        {workspaces.onManageSpace ? (
          <HerdrProjectGroups
            key={workspaces.session}
            session={workspaces.session ?? "default"}
            spaces={workspaces.spaces}
            allSpaces={workspaces.allSpaces}
            registered={workspaces.projects}
            reorder={workspaces.onReorder}
            openProject={onOpenProject}
            activeSpace={activeSpace}
            onOrganize={onOrganize}
            disabled={workspaces.disabled}
            panel={panel}
            render={(rows) => (
              <HerdrWorkspaceList
                {...workspaces}
                spaces={rows}
                allSpaces={workspaces.allSpaces ?? workspaces.spaces}
              />
            )}
          />
        ) : (
          panel(<HerdrWorkspaceList {...workspaces} />)
        )}
      </section>
      <div
        id={`${id}-panel-agents`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-agents`}
        hidden={view !== "agents"}
        className={cn(
          "flex min-h-0 flex-1 flex-col",
          view !== "agents" && "hidden",
        )}
      >
        {(ready || agents.agents.length > 0) && <HerdrAgentList {...agents} />}
      </div>
    </div>
  );
}
