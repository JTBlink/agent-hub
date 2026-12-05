import type { ReactNode } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  FolderPlus,
  RefreshCw,
  Server,
  TerminalSquare,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../../../components/CardActionMenu";
import { ThemedSelect } from "../../../components/ThemedSelect";
import { TerminalNewMenuButton } from "../../../components/terminal/TerminalNewMenu";
import { TerminalTabs } from "../../../components/terminal/TerminalTabs";
import { TerminalToolbar } from "../../../components/terminal/TerminalToolbar";
import type { TerminalTab } from "../../../lib/terminalLayout";
import type { RemoteSpace, RemoteTab } from "./api";
import {
  remoteAgentKind,
  remoteSpacePresentation,
  remoteTabTitle,
} from "./workspacePresentation";
import { standaloneSpace } from "./navigation";

export function RemoteWorkspaceToolbar({
  machineName,
  spaces,
  space,
  tab,
  activePane,
  canEdit,
  canLaunch,
  onOpen,
  onNew,
  onNewSpace,
  onAgent,
  onMove,
  onClose,
  onRefresh,
  resourceActions,
}: {
  machineName: string;
  spaces: RemoteSpace[];
  space?: RemoteSpace;
  tab?: RemoteTab;
  activePane?: string;
  canEdit: boolean;
  canLaunch: boolean;
  onOpen: (space: string, tab?: string) => void;
  onNew: (after?: string) => void;
  onNewSpace: () => void;
  onAgent: () => void;
  onMove: (anchor: string, before: boolean) => void;
  onClose: (tab: RemoteTab) => void;
  onRefresh: () => void;
  resourceActions?: ReactNode;
}) {
  const { t } = useTranslation();
  const labels = {
    standalone: t("herdr.remote.standalone"),
    unnamed: t("herdr.remote.unnamedSpace"),
  };
  const remoteTabs = space?.tabs ?? [];
  const shared = !!space && space.id !== standaloneSpace;
  const selectedSpace = space && remoteSpacePresentation(space, labels);
  const selectedIndex = tab ? remoteTabs.indexOf(tab) : -1;
  const close = (item: TerminalTab) => {
    const remote = remoteTabs.find((candidate) => candidate.id === item.id);
    if (remote) onClose(remote);
  };
  const tabs = remoteTabs.map((item): TerminalTab => ({
    id: item.id,
    projectId: "",
    title: remoteTabTitle(item),
    activePane:
      (item.id === tab?.id && activePane) || item.panes[0]?.address || "",
    panes: item.panes.map((pane) => pane.address),
    direction: "horizontal",
    corePaneAppearance: Object.fromEntries(
      item.panes.map((pane) => [
        pane.address,
        {
          agent: remoteAgentKind(pane.app),
          program: pane.name,
          status: pane.status ?? undefined,
        },
      ]),
    ),
  }));
  return (
    <TerminalToolbar>
      <TerminalTabs
        tabs={tabs}
        projects={[]}
        scoped
        activeId={tab?.id ?? ""}
        onSelect={(item) => {
          if (space) onOpen(space.id, item.id);
        }}
        onNew={shared && canLaunch ? (item) => onNew(item.id) : undefined}
        onClose={canEdit ? close : undefined}
        canClose={(item) => item.panes.length === 1}
      >
        <TerminalNewMenuButton
          actions={[
            ...(shared
              ? [
                  {
                    key: "terminal",
                    label: t("terminal.new"),
                    icon: <TerminalSquare size={16} />,
                    disabled: !canLaunch,
                    onSelect: () => onNew(tab?.id),
                  },
                  {
                    key: "agent",
                    label: t("herdr.remote.startAgent"),
                    icon: <Bot size={16} />,
                    disabled: !canLaunch,
                    onSelect: onAgent,
                  },
                ]
              : []),
            {
              key: "space",
              label: t("herdr.newSpace"),
              icon: <FolderPlus size={16} />,
              disabled: !canLaunch,
              onSelect: onNewSpace,
            },
          ]}
        />
      </TerminalTabs>
      <div className="flex min-w-0 shrink-0 items-center gap-1">
        {space && (
          <span
            className="hidden max-w-32 truncate px-1 text-xs text-muted xl:block"
            title={machineName}
          >
            {machineName}
          </span>
        )}
        {space && selectedSpace ? (
          <ThemedSelect
            className="h-7 max-w-40 gap-2 rounded-md border-transparent bg-transparent px-2 py-0 text-xs"
            aria-label={t("herdr.workspaces")}
            title={[machineName, selectedSpace.label, selectedSpace.directory]
              .filter(Boolean)
              .join(" · ")}
            leadingIcon={<Server size={14} className="shrink-0" />}
            value={space.id}
            onChange={(event) => onOpen(event.target.value)}
          >
            {spaces.map((item) => {
              const { label, directory } =
                item === space
                  ? selectedSpace
                  : remoteSpacePresentation(item, labels);
              return (
                <option key={item.id} value={item.id} title={directory}>
                  {label}
                </option>
              );
            })}
          </ThemedSelect>
        ) : (
          <span
            title={machineName}
            className="flex max-w-40 items-center gap-2 px-2 text-xs text-muted"
          >
            <Server size={14} className="shrink-0" />
            <span className="truncate">{machineName}</span>
          </span>
        )}
        {shared && remoteTabs.length > 1 && (
          <CardActionMenu
            label={t("terminal.tabActions")}
            disabled={!canEdit || selectedIndex < 0}
            actions={[
              {
                key: "left",
                label: t("herdr.remote.moveLeft"),
                icon: <ArrowLeft size={14} />,
                disabled: selectedIndex === 0,
                onSelect: () => {
                  const anchor = remoteTabs[selectedIndex - 1];
                  if (anchor) onMove(anchor.id, true);
                },
              },
              {
                key: "right",
                label: t("herdr.remote.moveRight"),
                icon: <ArrowRight size={14} />,
                disabled: selectedIndex === remoteTabs.length - 1,
                onSelect: () => {
                  const anchor = remoteTabs[selectedIndex + 1];
                  if (anchor) onMove(anchor.id, false);
                },
              },
            ]}
          />
        )}
        {resourceActions}
        <button
          type="button"
          className="app-button-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded"
          aria-label={t("herdr.refreshWorkspaces")}
          title={t("herdr.refreshWorkspaces")}
          onClick={onRefresh}
        >
          <RefreshCw size={14} />
        </button>
      </div>
    </TerminalToolbar>
  );
}
