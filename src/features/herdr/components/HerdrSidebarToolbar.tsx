import { FolderPlus, RefreshCw, TerminalSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import { DEFAULT_HERDR_SESSION } from "../lib/herdrControlApi";
import { cn } from "../../../utils";
import { HerdrMaintenance } from "./HerdrMaintenance";
import { HerdrSessionPicker } from "./HerdrSessionPicker";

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
}) {
  const { t } = useTranslation();
  const { session, inventory, loading, setSession, refresh } = source;
  const canOpenSession =
    session === DEFAULT_HERDR_SESSION ||
    inventory?.sessions.some((item) => item.name === session && item.running);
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
        disabled={busy || !canOpen || !canOpenSession || !inventory?.installed}
        onClick={onOpen}
      >
        <TerminalSquare size={15} />
      </button>
      {inventory?.core && inventory.installed && (
        <button
          type="button"
          className={button}
          aria-label={t("herdr.newSpace")}
          title={t("herdr.newSpace")}
          disabled={busy || !canOpen}
          onClick={onCreate}
        >
          <FolderPlus size={15} />
        </button>
      )}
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
        />
      )}
    </div>
  );
}
