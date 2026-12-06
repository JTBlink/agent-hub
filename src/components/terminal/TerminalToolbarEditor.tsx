import { useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  GripVertical,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { productConfig } from "@app/product";
import { herdrEnabled } from "@app/herdr";
import { agentLaunchSchemes } from "../../lib/agentLaunchConfig";
import { getErrorMessage } from "../../lib/error";
import { herdrAgents } from "../../lib/terminalAgents";
import {
  toolbarEntryLimit,
  toolbarIcons,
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

const iconButton =
  "app-button-ghost flex size-7 shrink-0 items-center justify-center";

const entriesPerPage = 5;
const productFeatures: readonly string[] = productConfig.features;
const cloudSyncEnabled = productFeatures.includes("cloud-sync");

function groupEntries(preferences: ToolbarPreferences): ToolbarPreferences {
  return {
    ...preferences,
    entries: [
      ...preferences.entries.filter(({ action }) => action === "agent"),
      ...preferences.entries.filter(({ action }) => action !== "agent"),
    ],
  };
}

function sameGroup(left: ToolbarEntry, right?: ToolbarEntry) {
  return !!right && (left.action === "agent") === (right.action === "agent");
}

export function TerminalToolbarEditor({
  preferences,
  defaults,
  choices,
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
    ({ action }) => action !== "agent",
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
    setSaving(true);
    setError("");
    try {
      await onSave(
        {
          ...draft,
          entries: draft.entries.map((entry) => ({
            ...entry,
            label: entry.label.trim(),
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
      title={t("terminalToolbar.customize")}
      busy={saving}
      onClose={onClose}
      className="scrollbar-hide !inset-0 !m-auto h-fit !max-h-[calc(100dvh/var(--app-scale)-1rem)] !max-w-4xl !transform-none !p-4"
    >
      <p className="mb-3 text-xs text-muted">{t("terminalToolbar.help")}</p>
      <fieldset disabled={saving} className="min-w-0">
        <div
          className="mb-3 flex min-h-10 flex-wrap items-center gap-3 py-2 rounded-md border border-border-subtle bg-bg-secondary px-3 text-xs"
          aria-label={t("terminalToolbar.preview")}
        >
          <span className="shrink-0 text-muted">
            {t("terminalToolbar.preview")}
          </span>
          {draft.entries
            .filter(({ visible }) => visible)
            .map((entry) => (
              <span
                key={entry.id}
                title={label(entry)}
                className="inline-flex min-w-0 max-w-full items-center gap-1.5"
              >
                <TerminalShortcutIcon entry={entry} />
              </span>
            ))}
        </div>
        <div className="grid gap-3 md:grid-cols-2">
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
                        className="app-button-ghost flex min-w-0 flex-1 items-center gap-2 text-left text-xs"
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
                        disabled={!sameGroup(entry, draft.entries[index - 1])}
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
                        disabled={!sameGroup(entry, draft.entries[index + 1])}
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
                  aria-label={t("common.previous")}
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
                  aria-label={t("common.next")}
                  disabled={currentPage === lastPage}
                  onClick={() => setPage(currentPage + 1)}
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            )}
            <h3 className="mb-2 mt-4 text-sm font-medium">
              {t("terminalToolbar.add")}
            </h3>
            <label className="flex items-center gap-2 rounded-md border border-border px-2 py-1.5 text-muted">
              <Search size={14} aria-hidden="true" />
              <input
                data-initial-focus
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
            <section
              className="min-w-0 space-y-2 border-border-subtle md:border-l md:pl-3"
              aria-label={t("terminalToolbar.details")}
            >
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <TerminalShortcutIcon entry={active} />
                <span className="truncate">{label(active)}</span>
              </h3>
              <label className="block space-y-1 text-xs">
                <span>{t("terminalToolbar.name")}</span>
                <input
                  value={active.label}
                  placeholder={label({ ...active, label: "" })}
                  maxLength={80}
                  className="app-input w-full"
                  onChange={(event) =>
                    update(active.id, { label: event.target.value })
                  }
                />
              </label>
              <fieldset>
                <legend className="mb-1 text-xs">
                  {t("terminalToolbar.icon")}
                </legend>
                <div className="flex flex-wrap gap-1">
                  {[
                    ...(active.agent ? ["agent"] : []),
                    ...toolbarIcons.map(({ id }) => id),
                  ].map((icon) => (
                    <button
                      type="button"
                      key={icon}
                      title={t(`terminalToolbar.icons.${icon}`)}
                      aria-label={t(`terminalToolbar.icons.${icon}`)}
                      aria-pressed={active.icon === icon}
                      onClick={() => update(active.id, { icon })}
                      className={`${iconButton} border ${active.icon === icon ? "border-accent bg-accent-bg" : "border-border-subtle"}`}
                    >
                      <TerminalShortcutIcon entry={{ ...active, icon }} />
                    </button>
                  ))}
                </div>
              </fieldset>
              {active.agent && (
                <>
                  <div className="space-y-1 text-xs">
                    <div>{t("terminalToolbar.location")}</div>
                    <ThemedSelect
                      aria-label={t("terminalToolbar.location")}
                      value={active.target ?? "embedded"}
                      onChange={(event) =>
                        update(active.id, {
                          target:
                            event.target.value === "herdr"
                              ? "herdr"
                              : "embedded",
                        })
                      }
                    >
                      <option value="embedded">
                        {t(
                          herdrEnabled
                            ? "terminalToolbar.preferCore"
                            : "terminalToolbar.embedded",
                        )}
                      </option>
                      {(herdrEnabled || active.target === "herdr") && (
                        <option value="herdr" disabled={!herdrEnabled}>
                          {t("terminalToolbar.requireCore")}
                        </option>
                      )}
                    </ThemedSelect>
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span>{t("terminalToolbar.scheme")}</span>
                      {agent && (
                        <button
                          type="button"
                          className="app-button-ghost text-accent"
                          onClick={() => setManageAgent(true)}
                        >
                          {t("terminalToolbar.manageSchemes")}
                        </button>
                      )}
                    </div>
                    <ThemedSelect
                      aria-label={t("terminalToolbar.scheme")}
                      value={active.scheme_id ?? ""}
                      disabled={!schemes}
                      onChange={(event) =>
                        update(active.id, {
                          scheme_id: event.target.value || undefined,
                        })
                      }
                    >
                      <option value="">
                        {t("terminalToolbar.followDefault")}
                      </option>
                      {active.scheme_id &&
                        !schemes?.items.some(
                          ({ id }) => id === active.scheme_id,
                        ) && (
                          <option value={active.scheme_id} disabled>
                            {t("terminalToolbar.missingScheme", {
                              id: active.scheme_id,
                            })}
                          </option>
                        )}
                      {schemes?.items.map(({ id, name }) => (
                        <option key={id} value={id}>
                          {name}
                        </option>
                      ))}
                    </ThemedSelect>
                  </div>
                </>
              )}
              <div className="flex flex-wrap gap-2">
                {active.agent && (
                  <button
                    type="button"
                    className="app-button-ghost inline-flex items-center gap-1.5 text-xs"
                    disabled={full}
                    onClick={() => add(active, true)}
                  >
                    <Copy size={14} />
                    {t("terminalToolbar.duplicate")}
                  </button>
                )}
                <button
                  type="button"
                  className="app-button-ghost inline-flex items-center gap-1.5 text-xs text-danger"
                  onClick={() => {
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
                >
                  <Trash2 size={14} />
                  {t("terminalToolbar.remove")}
                </button>
              </div>
            </section>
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
        <div className="sticky bottom-0 mt-2 flex flex-wrap items-center gap-2 border-t border-border-subtle bg-surface py-2">
          <button
            type="button"
            className="app-button-ghost mr-auto text-xs"
            onClick={() => {
              setPage(0);
              setDraft(defaults);
              setSelected(defaults.entries[0]?.id);
            }}
          >
            {t("terminalToolbar.reset")}
          </button>
          <button
            type="button"
            className="app-button-secondary"
            onClick={onClose}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="app-button-primary"
            onClick={() => void save()}
          >
            {t("common.save")}
          </button>
        </div>
      </fieldset>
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
