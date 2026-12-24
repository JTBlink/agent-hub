import { Filter, ListFilter, TerminalSquare } from "lucide-react";
import type { TFunction } from "i18next";
import type { CardMenuAction } from "../../../components/CardActionMenu";
import type { HerdrWorkspace } from "../api";

type HerdrSidebarControls = {
  filterId: string;
  setFilter: (id: string) => void;
  pendingOnly: boolean;
  togglePending: () => void;
};

export function standaloneTerminalsAction(
  t: TFunction,
  checked: boolean,
  onSelect: () => void,
): CardMenuAction {
  return {
    key: "standalone",
    label: t("herdr.showStandaloneTerminals"),
    icon: <TerminalSquare size={14} />,
    checked,
    onSelect,
  };
}

export function herdrWorkspaceActions({
  t,
  workspaceRows,
  filterId,
  setFilter,
  pendingOnly,
  togglePending,
  hasStandalone,
  showStandalone,
  toggleStandalone,
}: HerdrSidebarControls & {
  t: TFunction;
  workspaceRows: HerdrWorkspace[];
  hasStandalone: boolean;
  showStandalone: boolean;
  toggleStandalone: () => void;
}): CardMenuAction[] {
  const actions: CardMenuAction[] = [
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
  if (hasStandalone)
    actions.push(
      standaloneTerminalsAction(t, showStandalone, toggleStandalone),
    );
  return actions;
}
