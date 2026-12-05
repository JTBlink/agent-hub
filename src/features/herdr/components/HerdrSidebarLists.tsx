import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";
import { HerdrAgentList } from "./HerdrAgentList";
import {
  HerdrWorkspaceHeading,
  HerdrWorkspaceList,
} from "./HerdrWorkspaceList";
import { navigateHerdrList } from "./herdrListNavigation";
import type { HerdrSidebarView } from "./HerdrSidebarViewTabs";

export function HerdrSidebarLists({
  id,
  view,
  compact,
  ready,
  onCreate,
  disableCreate,
  workspaces,
  agents,
}: {
  id: string;
  view: HerdrSidebarView;
  compact: boolean;
  ready: boolean;
  onCreate?: () => void;
  disableCreate: boolean;
  workspaces: ComponentProps<typeof HerdrWorkspaceList>;
  agents: ComponentProps<typeof HerdrAgentList>;
}) {
  const { t } = useTranslation();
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
        <HerdrWorkspaceHeading
          spaces={workspaces.spaces}
          onCreate={onCreate}
          disableCreate={disableCreate}
        />
        <div
          className="min-h-0 flex-1 overflow-y-auto px-1 pb-1"
          onKeyDown={navigateHerdrList}
        >
          {ready && <HerdrWorkspaceList {...workspaces} />}
          {ready && !workspaces.spaces.length && (
            <p className="px-3 py-2 text-xs text-muted">
              {t(compact ? "herdr.noCoreWorkspaces" : "herdr.noWorkspaces")}
            </p>
          )}
        </div>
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
        {ready && <HerdrAgentList {...agents} />}
      </div>
    </div>
  );
}
