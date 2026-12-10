import { useId, useState, type ComponentProps, type ReactNode } from "react";
import { Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../../../components/CardActionMenu";
import type { HerdrPane, HerdrSnapshot } from "../lib/herdrControlApi";
import { HerdrSidebarHeader } from "../components/HerdrSidebarHeader";
import { agentNeedsAttention } from "../lib/herdrAgentPresentation";
import { HerdrSidebarLists } from "../components/HerdrSidebarLists";
import type { HerdrSidebarView } from "../components/HerdrSidebarViewTabs";
import {
  remoteScope,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";
import { requestRemoteWorkspaceAction, useRemoteState } from "./remoteState";
import { pinRemote } from "./api";
import {
  remoteAgentKind,
  remoteWorkspaceRow,
  remoteTabTitle,
} from "./workspacePresentation";

const workspaceKey = (space: string) =>
  space === standaloneSpace ? space : `hc:space/${space}`;
const rawWorkspace = (key: string) => key.replace(/^hc:space\//, "");
const tabKey = (space: string, tab: string) => JSON.stringify([space, tab]);

export function RemoteSidebar({
  target,
  picker,
  onManage,
  onOpen,
  workspaceGroups,
  localGroup,
  localWorkspaces,
}: {
  target: RemoteLocation;
  picker: ReactNode;
  onManage: () => void;
  workspaceGroups?: ReactNode;
  localGroup?: ComponentProps<typeof HerdrSidebarLists>["localGroup"];
  localWorkspaces?: ComponentProps<typeof HerdrSidebarLists>["workspaces"];
  onOpen: (space: string, tab?: string, pane?: string) => void;
}) {
  const { t } = useTranslation();
  const scope = remoteScope(target);
  const { value, error } = useRemoteState(scope);
  const id = useId();
  const [view, setView] = useState<HerdrSidebarView>("workspaces");
  const [grouped, setGrouped] = useState(true);
  const spaces = value?.spaces ?? [];
  const selectedSpace = target.space ?? spaces[0]?.id;
  const selected = spaces.find((space) => space.id === selectedSpace);
  const selectedTab =
    selected?.tabs.find((tab) => tab.id === target.tab) ?? selected?.tabs[0];
  const selectedPane =
    selectedTab?.panes.find((pane) => pane.address === target.pane) ??
    selectedTab?.panes[0];
  const labels = {
    standalone: t("herdr.remote.standalone"),
    unnamed: t("herdr.remote.unnamedSpace"),
  };
  const workspaces = spaces.map((space) =>
    remoteWorkspaceRow(space, workspaceKey(space.id), labels),
  );
  const tabs: HerdrSnapshot["tabs"] = spaces.flatMap((space) =>
    space.tabs.map((tab) => ({
      tab_id: tabKey(space.id, tab.id),
      workspace_id: workspaceKey(space.id),
      label: remoteTabTitle(tab) || "",
    })),
  );
  const agents: HerdrPane[] = spaces.flatMap((space) =>
    space.tabs.flatMap((tab) =>
      tab.panes
        .filter((pane) => pane.app)
        .map((pane) => ({
          pane_id: pane.address,
          workspace_id: workspaceKey(space.id),
          tab_id: tabKey(space.id, tab.id),
          terminal_id: pane.identity,
          cwd: pane.cwd || null,
          focused: pane === selectedPane,
          revision: 0,
          agent_status:
            pane.status === "error" ? "blocked" : pane.status || "unknown",
          attention_kind:
            pane.status === "error" ? "error" : pane.attention_kind,
          agent: remoteAgentKind(pane.app) ?? null,
          name: pane.name,
          title: pane.title,
          pane_title: pane.name,
          agent_session: null,
          pinned: pane.pinned,
        })),
    ),
  );
  return (
    <>
      <HerdrSidebarHeader
        picker={picker}
        viewTabs={{
          id,
          value: view,
          pendingCount: agents.filter(agentNeedsAttention).length,
          onChange: setView,
        }}
        onRefresh={() => requestRemoteWorkspaceAction(scope, "refresh")}
      >
        <CardActionMenu
          label={t("herdr.remote.manage")}
          triggerClassName="h-6 w-6"
          actions={[
            {
              key: "manage",
              label: t("herdr.remote.manage"),
              icon: <Settings size={14} />,
              onSelect: onManage,
            },
          ]}
        />
      </HerdrSidebarHeader>
      {error && (
        <p role="status" className="shrink-0 px-3 py-2 text-xs text-warning">
          {t("herdr.remote.offlineLayout")}
        </p>
      )}
      {!value && !error && (
        <p role="status" className="shrink-0 p-3 text-xs text-muted">
          {t("common.loading")}
        </p>
      )}
      <HerdrSidebarLists
        id={id}
        view={view}
        compact
        ready={!!value || !!localWorkspaces}
        onCreate={() => requestRemoteWorkspaceAction(scope, "newSpace")}
        disableCreate={!value || !!error}
        workspaceGroups={workspaceGroups}
        localGroup={localGroup}
        workspaces={
          localWorkspaces ?? {
            spaces: workspaces,
            selected: selectedSpace ? workspaceKey(selectedSpace) : undefined,
            disabled: false,
            onOpen: (key) => onOpen(rawWorkspace(key)),
          }
        }
        agents={{
          agents,
          workspaces,
          tabs,
          selectedAgent: agents.find((pane) => pane.focused),
          grouped,
          busy: false,
          onToggleGrouping: () => setGrouped((value) => !value),
          setPinned: !error
            ? async (pane, pinned) => {
                try {
                  await pinRemote(
                    target.session,
                    target.machine,
                    { address: pane.pane_id, identity: pane.terminal_id },
                    pinned,
                  );
                } finally {
                  requestRemoteWorkspaceAction(scope, "refresh");
                }
              }
            : undefined,
          open: (agent) => {
            const space = spaces.find(
              (item) => workspaceKey(item.id) === agent.workspace_id,
            );
            const tab = space?.tabs.find(
              (item) => tabKey(space.id, item.id) === agent.tab_id,
            );
            if (space && tab) onOpen(space.id, tab.id, agent.pane_id);
          },
        }}
      />
    </>
  );
}
