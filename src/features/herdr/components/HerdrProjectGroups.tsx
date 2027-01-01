import { getSettings, setSettings } from "../../../lib/settingsApi";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderOpen,
  Pencil,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { groupHerdrWorkspaces, isHerdrAppSpace } from "../lib/herdrWorkspaces";
import {
  mergedProjectGroups,
  sameNameSpaces,
  type ProjectGroup as Group,
} from "../lib/herdrProjectGroups";
import type { GroupActions } from "./HerdrWorkspaceHeading";
import { GroupEditor } from "./HerdrGroupEditor";

function readGroups(value: string | null): Group[] {
  try {
    const data: unknown = JSON.parse(value ?? "[]");
    if (Array.isArray(data))
      return data.filter(
        (g) =>
          typeof g?.name === "string" &&
          g.name.trim() &&
          Array.isArray(g.ids) &&
          g.ids.every((id: unknown) => typeof id === "string") &&
          typeof g.folded === "boolean",
      );
  } catch {
    return [];
  }
  return [];
}

export function HerdrProjectGroups({
  spaces,
  session,
  render,
  panel,
  onOrganize,
  activeSpace,
  disabled,
}: {
  spaces: HerdrWorkspace[];
  session: string;
  panel: (list: ReactNode, actions?: GroupActions) => ReactNode;
  onOrganize?: (groups: string[][]) => Promise<boolean>;
  activeSpace?: string;
  disabled?: boolean;
  render: (rows: HerdrWorkspace[]) => ReactNode;
}) {
  const { t } = useTranslation();
  const loadError = t("herdr.groups.loadError");
  const key = "herdr_project_groups:" + session;
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [editing, edit] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  useEffect(() => {
    let active = true;
    getSettings(key)
      .then((value) => {
        if (active) setGroups(readGroups(value));
      })
      .catch(() => {
        if (active) toast.error(loadError);
      });
    return () => {
      active = false;
    };
  }, [key, loadError]);
  async function save(next: Group[]) {
    if (saving) return;
    setSaving(true);
    setSaveError(false);
    try {
      await setSettings(key, JSON.stringify(next));
      setGroups(next);
      edit(null);
    } catch {
      if (editing !== null) setSaveError(true);
      else toast.error(t("herdr.groups.error"));
    } finally {
      setSaving(false);
    }
  }
  if (!groups) return panel(render(spaces));
  const { roots, children } = groupHerdrWorkspaces(spaces);
  const projects = roots.filter((s) => isHerdrAppSpace(s.workspace_id));
  const standalone = spaces.filter((s) => !isHerdrAppSpace(s.workspace_id));
  if (!projects.length) return panel(render(spaces));
  const membership = new Map(
    groups.flatMap((g, i) => g.ids.map((id) => [id, i] as const)),
  );
  const buckets = Array.from(
    { length: groups.length + 1 },
    () => [] as HerdrWorkspace[],
  );
  for (const project of projects)
    buckets[membership.get(project.workspace_id) ?? groups.length].push(
      project,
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
      const next = mergedProjectGroups(groups, batches);
      if (JSON.stringify(next) !== JSON.stringify(groups)) await save(next);
    });
  const list = !groups.length ? (
    render(spaces)
  ) : (
    <>
      {buckets.map((rows, i) => {
        const group = groups[i];
        if (!group && !rows.length) return null;
        const label = group?.name ?? t("herdr.groups.other");
        const projectRows = () =>
          render(
            rows.flatMap((s) => [s, ...(children.get(s.workspace_id) ?? [])]),
          );
        return (
          <section key={group ? "group:" + label : "other"}>
            <div className="flex h-8 items-center gap-1 px-1 text-xs text-secondary">
              {group ? (
                <>
                  <button
                    type="button"
                    title={label}
                    className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 pr-1 hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent"
                    disabled={saving || disabled}
                    aria-expanded={!group.folded}
                    onClick={() =>
                      save(
                        groups.map((g) =>
                          g === group ? { ...g, folded: !g.folded } : g,
                        ),
                      )
                    }
                  >
                    {group.folded ? (
                      <ChevronRight size={13} className="shrink-0" />
                    ) : (
                      <ChevronDown size={13} className="shrink-0" />
                    )}
                    {group.folded ? (
                      <Folder size={14} className="shrink-0 text-accent" />
                    ) : (
                      <FolderOpen size={14} className="shrink-0 text-accent" />
                    )}
                    <span className="truncate font-medium">{label}</span>
                    <span className="ml-auto text-muted">{rows.length}</span>
                  </button>
                  <button
                    type="button"
                    className="app-button-ghost flex size-6 shrink-0 items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-accent"
                    aria-label={t("herdr.groups.edit", { name: label })}
                    title={t("herdr.groups.edit", { name: label })}
                    disabled={saving || disabled}
                    onClick={() => edit(i)}
                  >
                    <Pencil size={12} />
                  </button>
                </>
              ) : (
                <h3 className="px-1 py-1 font-medium">
                  {label} · {rows.length}
                </h3>
              )}
            </div>
            {!group?.folded && rows.length > 0 && (
              <div
                className={
                  group ? "ml-2 border-l border-border pl-1" : undefined
                }
              >
                {projectRows()}
              </div>
            )}
          </section>
        );
      })}
      {standalone.length > 0 && (
        <>
          <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-secondary">
            {t("herdr.standaloneCoreWorkspaces")}
          </h3>
          {render(standalone)}
        </>
      )}
    </>
  );
  return (
    <>
      {panel(list, {
        create: () => edit(groups.length),
        organize,
        disabled: saving || !!disabled,
      })}
      {editing !== null &&
        createPortal(
          <GroupEditor
            groups={groups}
            index={editing}
            projects={projects}
            membership={membership}
            saving={saving}
            saveError={saveError}
            save={save}
            close={() => {
              setSaveError(false);
              edit(null);
            }}
          />,
          document.body,
        )}
    </>
  );
}
