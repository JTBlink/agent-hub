import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { FolderClosed } from "lucide-react";
import { toast } from "sonner";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { projectGroupActions } from "./projectGroupActions";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { isHerdrAppSpace } from "../lib/herdrWorkspaces";
import {
  mergedProjectGroups,
  sameNameSpaces,
  projectCatalog,
  type ProjectChoice,
  type RegisteredProject,
  type ProjectGroup as Group,
} from "../lib/herdrProjectGroups";
import { groupCommand } from "../lib/projectGroupContext";
import { useHerdrProjectGroups } from "../hooks/useHerdrProjectGroups";
import { groupTarget, looseTarget, isGroup } from "./herdrWorkspaceGrouping";
import { WorkspaceDragArea } from "./HerdrWorkspaceDrag";
import type { GroupActions } from "./HerdrWorkspaceHeading";
import { HerdrGroupHeading, UngroupedHeading } from "./HerdrGroupHeading";
import { GroupEditor } from "./HerdrGroupEditor";

export function HerdrProjectGroups({
  spaces,
  allSpaces = spaces,
  registered = [],
  session,
  render,
  panel,
  onOrganize,
  activeSpace,
  disabled,
  reorder,
  openProject,
}: {
  spaces: HerdrWorkspace[];
  allSpaces?: HerdrWorkspace[];
  registered?: RegisteredProject[];
  session: string;
  panel: (list: ReactNode, actions?: GroupActions) => ReactNode;
  onOrganize?: (groups: string[][]) => Promise<boolean>;
  activeSpace?: string;
  disabled?: boolean;
  render: (rows: HerdrWorkspace[]) => ReactNode;
  reorder?: (from: string, to: string) => void;
  openProject?: (id: string, path: string) => void;
}) {
  const { t } = useTranslation();
  const catalog = projectCatalog(registered, allSpaces);
  const {
    groups,
    save,
    saving,
    failed,
    loadError,
    retry,
    clearError,
    revision,
    cli,
  } = useHerdrProjectGroups(session, catalog);
  const [editing, edit] = useState<{
    group?: Group;
    preselect?: ProjectChoice;
    revision?: string;
  }>();
  const [removing, remove] = useState<Group>();
  const busy = saving || !!disabled;
  const error = (loadError || failed) && !editing && !removing && (
    <div
      role="alert"
      className="flex items-center justify-between gap-2 px-2 text-xs text-danger"
    >
      {t(loadError ? "herdr.groups.loadError" : "herdr.groups.error")}
      <button
        type="button"
        className="app-button-ghost shrink-0 p-1"
        onClick={retry}
      >
        {t("common.retry")}
      </button>
    </div>
  );
  if (!groups)
    return panel(
      <>
        {error}
        {render(spaces)}
      </>,
    );
  const start = (group?: Group, preselect?: ProjectChoice) => {
    clearError();
    edit({ group, preselect, revision });
  };
  const owners = new Map(
    groups.flatMap((g) =>
      g.members.flatMap((m) => {
        const item = catalog.resolve(m);
        return item ? [[item, g] as const] : [];
      }),
    ),
  );
  const organize =
    onOrganize &&
    (async () => {
      const batches = sameNameSpaces(spaces, activeSpace);
      if (!batches.length) {
        toast.info(t("herdr.groups.noDuplicates"));
        return;
      }
      if (!(await onOrganize(batches))) return;
      toast.success(t("herdr.groups.organized", { count: batches.length }));
      const next = mergedProjectGroups(groups, catalog, batches);
      if (next !== groups) await save(next);
    });
  const { copy, move, menu } = projectGroupActions({
    groups,
    catalog,
    owners,
    session,
    cli,
    busy,
    t,
    save,
    start,
  });
  const moveGroup = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to || to >= groups.length) return;
    const next = [...groups];
    next.splice(to, 0, ...next.splice(from, 1));
    void save(next);
  };
  const drop = (from: string, to: string) => {
    if (busy) return;
    const index = groups.findIndex((g) => groupTarget(g.id) === to);
    if (isGroup(from))
      return moveGroup(
        groups.findIndex((g) => groupTarget(g.id) === from),
        index,
      );
    const item = catalog.rows.get(from);
    if (item) {
      if (index >= 0 || to === looseTarget) return move(item, groups[index]);
      const over = catalog.rows.get(to);
      if (!over) return;
      if (owners.get(item) !== owners.get(over))
        return move(item, owners.get(over));
    }
    if (isHerdrAppSpace(from) === isHerdrAppSpace(to)) reorder?.(from, to);
  };
  const buckets = new Map<Group | undefined, HerdrWorkspace[]>();
  for (const row of spaces) {
    const item = catalog.rows.get(row.workspace_id);
    if (!item) continue;
    const owner = owners.get(item);
    const rows = buckets.get(owner) ?? [];
    rows.push(row);
    buckets.set(owner, rows);
  }
  const loose = buckets.get(undefined) ?? [];
  const looseIds = new Set(loose.map((row) => row.workspace_id));
  const standalone = spaces.filter((w) => !isHerdrAppSpace(w.workspace_id));
  const list = (
    <WorkspaceDragArea
      grouping={{ enabled: !!groups.length, menu }}
      onDrop={drop}
    >
      {error}
      {!groups.length ? (
        render(spaces)
      ) : (
        <>
          {groups.map((g, index) => {
            const rows = buckets.get(g) ?? [];
            const offline = g.members.filter(
              (m) => !catalog.resolve(m)?.spaces.length,
            );
            return (
              <section key={g.id}>
                <HerdrGroupHeading
                  group={g}
                  index={index}
                  total={groups.length}
                  disabled={busy}
                  hasCommand={!!groupCommand(cli, session, g.id)}
                  hasPaths={g.members.some(
                    (m) =>
                      !!(catalog.resolve(m)?.binding.path || m.binding?.path),
                  )}
                  copy={(format) => void copy(g, format)}
                  edit={() => start(g)}
                  remove={() => {
                    clearError();
                    remove(g);
                  }}
                  move={(offset) => moveGroup(index, index + offset)}
                  toggle={() =>
                    void save(
                      groups.map((other) =>
                        other === g ? { ...g, folded: !g.folded } : other,
                      ),
                    )
                  }
                  rename={async (value) => {
                    const name = value.trim();
                    if (
                      !name ||
                      name === t("herdr.groups.other") ||
                      groups.some(
                        (other) =>
                          other !== g &&
                          other.name.toLowerCase() === name.toLowerCase(),
                      )
                    ) {
                      toast.error(t("herdr.groups.duplicate"));
                      return false;
                    }
                    return (
                      name === g.name ||
                      save(
                        groups.map((other) =>
                          other === g ? { ...g, name } : other,
                        ),
                      )
                    );
                  }}
                />
                {!g.folded && (
                  <div className="ml-2 border-l border-border pl-1">
                    {!!rows.length && render(rows)}
                    {offline.map((m) => {
                      const entry = catalog.resolve(m);
                      const binding = entry?.binding;
                      const canOpen =
                        binding?.project_id && binding.path && openProject;
                      return (
                        <button
                          type="button"
                          key={m.id}
                          title={binding?.path ?? m.binding?.path ?? undefined}
                          disabled={!canOpen || busy}
                          onClick={() => {
                            if (binding?.project_id && binding.path)
                              openProject?.(binding.project_id, binding.path);
                          }}
                          className="flex h-8 w-full items-center gap-2 rounded px-2 text-xs text-secondary enabled:hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <FolderClosed size={14} className="shrink-0" />
                          <span className="truncate">
                            {entry?.name || m.name || m.binding?.workspace_id}
                          </span>
                          <span className="ml-auto shrink-0 text-muted">
                            {t(
                              canOpen
                                ? "herdr.groups.closed"
                                : "herdr.groups.unresolved",
                            )}
                          </span>
                        </button>
                      );
                    })}
                    {!g.members.length && (
                      <button
                        type="button"
                        disabled={busy}
                        className="app-button-ghost w-full py-1.5 text-xs text-muted"
                        onClick={() => start(g)}
                      >
                        {t("herdr.groups.empty")}
                      </button>
                    )}
                  </div>
                )}
              </section>
            );
          })}
          <UngroupedHeading
            count={
              catalog.roots.filter((r) => looseIds.has(r.workspace_id)).length
            }
          />
          {!!loose.length && render(loose)}
          {!!standalone.length && (
            <>
              <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-secondary">
                {t("herdr.standaloneCoreWorkspaces")}
              </h3>
              {render(standalone)}
            </>
          )}
        </>
      )}
    </WorkspaceDragArea>
  );
  return (
    <>
      {panel(list, {
        create: () => start(),
        organize,
        disabled: busy,
        hasGroups: !!groups.length,
      })}
      {editing &&
        createPortal(
          <GroupEditor
            groups={groups}
            current={editing.group}
            catalog={catalog}
            preselect={editing.preselect}
            saving={saving}
            saveError={failed}
            stale={revision !== editing.revision}
            save={async (next) => {
              if (await save(next)) edit(undefined);
            }}
            close={() => {
              clearError();
              edit(undefined);
            }}
          />,
          document.body,
        )}
      {removing &&
        createPortal(
          <ConfirmDialog
            open
            title={t("herdr.groups.remove")}
            message={t("herdr.groups.confirmRemove", { name: removing.name })}
            confirmLabel={t("herdr.groups.remove")}
            onClose={() => {
              remove(undefined);
              clearError();
            }}
            onConfirm={async () => {
              if (!(await save(groups.filter((g) => g.id !== removing.id))))
                return false;
              remove(undefined);
            }}
          >
            {failed && (
              <p role="alert" className="text-xs text-danger">
                {t("herdr.groups.error")}
              </p>
            )}
          </ConfirmDialog>,
          document.body,
        )}
    </>
  );
}
