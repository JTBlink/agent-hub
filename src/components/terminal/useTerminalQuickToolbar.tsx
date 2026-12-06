import { type ReactNode } from "react";
import { Rows2, SlidersHorizontal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { herdrEnabled } from "@app/herdr";
import { queuePreviewWeb } from "../../features/preview/shared/openRequests";
import { selectedLaunchScheme } from "../../lib/agentLaunchConfig";
import { herdrAgents, type HerdrAgent } from "../../lib/terminalAgents";
import type { ToolbarEntry } from "../../lib/terminalToolbar";
import type { TerminalAction } from "./TerminalActionBar";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";
import { useTerminalToolbarEditor } from "./useTerminalToolbarEditor";

export type PinnedTerminalActions = {
  actions: readonly TerminalAction[];
  busy: boolean;
  run: (action: TerminalAction) => void;
  sidebarOpen?: boolean;
};

export function useTerminalQuickToolbar({
  tools,
  canAdd,
  onNew,
}: {
  tools: readonly { key: string; installed: boolean }[];
  canAdd: boolean;
  onNew: (
    agent: HerdrAgent,
    schemeId?: string,
    schemeName?: string,
    requireCore?: boolean,
  ) => void;
}) {
  const { t } = useTranslation();
  const { editor, open, label, launch, agents, preferences, snapshot, error } =
    useTerminalToolbarEditor(tools);
  const scheme = (entry: ToolbarEntry) => {
    const agent = herdrAgents.find(({ id }) => id === entry.agent);
    return agent && launch.snapshot
      ? selectedLaunchScheme(launch.snapshot, agent.toolKey, entry.scheme_id)
      : undefined;
  };
  const unavailable = (
    entry: ToolbarEntry,
    paneActions?: PinnedTerminalActions,
  ) => {
    if (entry.action === "agent") {
      if (!agents.some(({ id }) => id === entry.agent))
        return t("terminalToolbar.missingAgent");
      if (entry.target === "herdr" && !herdrEnabled)
        return t("terminalToolbar.noHerdr");
      if (launch.error) return launch.error;
      if (!launch.snapshot) return t("common.loading");
      if (!scheme(entry))
        return t("terminalToolbar.missingScheme", { id: entry.scheme_id });
      return canAdd ? "" : t("terminalToolbar.unavailable");
    }
    if (entry.action === "browser") return "";
    return paneActions &&
      !paneActions.busy &&
      paneActions.actions.some((action) => action === entry.action)
      ? ""
      : t("terminalToolbar.unavailable");
  };
  const run = (entry: ToolbarEntry, paneActions?: PinnedTerminalActions) => {
    if (unavailable(entry, paneActions)) return;
    if (entry.action === "browser") {
      queuePreviewWeb("about:blank");
      return;
    }
    const action = paneActions?.actions.find((item) => item === entry.action);
    if (action) {
      paneActions?.run(action);
      return;
    }
    const agent = agents.find(({ id }) => id === entry.agent);
    if (!agent) return;
    const schemeName = entry.scheme_id ? scheme(entry)?.name : undefined;
    onNew(agent.id, entry.scheme_id, schemeName, entry.target === "herdr");
  };
  const render = (
    paneActions?: PinnedTerminalActions & { controls: ReactNode },
  ) => {
    const splitDown = paneActions?.actions.includes("split_down");
    const entries = preferences.entries.filter(
      ({ visible, action }) =>
        visible &&
        (action !== "sidebar" ||
          snapshot?.document ||
          paneActions?.actions.includes("sidebar")),
    );
    const splitRightIndex = entries.findIndex(
      ({ action }) => action === "split_right",
    );
    if (splitDown && !entries.some(({ action }) => action === "split_down"))
      entries.splice(splitRightIndex + 1, 0, {
        id: "pane-split-down",
        action: "split_down",
        label: t("terminal.splitVertical"),
        icon: "",
        visible: true,
      });
    return (
      <nav
        aria-label={t("terminalToolbar.title")}
        className="flex min-h-0 w-9 shrink-0 flex-col items-stretch bg-bg-secondary p-1"
      >
        <div className="scrollbar-hide flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
          {[true, false].map((agentGroup) => {
            const groupEntries = entries.filter(
              ({ action }) => (action === "agent") === agentGroup,
            );
            if (!groupEntries.length) return null;
            const group = t(
              agentGroup
                ? "terminalToolbar.agents"
                : "terminalToolbar.operations",
            );
            return (
              <div
                key={String(agentGroup)}
                role="group"
                aria-label={group}
                className="flex shrink-0 flex-col gap-0.5"
              >
                {groupEntries.map((entry) => {
                  const reason = unavailable(entry, paneActions);
                  const schemeName = entry.scheme_id
                    ? scheme(entry)?.name
                    : undefined;
                  const name = [label(entry), schemeName]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <button
                      key={
                        entry.action === "split_down"
                          ? "pane:split_down"
                          : entry.id
                      }
                      type="button"
                      className="app-button-ghost flex h-7 items-center justify-center p-0 aria-disabled:opacity-50"
                      aria-label={name}
                      title={reason ? `${name} · ${reason}` : name}
                      aria-disabled={!!reason}
                      aria-pressed={
                        entry.action === "sidebar"
                          ? paneActions?.sidebarOpen
                          : undefined
                      }
                      onClick={() => run(entry, paneActions)}
                    >
                      {entry.action === "split_down" ? (
                        <Rows2
                          size={15}
                          aria-hidden="true"
                          className="shrink-0"
                        />
                      ) : (
                        <TerminalShortcutIcon entry={entry} />
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {paneActions?.controls}
        </div>
        {error && (
          <span
            className="max-w-36 truncate text-xs text-danger"
            role="alert"
            title={error}
          >
            {error}
          </span>
        )}
        <button
          type="button"
          className="app-button-ghost mt-1 flex h-7 shrink-0 items-center justify-center p-0"
          title={t("terminalToolbar.customize")}
          aria-label={t("terminalToolbar.customize")}
          onClick={open}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
        </button>
      </nav>
    );
  };
  return { render, editor };
}
