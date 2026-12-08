import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Plus,
  Search,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { productConfig } from "@app/product";
import { agentLaunchSchemes } from "../../lib/agentLaunchConfig";
import { getErrorMessage } from "../../lib/error";
import { herdrAgents } from "../../lib/terminalAgents";
import {
  toolbarEntryLimit,
  isToolbarLaunch,
  type ToolbarEntry,
  type ToolbarPreferences,
} from "../../lib/terminalToolbar";
import { AppDialog } from "../AppDialog";
import { ThemedSelect } from "../ThemedSelect";
import { ToggleSwitch } from "../ToggleSwitch";
import type { useAgentLaunchSettings } from "../../hooks/useAgentLaunchSettings";
import { AgentLaunchEditor } from "../settings/AgentLaunchEditor";
import { AgentLaunchBackup } from "../settings/AgentLaunchBackup";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";

import { TerminalShortcutFields } from "./TerminalShortcutFields";

const iconButton =
  "app-button-ghost flex size-7 shrink-0 items-center justify-center";

const entriesPerPage = 5;
const productFeatures: readonly string[] = productConfig.features;
const cloudSyncEnabled = productFeatures.includes("cloud-sync");

function groupEntries(preferences: ToolbarPreferences): ToolbarPreferences {
  return {
    ...preferences,
    entries: [
      ...preferences.entries.filter(isToolbarLaunch),
      ...preferences.entries.filter((entry) => !isToolbarLaunch(entry)),
    ],
  };
}

function sameGroup(left: ToolbarEntry, right?: ToolbarEntry) {
  return !!right && isToolbarLaunch(left) === isToolbarLaunch(right);
}

export function TerminalToolbarEditor({
  preferences,
  defaults,
  choices,
  presets,
  projects,
  projectId,
  revision,
  savedRevision,
  launch,
  label,
  onClose,
  onSave,
  onSynced,
}: {
  preferences: ToolbarPreferences;
  defaults: ToolbarPreferences;
  choices: ToolbarEntry[];
  presets: ToolbarEntry[];
  projects: readonly { id: string; name: string }[];
  projectId?: string;
  revision: string;
  savedRevision?: string;
  launch: ReturnType<typeof useAgentLaunchSettings>;
  label: (entry: ToolbarEntry) => string;
  onClose: () => void;
  onSave: (draft: ToolbarPreferences, revision: string) => Promise<void>;
  onSynced: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(() => groupEntries(preferences));
  const [selected, setSelected] = useState(preferences.entries[0]?.id);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState("");
  const [dragging, setDragging] = useState<string>();
  const [manageAgent, setManageAgent] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const lastPage = Math.max(
    0,
    Math.ceil(draft.entries.length / entriesPerPage) - 1,
  );
  const currentPage = Math.min(page, lastPage);
  const start = currentPage * entriesPerPage;
  const operationStart = draft.entries.findIndex(
    (entry) => !isToolbarLaunch(entry),
  );
  const active = draft.entries.find((entry) => entry.id === selected);
  const agent = herdrAgents.find(({ id }) => id === active?.agent);
  const schemes =
    agent && launch.snapshot
      ? agentLaunchSchemes(
          launch.snapshot,
          agent.toolKey,
          t("agentLaunch.schemes.automatic"),
        )
      : undefined;
  const candidates = choices.filter(
    (entry) =>
      (entry.agent ||
        !draft.entries.some(({ action }) => action === entry.action)) &&
      label(entry)
        .toLocaleLowerCase()
        .includes(query.trim().toLocaleLowerCase()),
  );
  const agentChoices = candidates.filter((entry) => entry.agent);
  const actionChoices = candidates.filter((entry) => !entry.agent);
  const full = draft.entries.length >= toolbarEntryLimit;
  const update = (id: string, changes: Partial<ToolbarEntry>) =>
    setDraft((previous) => ({
      ...previous,
      entries: previous.entries.map((entry) =>
        entry.id === id ? { ...entry, ...changes } : entry,
      ),
    }));
  const move = (id: string, to: number) => {
    const from = draft.entries.findIndex((entry) => entry.id === id);
    if (
      from < 0 ||
      from === to ||
      !sameGroup(draft.entries[from], draft.entries[to])
    )
      return;
    const entries = [...draft.entries];
    const [entry] = entries.splice(from, 1);
    entries.splice(to, 0, entry);
    setDraft({ ...draft, entries });
    setPage(Math.floor(to / entriesPerPage));
  };
  const add = (source: ToolbarEntry, copy = false) => {
    if (full) return;
    const id = crypto.randomUUID();
    const entry = { ...source, id };
    if (copy)
      entry.label = t("terminalToolbar.copyName", {
        name: label(source),
      }).slice(0, 80);
    const next = groupEntries({ ...draft, entries: [...draft.entries, entry] });
    setDraft(next);
    setPage(
      Math.floor(
        next.entries.findIndex((item) => item.id === id) / entriesPerPage,
      ),
    );
    setSelected(id);
  };
  const save = async () => {
    if (saving) return;
    const invalid = draft.entries.find(
      (entry) =>
        (entry.action === "command" &&
          (!entry.label.trim() || !entry.command?.trim())) ||
        (entry.action === "agent" &&
          (!entry.agent || (entry.prompt?.trim() && !entry.label.trim()))),
    );
    if (invalid) {
      setSelected(invalid.id);
      setError(t("terminalToolbar.invalidCommand"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      await onSave(
        {
          ...draft,
          entries: draft.entries.map((entry) => ({
            ...entry,
            label: entry.label.trim(),
            prompt: entry.prompt?.trim() || undefined,
          })),
        },
        revision,
      );
    } catch (reason) {
      setError(getErrorMessage(reason, String(reason)));
      setSaving(false);
    }
  };

  return (
    <AppDialog
      title={t("terminalToolbar.title")}
      busy={saving}
      onClose={onClose}
      className="open:flex open:flex-col h-fit !max-h-[calc(100dvh/var(--app-scale)-2rem)] !max-w-4xl overflow-hidden !p-0 [&>div:first-child]:mb-0 [&>div:first-child]:shrink-0 [&>div:first-child]:px-5 [&>div:first-child]:pt-4"
    >
      <form
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            void save();
          }
        }}
      >
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          <fieldset disabled={saving} className="min-w-0">
            <p className="mb-4 text-sm text-muted">
              {t("terminalToolbar.help")}
            </p>
            <div
              className="mb-4 flex min-h-10 items-center gap-3 overflow-x-auto rounded-md border border-border-subtle bg-bg-secondary px-3 py-2 text-xs"
              aria-label={t("terminalToolbar.preview")}
            >
              <span className="shrink-0 text-muted">
                {t("terminalToolbar.preview")}
              </span>
              {draft.entries
                .filter(
                  ({ visible, project_id }) =>
                    visible && (!project_id || project_id === projectId),
                )
                .map((entry) => (
                  <span
                    key={entry.id}
                    title={label(entry)}
                    className="inline-flex shrink-0 items-center gap-1.5"
                  >
                    <TerminalShortcutIcon entry={entry} />
                  </span>
                ))}
            </div>
            <div className="grid gap-5 md:grid-cols-[minmax(12rem,0.8fr)_minmax(0,1.2fr)]">
              <section className="min-w-0">
                <h3 className="mb-2 text-sm font-medium">
                  {t("terminalToolbar.entries")}
                </h3>
                <ul className="space-y-1 px-1">
                  {draft.entries
                    .slice(start, start + entriesPerPage)
                    .map((entry, offset) => {
                      const index = start + offset;
                      return (
                        <li
                          key={entry.id}
                          className={`flex items-center gap-1 rounded-md border px-1 py-0.5 ${selected === entry.id ? "border-accent-border bg-accent-bg" : "border-transparent"} ${operationStart > 0 && index === operationStart ? "!mt-2 border-t-border-subtle" : ""}`}
                          draggable={!saving}
                          onDragStart={(event) => {
                            event.dataTransfer.setData("text/plain", entry.id);
                            setDragging(entry.id);
                          }}
                          onDragOver={(event) => {
                            if (dragging) event.preventDefault();
                          }}
                          onDrop={(event) => {
                            event.preventDefault();
                            if (dragging) move(dragging, index);
                            setDragging(undefined);
                          }}
                          onDragEnd={() => setDragging(undefined)}
                        >
                          <GripVertical
                            size={14}
                            className="shrink-0 cursor-grab text-muted"
                            aria-hidden="true"
                          />
                          <button
                            type="button"
                            aria-pressed={selected === entry.id}
                            onClick={() => setSelected(entry.id)}
                            className="app-button-ghost flex min-w-0 flex-1 items-center justify-start gap-2 text-left text-xs"
                          >
                            <TerminalShortcutIcon entry={entry} />
                            <span className="truncate">{label(entry)}</span>
                          </button>
                          <button
                            type="button"
                            aria-label={t("terminalToolbar.up", {
                              name: label(entry),
                            })}
                            className={iconButton}
                            disabled={
                              !sameGroup(entry, draft.entries[index - 1])
                            }
                            onClick={() => move(entry.id, index - 1)}
                          >
                            <ArrowUp size={13} />
                          </button>
                          <button
                            type="button"
                            aria-label={t("terminalToolbar.down", {
                              name: label(entry),
                            })}
                            className={iconButton}
                            disabled={
                              !sameGroup(entry, draft.entries[index + 1])
                            }
                            onClick={() => move(entry.id, index + 1)}
                          >
                            <ArrowDown size={13} />
                          </button>
                          <ToggleSwitch
                            title={t("terminalToolbar.show", {
                              name: label(entry),
                            })}
                            checked={entry.visible}
                            onChange={() =>
                              update(entry.id, { visible: !entry.visible })
                            }
                          />
                        </li>
                      );
                    })}
                </ul>
                {lastPage > 0 && (
                  <div className="mt-1 flex items-center justify-end gap-1 text-xs text-muted">
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={t("terminalToolbar.previous")}
                      disabled={currentPage === 0}
                      onClick={() => setPage(currentPage - 1)}
                    >
                      <ChevronLeft size={14} aria-hidden="true" />
                    </button>
                    <span aria-live="polite">
                      {currentPage + 1} / {lastPage + 1}
                    </span>
                    <button
                      type="button"
                      className={iconButton}
                      aria-label={t("terminalToolbar.next")}
                      disabled={currentPage === lastPage}
                      onClick={() => setPage(currentPage + 1)}
                    >
                      <ChevronRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="app-button-secondary text-xs"
                    disabled={full}
                    onClick={() =>
                      add({
                        id: "",
                        action: "command",
                        label: "",
                        icon: "terminal",
                        command: "",
                        visible: true,
                      })
                    }
                  >
                    <Plus size={14} aria-hidden="true" />
                    {t("terminalToolbar.addCommand")}
                  </button>
                  {presets
                    .filter(
                      (preset) =>
                        !draft.entries.some(
                          (entry) =>
                            entry.id === preset.id ||
                            entry.prompt === preset.prompt,
                        ),
                    )
                    .map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="app-button-ghost text-xs"
                        disabled={full}
                        title={t("terminalToolbar.preset")}
                        onClick={() => add(preset)}
                      >
                        <TerminalShortcutIcon entry={preset} />
                        {label(preset)}
                      </button>
                    ))}
                </div>
                <h3 className="mb-2 mt-4 text-sm font-medium">
                  {t("terminalToolbar.add")}
                </h3>
                <label className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-muted">
                  <Search size={14} aria-hidden="true" />
                  <input
                    data-initial-focus={active ? undefined : true}
                    type="search"
                    className="min-w-0 flex-1 bg-transparent text-xs text-primary"
                    aria-label={t("terminalToolbar.search")}
                    placeholder={t("terminalToolbar.search")}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                {agentChoices.length > 0 && (
                  <div className="mt-2">
                    <ThemedSelect
                      aria-label={t("terminalToolbar.addAgent")}
                      value=""
                      disabled={full}
                      onChange={(event) => {
                        const entry = agentChoices.find(
                          ({ id }) => id === event.target.value,
                        );
                        if (entry) add(entry);
                      }}
                      optionIcon={(id) => {
                        const entry = agentChoices.find(
                          (choice) => choice.id === id,
                        );
                        return entry ? (
                          <TerminalShortcutIcon entry={entry} />
                        ) : null;
                      }}
                    >
                      <option value="" disabled>
                        {t("terminalToolbar.addAgent")}
                      </option>
                      {agentChoices.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {label(entry)}
                        </option>
                      ))}
                    </ThemedSelect>
                  </div>
                )}
                {actionChoices.length > 0 && (
                  <section className="mt-3">
                    <h4 className="mb-1.5 text-xs text-muted">
                      {t("terminalToolbar.operations")}
                    </h4>
                    <div className="flex flex-wrap gap-1.5">
                      {actionChoices.map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          disabled={full}
                          className="app-button-secondary inline-flex items-center gap-1.5 text-xs"
                          onClick={() => add(entry)}
                          aria-label={t("terminalToolbar.addEntry", {
                            name: label(entry),
                          })}
                        >
                          <TerminalShortcutIcon entry={entry} />
                          {label(entry)}
                          <Plus size={12} aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  </section>
                )}
                <div className="mt-2">
                  {(!candidates.length || full) && (
                    <p className="text-xs text-muted">
                      {t(
                        full
                          ? "terminalToolbar.limit"
                          : "terminalToolbar.noMatches",
                      )}
                    </p>
                  )}
                </div>
              </section>
              {active && (
                <TerminalShortcutFields
                  key={active.id}
                  entry={active}
                  agents={choices.filter(({ agent }) => !!agent)}
                  projects={projects}
                  projectId={projectId}
                  schemes={schemes}
                  label={label}
                  update={(changes) => update(active.id, changes)}
                  duplicate={
                    !full && isToolbarLaunch(active)
                      ? () => add(active, true)
                      : undefined
                  }
                  remove={() => {
                    const entries = draft.entries.filter(
                      ({ id }) => id !== active.id,
                    );
                    setDraft({ ...draft, entries });
                    setSelected(
                      entries[
                        Math.min(
                          draft.entries.indexOf(active),
                          entries.length - 1,
                        )
                      ]?.id,
                    );
                  }}
                  manage={() => setManageAgent(true)}
                />
              )}
            </div>
            {cloudSyncEnabled && (
              <div className="mt-4">
                <p className="mb-2 text-xs text-muted">
                  {t("terminalToolbar.backupHint")}
                </p>
                <AgentLaunchBackup
                  revision={savedRevision}
                  onSynced={onSynced}
                  commitMessage={t("terminalToolbar.backupCommit")}
                />
              </div>
            )}
            {error && (
              <p role="alert" className="mt-3 text-xs text-danger">
                {error}
              </p>
            )}
          </fieldset>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border-subtle bg-surface px-5 py-3">
          <button
            type="button"
            disabled={saving}
            className="app-button-ghost mr-auto text-xs"
            onClick={() => {
              setPage(0);
              setDraft(groupEntries(defaults));
              setSelected(defaults.entries[0]?.id);
            }}
          >
            {t("terminalToolbar.reset")}
          </button>
          <button
            type="button"
            disabled={saving}
            className="app-button-secondary"
            onClick={onClose}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            disabled={saving}
            className="app-button-primary"
            aria-label={t("common.save")}
            aria-keyshortcuts="Meta+Enter Control+Enter"
            onClick={() => void save()}
          >
            {t("common.save")}
            <kbd aria-hidden="true" className="text-xs opacity-70">
              {/Mac|iPhone|iPad/.test(navigator.platform)
                ? "⌘ Enter"
                : "Ctrl+Enter"}
            </kbd>
          </button>
        </div>
      </form>
      {manageAgent && agent && (
        <AppDialog
          title={t("terminalToolbar.manageSchemes")}
          onClose={() => setManageAgent(false)}
          busy={launch.busy}
          className="!inset-0 !m-auto h-fit !max-w-xl !transform-none"
        >
          <AgentLaunchEditor
            agentKey={agent.toolKey}
            agentName={agent.label}
            controller={launch}
            saveOnUnmount
          />
        </AppDialog>
      )}
    </AppDialog>
  );
}
