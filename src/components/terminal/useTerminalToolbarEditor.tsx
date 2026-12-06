import { useState } from "react";
import { useTranslation } from "react-i18next";
import { herdrEnabled } from "@app/herdr";
import { useAgentLaunchSettings } from "../../hooks/useAgentLaunchSettings";
import { useTerminalToolbarSettings } from "../../hooks/useTerminalToolbarSettings";
import { herdrAgents, installedTerminalAgents } from "../../lib/terminalAgents";
import {
  defaultTerminalToolbar,
  toolbarActions,
  type ToolbarEntry,
} from "../../lib/terminalToolbar";
import { TerminalToolbarEditor } from "./TerminalToolbarEditor";

export function useTerminalToolbarEditor(
  tools: readonly { key: string; installed: boolean }[],
) {
  const { t } = useTranslation();
  const launch = useAgentLaunchSettings();
  const settings = useTerminalToolbarSettings();
  const [editing, setEditing] = useState<string>();
  const agents = installedTerminalAgents(tools);
  const defaults = defaultTerminalToolbar(agents, herdrEnabled);
  const preferences = settings.snapshot?.document ?? defaults;
  const choices: ToolbarEntry[] = [
    ...agents.map(({ id }): ToolbarEntry => ({
      id,
      agent: id,
      action: "agent",
      label: "",
      target: "embedded",
      icon: "agent",
      visible: true,
    })),
    ...toolbarActions
      .filter(({ action }) => action !== "sidebar" || herdrEnabled)
      .map(({ action, icon }) => ({
        id: action,
        action,
        icon,
        label: "",
        visible: true,
      })),
  ];

  const label = (entry: ToolbarEntry) => {
    if (entry.label) return entry.label;
    if (entry.agent)
      return (
        herdrAgents.find(({ id }) => id === entry.agent)?.label ?? entry.agent
      );
    const item = toolbarActions.find(({ action }) => action === entry.action);
    return item ? t(item.key) : entry.action;
  };

  const open = () => {
    if (settings.snapshot) setEditing(settings.snapshot.revision);
    else void settings.reload();
  };
  const editor = editing && (
    <TerminalToolbarEditor
      preferences={preferences}
      defaults={defaults}
      choices={choices}
      revision={editing}
      savedRevision={settings.snapshot?.revision}
      launch={launch}
      label={label}
      onSave={async (draft, revision) => {
        await settings.save(draft, revision);
        setEditing(undefined);
      }}
      onSynced={settings.reload}
      onClose={() => setEditing(undefined)}
    />
  );
  return {
    editor,
    open,
    label,
    launch,
    agents,
    preferences,
    snapshot: settings.snapshot,
    error: settings.error,
  };
}
