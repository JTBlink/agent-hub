import {
  ChevronRight,
  ChevronDown,
  FolderPlus,
  Layers,
  Plus,
  SquareTerminal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CardActionMenu,
  type CardAction,
} from "../../../components/CardActionMenu";

export interface GroupActions {
  create: () => void;
  hasGroups: boolean;
  organize?: () => void;
  disabled: boolean;
}

export function HerdrWorkspaceHeading({
  folded,
  toggle,
  count,
  onCreate,
  disableCreate,
  groups,
}: {
  folded: boolean;
  toggle: () => void;
  count?: number;
  onCreate?: () => void;
  disableCreate: boolean;
  groups?: GroupActions;
}) {
  const { t } = useTranslation();
  const actions: CardAction[] = [];
  if (onCreate)
    actions.push({
      key: "space",
      label: t("herdr.newSpace"),
      icon: <SquareTerminal size={15} />,
      onSelect: onCreate,
      disabled: disableCreate,
    });
  if (groups) {
    actions.push({
      key: "group",
      label: t("herdr.groups.create"),
      icon: <FolderPlus size={15} />,
      onSelect: groups.create,
      disabled: groups.disabled,
    });
    if (groups.organize)
      actions.push({
        key: "organize",
        label: t("herdr.groups.organize"),
        icon: <Layers size={15} />,
        onSelect: groups.organize,
        disabled: groups.disabled,
        separatorBefore: true,
      });
  }
  return (
    <div className="flex h-8 shrink-0 items-center gap-0.5 px-3 text-xs">
      <button
        type="button"
        aria-expanded={!folded}
        onClick={toggle}
        className="flex grow items-center gap-1.5 rounded px-1.5 py-1 font-medium hover:bg-surface-hover focus-visible:ring-1 focus-visible:ring-accent"
      >
        {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
        {t("herdr.workspaces")}
      </button>
      {count !== undefined && (
        <span className="px-1 tabular-nums text-muted">{count}</span>
      )}
      {actions.length > 1 ? (
        <CardActionMenu
          label={t("herdr.groups.menu")}
          triggerClassName="h-6 w-6"
          triggerIcon={<Plus size={14} />}
          disabled={actions.every((item) => item.disabled)}
          actions={actions}
        />
      ) : (
        actions.length === 1 && (
          <button
            type="button"
            className="app-button-ghost flex size-6 shrink-0 items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={actions[0].label}
            title={actions[0].label}
            disabled={actions[0].disabled}
            onClick={actions[0].onSelect}
          >
            <Plus size={14} />
          </button>
        )
      )}
    </div>
  );
}
