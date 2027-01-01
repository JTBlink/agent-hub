import "./AutomationFullColumns.css";
import { useState, useEffect, useRef, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { AppDialog } from "./AppDialog";
import { getSettings, setSettings } from "../lib/tauri";
import {
  groupSetting,
  readGroups,
  groupedTasks,
  updateGroups,
  type GroupPreferences,
  type TaskGroup as Group,
} from "../lib/automationGroups";
import { automationHostKey } from "../lib/automation";
import { localMachineLabel } from "../lib/machineHostname";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import "./AutomationGroups.css";
import {
  Monitor,
  Server,
  RefreshCw,
  FolderTree,
  FolderPlus,
  ChevronRight,
  Pencil,
  PanelLeft,
  Columns3,
  Search,
  FolderOpen,
  Folder,
  ChevronsUpDown,
  ChevronsDownUp,
} from "lucide-react";
import { CardActionMenu } from "./CardActionMenu";
import { useAutomationOverview } from "../hooks/useAutomationOverview";
import { AutomationGroupEditor } from "./AutomationGroupEditor";
export type AutomationHost = { id: string; name: string };
export type GroupScope = {
  remoteSidebar: HTMLDivElement | null;
  ids: Set<string> | null;
  revision: number;
  paused: boolean;
  header: ReactNode;
  wide: boolean;
  closeDirectory: () => void;
};
export type TaskLink = (id: string, compact: boolean) => ReactNode;

export function AutomationGroups({
  children,
  taskLink,
  fleet,
}: {
  children: (
    scope: GroupScope,
    reportHost: (host: AutomationHost) => void,
  ) => ReactNode;
  taskLink?: TaskLink;
  fleet: boolean;
}) {
  const context = useContext(SidebarVisibilityContext);
  const visible = Boolean(
    context?.resourcePanelVisible && context.routeSidebarContainer,
  );
  function toggle(next: boolean) {
    if (context?.openSidebarPanel)
      context.openSidebarPanel("automation", undefined, {
        mode: next ? "open" : "toggle",
      });
    else context?.setResourcePanelVisible(next);
  }
  const { t: tr, i18n } = useTranslation();
  const loose = { id: "", name: tr("automation.groups.loose") };
  const [params, setParams] = useSearchParams();
  const machine = fleet ? params.get("machine") || "local" : "local";
  const local = machine === "local";
  const [remoteSidebar, setRemoteSidebar] = useState<HTMLDivElement | null>(
    null,
  );
  const [host, setHost] = useState<AutomationHost>({ id: "all", name: "" });
  const [revision, bump] = useState(0);
  const [preferences, setPreferences] = useState<GroupPreferences | null>(null);
  const [ready, setReady] = useState(false);
  const [failure, fail] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let disposed = false;
    void getSettings(groupSetting)
      .then((raw) => {
        if (disposed) return;
        setPreferences(readGroups(raw));
        setReady(true);
      })
      .catch(() => {
        if (!disposed) fail(true);
      });
    return () => {
      disposed = true;
    };
  }, []);
  const { data, refresh, loading } = useAutomationOverview(
    i18n.resolvedLanguage ?? i18n.language,
    local,
  );
  const { groups, rows: allRows } = groupedTasks(
    data?.tasks ?? [],
    preferences,
  );
  const filtered = !fleet && host.id !== "all";
  const rows = filtered
    ? allRows.filter((task) => automationHostKey(task) === host.id)
    : allRows;
  const target =
    (!fleet && host.name) ||
    localMachineLabel(tr("automation.localHost"), data?.local_device_name)
      .label;
  const [sidebar, setSidebar] = useState<HTMLDivElement | null>(null);

  const [wide, setWide] = useState(true);
  const [directoryFor, showDirectory] = useState<string | null>(null);
  const byGroup = directoryFor !== machine;
  if (directoryFor !== null && byGroup) showDirectory(null);

  const [editing, edit] = useState<Group>();
  const [search, query] = useState("");
  const [expanded, expand] = useState<string[]>(["worker"]);
  const [scope, filter] = useState<string | null>(null);
  const [scopeHost, setScopeHost] = useState(host.id);
  if (scopeHost !== host.id) {
    setScopeHost(host.id);
    filter(null);
    query("");
  }
  const picker = useRef<HTMLButtonElement>(null);
  const previousMachine = useRef(machine);
  useEffect(() => {
    if (previousMachine.current === machine) return;
    previousMachine.current = machine;
    picker.current?.focus({ preventScroll: true });
  }, [machine]);
  const selected = params.get("task");
  const active = [...groups, loose].find((g) => g.id === scope);
  const byId = new Map<string, typeof rows>();
  for (const row of rows) {
    const bucket = byId.get(row.group);
    if (bucket) bucket.push(row);
    else byId.set(row.group, [row]);
  }
  const activeRows = scope === null ? [] : (byId.get(scope) ?? []);
  const paused = activeRows.filter((t) => t.status === "paused").length;
  const pending = activeRows.filter((t) => t.needs_assignment).length;
  const term = search.trim().toLowerCase();
  const choices = [...groups, loose]
    .map((group) => {
      const tasks = byId.get(group.id) ?? [];
      const members = !term
        ? tasks
        : tasks.filter((t) =>
            [group.name, t.name, t.definition?.description, t.project]
              .join(" ")
              .toLowerCase()
              .includes(term),
          );
      return { group, members };
    })
    .filter(
      ({ members, group }) =>
        members.length || (!term && !filtered && group.id),
    );
  const full = choices.every(({ group }) => expanded.includes(group.id));
  function choose(group: string | null, task?: string) {
    filter(group);
    bump((v) => v + 1);
    const next = new URLSearchParams(params);
    next.delete("task");
    if (task) next.set("task", task);
    setParams(next);
  }

  async function save(name: string, members: string[]) {
    if (!editing || saving || !ready) return;
    const previous = {
      ...preferences?.assignment,
      ...Object.fromEntries(allRows.map((row) => [row.id, row.group])),
    };
    const next = updateGroups(
      groups,
      previous,
      { id: editing.id, name },
      members,
      name ? rows.map((t) => t.id) : allRows.map((t) => t.id),
    );
    setSaving(true);
    try {
      await setSettings(groupSetting, JSON.stringify(next));
      setPreferences(next);
      fail(false);
      edit(undefined);
      query("");
      expand([name ? editing.id : ""]);
      choose(name ? editing.id : "");
    } catch {
      fail(true);
    } finally {
      setSaving(false);
    }
  }
  const header = (
    <div className="automation-groups scope-bar">
      {context && (
        <button
          title={tr("automation.groups.toggle")}
          aria-label={tr("automation.groups.toggle")}
          aria-expanded={visible}
          className="app-button-ghost"
          onClick={() => toggle(!visible)}
        >
          <PanelLeft size={16} />
        </button>
      )}
      {context && !visible && (
        <>
          <span className="line collapsed-target">
            {local ? <Monitor size={15} /> : <Server size={15} />}
            {target}
          </span>
          <span className="scope-divider" aria-hidden="true" />
        </>
      )}
      {local && (
        <button className="app-button-ghost" onClick={() => choose(null)}>
          {tr("automation.groups.all")}
        </button>
      )}
      {!active && local && (
        <small>
          {tr("automation.groups.summary", {
            total: rows.length,
            active: rows.filter(
              (r) => r.status === "active" || r.status === "running",
            ).length,
            paused: rows.filter((r) => r.status === "paused").length,
            pending: rows.filter((r) => r.needs_assignment).length,
          })}
        </small>
      )}
      {active && local && (
        <>
          <ChevronRight size={13} />
          <b className="scope-name">{active.name}</b>
          <small>
            {tr("automation.groups.stats", {
              total: activeRows.length,
              paused,
            })}
            {pending > 0 && tr("automation.groups.pending", { pending })}
          </small>
        </>
      )}
      <span className="grow" />
      {selected && taskLink?.(selected, false)}
      {!selected && local && (
        <button
          className="app-button-ghost"
          title={
            wide
              ? tr("automation.groups.adaptive")
              : tr("automation.groups.full")
          }
          aria-label={tr("automation.groups.columns")}
          aria-pressed={wide}
          onClick={() => setWide(!wide)}
        >
          <Columns3 size={15} />
        </button>
      )}
    </div>
  );
  return (
    <>
      {context?.routeSidebarContainer &&
        createPortal(
          <aside className="automation-groups group-nav">
            <header
              className="app-sidebar-header machine-tools"
              aria-label={tr("automation.groups.tools")}
            >
              <button
                className="app-button-ghost"
                aria-label={tr("automation.groups.title")}
                title={tr("automation.groups.title")}
                aria-pressed={byGroup}
                onClick={() => showDirectory(null)}
              >
                <FolderTree size={17} aria-hidden="true" />
              </button>
              <button
                className="app-button-ghost"
                ref={picker}
                aria-label={tr("automation.groups.machines")}
                title={tr("automation.groups.machines")}
                aria-controls="machine-directory"
                aria-pressed={!byGroup}
                onClick={() => showDirectory(machine)}
              >
                <Monitor size={17} aria-hidden="true" />
              </button>
              <span className="grow" aria-hidden="true" />
              {local && (
                <button
                  className="app-button-ghost"
                  aria-label={tr("automation.groups.refresh")}
                  title={tr("automation.groups.refresh")}
                  disabled={loading}
                  onClick={refresh}
                >
                  <RefreshCw
                    size={14}
                    className={loading ? "animate-spin" : ""}
                    aria-hidden="true"
                  />
                </button>
              )}
              <CardActionMenu
                label={tr("automation.groups.more")}
                triggerClassName="size-6"
                actions={[
                  ...(local
                    ? [
                        {
                          key: "new",
                          disabled: !ready,
                          label: tr("automation.groups.new"),
                          icon: <FolderPlus size={15} />,
                          onSelect: () => {
                            showDirectory(null);
                            edit({ id: crypto.randomUUID(), name: "" });
                          },
                        },
                        {
                          key: "expand",
                          label: full
                            ? tr("automation.groups.collapseAll")
                            : tr("automation.groups.expandAll"),
                          disabled: !!term,
                          icon: full ? (
                            <ChevronsDownUp size={15} />
                          ) : (
                            <ChevronsUpDown size={15} />
                          ),
                          onSelect: () => {
                            showDirectory(null);
                            expand(full ? [] : choices.map((c) => c.group.id));
                          },
                        },
                      ]
                    : []),
                  {
                    key: "hide",
                    label: tr("automation.groups.hide"),
                    icon: <PanelLeft size={15} />,
                    onSelect: () => toggle(false),
                  },
                ]}
              />
            </header>
            <div
              id="machine-directory"
              className="machine-panel"
              hidden={byGroup}
              ref={setSidebar}
            />
            {!local && (
              <div
                className="group-tree"
                hidden={!byGroup}
                ref={setRemoteSidebar}
              />
            )}
            {byGroup && local && (
              <div className="group-tree">
                <div className="group-caption line">
                  <h2
                    className="grow machine-name"
                    title={target}
                    aria-live="polite"
                  >
                    {target}
                  </h2>
                  <button
                    className="app-button-ghost"
                    disabled={!ready}
                    title={tr("automation.groups.new")}
                    aria-label={tr("automation.groups.new")}
                    onClick={() => edit({ id: crypto.randomUUID(), name: "" })}
                  >
                    <FolderPlus size={15} />
                  </button>
                </div>
                <div className="search line app-input">
                  <Search size={14} />
                  <input
                    type="search"
                    aria-label={tr("automation.groups.search")}
                    placeholder={tr("automation.groups.search")}
                    value={search}
                    onChange={(e) => query(e.target.value)}
                  />
                </div>
                <div className="line">
                  <button
                    onClick={() => {
                      query("");
                      choose(null);
                    }}
                    className="grow group-all"
                    aria-pressed={scope === null && !selected}
                  >
                    {tr("automation.groups.all")} <small>{rows.length}</small>
                  </button>
                </div>
                {choices.map(({ group: g, members }) => {
                  const count = members.filter(
                    (t) => t.status === "paused",
                  ).length;
                  const shown = !!term || expanded.includes(g.id);
                  return (
                    <section key={g.id} className="group-section">
                      <div
                        className="line group-row"
                        data-current={scope === g.id}
                      >
                        <button
                          className="fold"
                          disabled={!!term}
                          aria-label={
                            (shown
                              ? tr("automation.groups.collapse")
                              : tr("automation.groups.expand")) + g.name
                          }
                          aria-expanded={shown}
                          onClick={() =>
                            expand(
                              shown
                                ? expanded.filter((id) => id !== g.id)
                                : [...expanded, g.id],
                            )
                          }
                        >
                          <ChevronRight
                            size={14}
                            style={{
                              transform: shown ? "rotate(90deg)" : undefined,
                            }}
                          />
                        </button>
                        <button
                          className="group-label line grow"
                          aria-pressed={g.id === scope}
                          onClick={() => {
                            choose(g.id);
                            if (!shown) expand([...expanded, g.id]);
                          }}
                        >
                          {shown ? (
                            <FolderOpen size={16} />
                          ) : (
                            <Folder size={16} />
                          )}
                          <span className="grow">{g.name}</span>
                          <small>{members.length}</small>
                        </button>
                        {g.id && (
                          <button
                            className="app-button-ghost"
                            title={
                              tr("automation.groups.manage") + " " + g.name
                            }
                            disabled={!ready}
                            onClick={() => edit(g)}
                          >
                            <Pencil size={13} />
                          </button>
                        )}
                      </div>
                      {shown && (
                        <div className="children">
                          <small>
                            {tr("automation.groups.counts", {
                              active: members.filter(
                                (row) =>
                                  row.status === "active" ||
                                  row.status === "running",
                              ).length,
                              paused: count,
                            })}
                          </small>
                          {members.map((t) => {
                            return (
                              <div className="line" key={t.id}>
                                <button
                                  aria-current={
                                    selected === t.id ? "page" : undefined
                                  }
                                  className="member grow"
                                  data-status={
                                    t.needs_assignment ? "assign" : t.status
                                  }
                                  title={t.name}
                                  onClick={() => choose(g.id, t.id)}
                                >
                                  <span>
                                    {g.id === "worker"
                                      ? t.name.replace(
                                          /^aiworker[\s·:：/._-]+/i,
                                          "",
                                        ) || t.name
                                      : t.name}
                                  </span>
                                  <small>
                                    {t.needs_assignment
                                      ? tr("automation.groups.assign")
                                      : t.status === "paused"
                                        ? tr("automation.groups.paused")
                                        : tr(`automation.states.${t.status}`)}
                                  </small>
                                </button>
                                {taskLink?.(t.id, true)}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
                {!choices.length && <p>{tr("automation.groups.empty")}</p>}
              </div>
            )}
          </aside>,
          context.routeSidebarContainer,
        )}
      {local && failure && !editing && (
        <p role="alert">{tr("automation.groups.error")}</p>
      )}
      <SidebarVisibilityContext.Provider
        value={context ? { ...context, routeSidebarContainer: sidebar } : null}
      >
        {children(
          {
            remoteSidebar,
            ids: active ? new Set(activeRows.map((t) => t.id)) : null,
            revision,
            paused: paused > 0,
            header,
            wide,
            closeDirectory: () => showDirectory(null),
          },
          setHost,
        )}
      </SidebarVisibilityContext.Provider>
      {local && editing && (
        <AppDialog
          className="automation-groups"
          busy={saving}
          title={
            editing.name
              ? tr("automation.groups.manage")
              : tr("automation.groups.new")
          }
          onClose={() => {
            edit(undefined);
            fail(false);
          }}
        >
          {failure && <p role="alert">{tr("automation.groups.error")}</p>}
          <fieldset disabled={saving}>
            <AutomationGroupEditor
              group={editing}
              tasks={rows}
              groups={groups}
              save={save}
            />
          </fieldset>
        </AppDialog>
      )}
    </>
  );
}
