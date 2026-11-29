import { Plus, RefreshCw, TerminalSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { DEFAULT_HERDR_SESSION } from "../lib/herdrControlApi";
import { cn } from "../../../utils";
import { HerdrMaintenance } from "./HerdrMaintenance";
import { HerdrSessionPicker } from "./HerdrSessionPicker";
import type { CardMenuAction } from "../../../components/CardActionMenu";

const button =
  "app-button-ghost rounded p-1 focus-visible:ring-2 focus-visible:ring-accent";

export function HerdrSidebarToolbar({
  source,
  busy,
  canOpen,
  onOpen,
  onCreate,
  onRefresh,
  onSettings,
  onSyncLegacy,
  workspaceActions,
}: {
  source: Pick<
    ReturnType<typeof useHerdrSnapshot>,
    "session" | "inventory" | "loading" | "setSession" | "refresh"
  >;
  busy: boolean;
  canOpen: boolean;
  onOpen: () => void;
  onCreate: () => void;
  onRefresh: () => void;
  onSettings: () => void;
  onSyncLegacy?: () => void;
  workspaceActions?: CardMenuAction[];
}) {
  const { t } = useTranslation();
  const { session, inventory, loading, setSession, refresh } = source;
  const canOpenSession =
    session === DEFAULT_HERDR_SESSION ||
    inventory?.sessions.some((item) => item.name === session && item.running);
  const openDisabled =
    busy || !canOpen || !canOpenSession || !inventory?.installed;
  if (inventory?.core && inventory.installed)
    return (
      <div className="flex min-h-9 shrink-0 items-center gap-1 px-3">
        <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-muted">
          {t("herdr.workspaces")}
        </h2>
        <button
          type="button"
          className={button}
          aria-label={t("herdr.newSpace")}
          title={t("herdr.newSpace")}
          disabled={busy || !canOpen}
          onClick={onCreate}
        >
          <Plus size={15} />
        </button>
        <HerdrMaintenance
          session={session}
          core
          disabled={busy}
          onRefresh={refresh}
          onSettings={onSettings}
          onSyncLegacy={onSyncLegacy}
          workspaceActions={[
            {
              key: "open",
              label: t("herdr.openCurrent"),
              icon: <TerminalSquare size={14} />,
              disabled: openDisabled,
              onSelect: onOpen,
            },
            {
              key: "refresh",
              label: t("common.refresh"),
              icon: <RefreshCw size={14} />,
              disabled: loading,
              onSelect: onRefresh,
            },
            ...(workspaceActions ?? []),
          ]}
        />
      </div>
    );
  return (
    <div className="flex min-h-9 shrink-0 items-center gap-1 px-2 py-1">
      <HerdrSessionPicker
        session={session}
        inventory={inventory}
        disabled={busy}
        onChange={setSession}
        onRefresh={refresh}
      />
      <button
        type="button"
        className={cn(button, "ml-auto shrink-0")}
        aria-label={t("herdr.openCurrent")}
        title={t("herdr.openCurrent")}
        disabled={openDisabled}
        onClick={onOpen}
      >
        <TerminalSquare size={15} />
      </button>
      <button
        type="button"
        className={button}
        aria-label={t("common.refresh")}
        disabled={busy || loading}
        onClick={onRefresh}
      >
        <RefreshCw size={14} />
      </button>
      {inventory?.installed && (
        <HerdrMaintenance
          session={session}
          disabled={busy}
          core={inventory.core}
          onRefresh={refresh}
          onSettings={onSettings}
          onSyncLegacy={onSyncLegacy}
        />
      )}
    </div>
  );
}
