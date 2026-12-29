import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, Monitor, Plus, Server } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";

export function HerdrMachineGroupHeading({
  name,
  copyName,
  listId,
  folded,
  local = false,
  connected,
  status,
  onFold,
  onCreate,
  createDisabled,
}: {
  name: string;
  copyName?: string;
  listId: string;
  folded: boolean;
  local?: boolean;
  connected: boolean;
  status: string;
  onFold: () => void;
  onCreate?: () => void;
  createDisabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="relative flex h-8 items-center rounded text-xs text-muted">
      <button
        type="button"
        className="app-button-ghost flex h-full w-full min-w-0 items-center gap-2 px-2 text-left"
        title={`${name} · ${status}`}
        aria-expanded={!folded}
        aria-controls={listId}
        onClick={onFold}
        onContextMenu={(event) => {
          const value = local ? copyName : name;
          if (!value) return;
          event.preventDefault();
          event.stopPropagation();
          void writeText(value).then(
            () => toast.success(t("herdr.copied")),
            () => toast.error(t("terminal.clipboardFailed")),
          );
        }}
      >
        {local ? (
          <Monitor size={14} className="shrink-0" />
        ) : (
          <Server size={14} className="shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {onCreate && <span className="w-5 shrink-0" />}
        <span
          role="img"
          aria-label={status}
          className={cn(
            "size-1.5 shrink-0 rounded-full",
            connected ? "bg-success" : "bg-muted",
          )}
        />
        {folded ? (
          <ChevronRight size={13} className="shrink-0" />
        ) : (
          <ChevronDown size={13} className="shrink-0" />
        )}
      </button>
      {onCreate && (
        <button
          type="button"
          className="app-button-ghost absolute right-10 top-1/2 -translate-y-1/2 p-1"
          title={t("herdr.remote.newSpaceOn", { name })}
          aria-label={t("herdr.remote.newSpaceOn", { name })}
          disabled={createDisabled}
          onClick={onCreate}
        >
          <Plus size={13} />
        </button>
      )}
    </div>
  );
}
