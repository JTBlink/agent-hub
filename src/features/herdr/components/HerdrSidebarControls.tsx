import { Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../../components/ThemedSelect";
import { cn } from "../../../utils";
import type { HerdrPane, HerdrWorkspace } from "../api";
import type { HerdrSidebarControls } from "./herdrWorkspaceActions";

export function HerdrLegacySidebarControls({
  rows,
  filterId,
  setFilter,
  pendingOnly,
  togglePending,
  agents,
  newAgent,
}: HerdrSidebarControls & { rows: HerdrWorkspace[]; agents: HerdrPane[] }) {
  const { t } = useTranslation();
  return (
    <>
      <div className="shrink-0 px-3 pb-2">
        <ThemedSelect
          className="w-full text-xs"
          value={filterId}
          onChange={(event) => setFilter(event.target.value)}
          aria-label={t("herdr.filterWorkspace")}
        >
          <option value="">{t("herdr.allWorkspaces")}</option>
          {rows.map((row) => (
            <option key={row.workspace_id} value={row.workspace_id}>
              {row.label}
              {row.branch ? ` · ${row.branch}` : ""}
            </option>
          ))}
        </ThemedSelect>
      </div>
      <div className="flex shrink-0 gap-1 px-3 pb-2">
        <button
          className="app-button-secondary flex min-w-0 flex-1 items-center justify-center gap-1 px-2 py-1 text-xs"
          disabled={!newAgent}
          onClick={newAgent}
        >
          <Plus size={13} />
          {t("herdr.newAgent")}
        </button>
        <button
          className={cn(
            "app-button-secondary px-2 py-1 text-xs",
            pendingOnly && "text-accent-light",
          )}
          aria-pressed={pendingOnly}
          onClick={togglePending}
        >
          {t("herdr.pending")}{" "}
          {agents.filter((agent) => agent.agent_status === "blocked").length}
        </button>
      </div>
    </>
  );
}
