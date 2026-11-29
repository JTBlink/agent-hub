import { Filter, ListFilter, Plus, TerminalSquare } from "lucide-react";
import type { TFunction } from "i18next";
import type { CardMenuAction } from "../../../components/CardActionMenu";
import type { HerdrWorkspace } from "../api";

export type HerdrSidebarControls = {
  filterId: string;
  setFilter: (id: string) => void;
  pendingOnly: boolean;
  togglePending: () => void;
  newAgent?: () => void;
};

export function herdrWorkspaceActions({
  t,
  workspaceRows,
  filterId,
  setFilter,
  pendingOnly,
  togglePending,
  standaloneCount,
  showStandalone,
  toggleStandalone,
  newAgent,
}: HerdrSidebarControls & {
  t: TFunction;
  workspaceRows: HerdrWorkspace[];
  standaloneCount: number;
  showStandalone: boolean;
  toggleStandalone: () => void;
}): CardMenuAction[] {
  const actions: CardMenuAction[] = [
    {
      key: "agent",
      label: t("herdr.newAgent"),
      icon: <Plus size={14} />,
      disabled: !newAgent,
      onSelect: () => newAgent?.(),
    },
    {
      key: "filter",
      label: t("herdr.filterWorkspace"),
      icon: <ListFilter size={14} />,
      submenu: [
        {
          key: "all",
          label: t("herdr.allWorkspaces"),
          checked: !filterId,
          onSelect: () => setFilter(""),
        },
        ...workspaceRows.map((row) => ({
          key: row.workspace_id,
          label: row.label,
          checked: row.workspace_id === filterId,
          onSelect: () => setFilter(row.workspace_id),
        })),
      ],
    },
    {
      key: "pending",
      label: t("herdr.showPendingOnly"),
      icon: <Filter size={14} />,
      checked: pendingOnly,
      onSelect: togglePending,
    },
  ];
  if (standaloneCount)
    actions.push({
      key: "standalone",
      label: t("herdr.showStandaloneCoreWorkspaces"),
      icon: <TerminalSquare size={14} />,
      checked: showStandalone,
      onSelect: toggleStandalone,
    });
  return actions;
}
