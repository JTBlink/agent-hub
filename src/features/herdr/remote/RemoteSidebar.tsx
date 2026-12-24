import type { ComponentProps, ReactNode } from "react";
import { Settings } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../../../components/CardActionMenu";
import { HerdrSidebarHeader } from "../components/HerdrSidebarHeader";
import { HerdrSidebarLists } from "../components/HerdrSidebarLists";
import { standaloneTerminalsAction } from "../components/herdrWorkspaceActions";
import type { HerdrSidebarView } from "../components/HerdrSidebarViewTabs";
import {
  remoteScope,
  standaloneSpace,
  visibleRemoteSpaces,
  type RemoteLocation,
} from "./navigation";
import { requestRemoteWorkspaceAction, useRemoteState } from "./remoteState";
import { remoteWorkspaceRow } from "./workspacePresentation";

const workspaceKey = (space: string) =>
  space === standaloneSpace ? space : `hc:space/${space}`;
const rawWorkspace = (key: string) => key.replace(/^hc:space\//, "");

export function RemoteSidebar({
  target,
  picker,
  onManage,
  onOpen,
  workspaceGroups,
  localGroup,
  localWorkspaces,
  view,
  viewTabs,
  showStandalone,
  onToggleStandalone,
  agents,
}: {
  target: RemoteLocation;
  picker: ReactNode;
  onManage: () => void;
  workspaceGroups?: ReactNode;
  localGroup?: ComponentProps<typeof HerdrSidebarLists>["localGroup"];
  localWorkspaces?: ComponentProps<typeof HerdrSidebarLists>["workspaces"];
  view: HerdrSidebarView;
  viewTabs: ComponentProps<typeof HerdrSidebarHeader>["viewTabs"];
  showStandalone: boolean;
  onToggleStandalone?: () => void;
  agents: ComponentProps<typeof HerdrSidebarLists>["agents"];
  onOpen: (space: string) => void;
}) {
  const { t } = useTranslation();
  const scope = remoteScope(target);
  const { value, error } = useRemoteState(scope);
  const spaces = value?.spaces ?? [];
  const selectedSpace = target.space ?? spaces[0]?.id;
  const labels = {
    standalone: t("herdr.remote.standalone"),
    unnamed: t("herdr.remote.unnamedSpace"),
  };
  const workspaces = visibleRemoteSpaces(spaces, showStandalone).map((space) =>
    remoteWorkspaceRow(space, workspaceKey(space.id), labels),
  );
  return (
    <>
      <HerdrSidebarHeader
        picker={picker}
        viewTabs={viewTabs}
        onRefresh={() => requestRemoteWorkspaceAction(scope, "refresh")}
      >
        <CardActionMenu
          label={t("herdr.moreActions")}
          triggerClassName="h-6 w-6"
          actions={[
            ...(onToggleStandalone
              ? [
                  standaloneTerminalsAction(
                    t,
                    showStandalone,
                    onToggleStandalone,
                  ),
                ]
              : []),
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
        id={viewTabs.id}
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
        agents={agents}
      />
    </>
  );
}
