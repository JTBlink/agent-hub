import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";
import type { HerdrSnapshot } from "../lib/herdrControlApi";
import { liveHerdrTabs } from "../lib/herdrWorkspaceTabs";

export function HerdrSharedTabs({
  snapshot,
  workspaceId,
  selectedTabId,
  disabled,
  onOpen,
}: {
  snapshot: HerdrSnapshot;
  workspaceId?: string;
  selectedTabId?: string;
  disabled: boolean;
  onOpen: (workspaceId: string, paneId: string) => void;
}) {
  const { t } = useTranslation();
  const tabs = liveHerdrTabs(snapshot, workspaceId);
  if (tabs.length < 2) return null;
  return (
    <div className="px-3 py-2" role="group" aria-label={t("herdr.tabs")}>
      <h3 className="px-2 pb-1 text-xs text-muted">{t("herdr.tabs")}</h3>
      {tabs.map((tab) => {
        const label = tab.label;
        const selected = selectedTabId === tab.tab_id;
        return (
          <button
            key={tab.tab_id}
            type="button"
            data-herdr-item
            disabled={disabled}
            aria-pressed={selected}
            title={label}
            className={cn(
              "block w-full truncate rounded-md px-2 py-1 text-left text-xs hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
              selected && "bg-surface-active",
            )}
            onClick={() => onOpen(tab.workspace_id, tab.panes[0].pane_id)}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
