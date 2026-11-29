import { useEffect, useRef, useState, useId } from "react";
import { Check, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentIcon } from "../AgentIcon";
import type {
  HerdrAgent,
  installedTerminalAgents,
} from "../../lib/terminalAgents";
import type { AgentLaunchSchemes } from "../../lib/agentLaunchConfig";
import { TerminalLaunchSchemeMenu } from "./TerminalLaunchSchemeMenu";

export type AgentLaunchRow = ReturnType<
  typeof installedTerminalAgents
>[number] & { schemes: AgentLaunchSchemes };
export function TerminalAgentLaunchRows({
  rows,
  defaultAgent,
  disabled,
  onNew,
  close,
}: {
  rows: AgentLaunchRow[];
  defaultAgent?: HerdrAgent;
  disabled: boolean;
  onNew: (agent?: HerdrAgent, schemeId?: string, schemeName?: string) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const submenuId = useId();
  const [panel, setPanel] = useState<{
    id: HerdrAgent;
    anchor: HTMLElement;
    focus: boolean;
  } | null>(null);
  const leave = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLeave = () => {
    if (leave.current) clearTimeout(leave.current);
  };
  useEffect(
    () => () => {
      if (leave.current) clearTimeout(leave.current);
    },
    [],
  );
  const launch = (row: AgentLaunchRow, id: string) => {
    if (disabled) return;
    close();
    const name =
      row.schemes.items.length > 1
        ? row.schemes.items.find((item) => item.id === id)?.name
        : undefined;
    onNew(row.id, id, ...(name ? [name] : []));
  };
  const open = (
    row: AgentLaunchRow,
    target: HTMLElement,
    focus: boolean,
    executeSingle: boolean,
  ) => {
    cancelLeave();
    if (disabled) return;
    if (row.schemes.items.length > 1)
      setPanel({ id: row.id, anchor: target, focus });
    else {
      setPanel(null);
      if (executeSingle) launch(row, row.schemes.items[0].id);
    }
  };
  const selected = rows.find((row) => row.id === panel?.id);
  if (!rows.length) return null;
  return (
    <div
      onMouseEnter={cancelLeave}
      onMouseLeave={() => {
        cancelLeave();
        leave.current = setTimeout(() => setPanel(null), 180);
      }}
      onKeyDownCapture={(event) => {
        if (panel && (event.key === "Escape" || event.key === "ArrowLeft")) {
          event.preventDefault();
          event.stopPropagation();
          setPanel(null);
          panel.anchor.focus();
        }
      }}
    >
      <div role="separator" className="my-1 border-t border-border-subtle" />
      {rows.map((row) => {
        const multiple = row.schemes.items.length > 1;
        return (
          <div key={row.id} className="relative flex items-center rounded-md">
            <button
              type="button"
              role="menuitem"
              aria-label={`${t("terminal.new")} ${row.label}`}
              aria-haspopup={multiple ? "menu" : undefined}
              aria-controls={
                multiple && panel?.id === row.id ? submenuId : undefined
              }
              aria-expanded={multiple ? panel?.id === row.id : undefined}
              disabled={disabled}
              className={`flex min-h-8 min-w-0 flex-1 items-center gap-2 rounded-md py-1.5 pl-2 text-left text-sm text-secondary outline-none hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${panel?.id === row.id ? "bg-surface-active" : ""} ${multiple ? "pr-7" : "pr-2"}`}
              onMouseEnter={(event) =>
                open(row, event.currentTarget, false, false)
              }
              onClick={(event) => open(row, event.currentTarget, true, true)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" && multiple) {
                  event.preventDefault();
                  open(row, event.currentTarget, true, false);
                }
              }}
            >
              <AgentIcon agentKey={row.toolKey} className="h-5 w-5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{row.label}</span>
              {defaultAgent === row.id && (
                <Check size={14} className="shrink-0 text-accent" />
              )}
              {multiple && (
                <>
                  <span className="shrink-0 text-xs text-muted">
                    {t("terminal.schemeCount", {
                      count: row.schemes.items.length,
                    })}
                  </span>
                  <ChevronRight
                    size={14}
                    className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-muted"
                  />
                </>
              )}
            </button>
          </div>
        );
      })}
      {panel && selected && (
        <TerminalLaunchSchemeMenu
          key={panel.id}
          id={submenuId}
          anchor={panel.anchor}
          disabled={disabled}
          label={selected.label}
          config={selected.schemes}
          focusFirst={panel.focus}
          onBack={() => {
            setPanel(null);
            panel.anchor.focus();
          }}
          onSelect={(id) => launch(selected, id)}
        />
      )}
    </div>
  );
}
