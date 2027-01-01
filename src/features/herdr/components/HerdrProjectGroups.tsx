import { getSettings, setSettings } from "../../../lib/settingsApi";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, FolderPlus, Pencil } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { AppDialog } from "../../../components/AppDialog";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { groupHerdrWorkspaces, isHerdrAppSpace } from "../lib/herdrWorkspaces";

type Group = { name: string; ids: string[]; folded: boolean };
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
}: {
  spaces: HerdrWorkspace[];
  session: string;
  render: (rows: HerdrWorkspace[]) => ReactNode;
}) {
  const { t } = useTranslation();
  const loadError = t("herdr.groups.loadError");
  const key = "herdr_project_groups:" + session;
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [editing, edit] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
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
    try {
      await setSettings(key, JSON.stringify(next));
      setGroups(next);
      edit(null);
    } catch {
      toast.error(t("herdr.groups.error"));
    } finally {
      setSaving(false);
    }
  }
  if (!groups) return render(spaces);
  const { roots, children } = groupHerdrWorkspaces(spaces);
  const projects = roots.filter((s) => isHerdrAppSpace(s.workspace_id));
  const standalone = spaces.filter((s) => !isHerdrAppSpace(s.workspace_id));
  if (!projects.length) return render(spaces);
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
  return (
    <>
      <button
        type="button"
        className="app-button-ghost flex w-full items-center gap-1.5 rounded px-2 py-1 text-xs text-muted"
        disabled={saving}
        onClick={() => edit(groups.length)}
      >
        <FolderPlus size={14} />
        {t("herdr.groups.create")}
      </button>
      {!groups.length ? (
        render(spaces)
      ) : (
        <>
          {buckets.map((rows, i) => {
            const group = groups[i];
            if (!group && !rows.length) return null;
            const label = group?.name ?? t("herdr.groups.other");
            const list = () =>
              render(
                rows.flatMap((s) => [
                  s,
                  ...(children.get(s.workspace_id) ?? []),
                ]),
              );
            return (
              <section key={group ? "group:" + label : "other"}>
                <div className="flex items-center gap-1 px-1 text-xs text-secondary">
                  {group ? (
                    <>
                      <button
                        type="button"
                        title={label}
                        className="flex min-w-0 flex-1 items-center gap-1 rounded py-1.5 hover:bg-surface-hover"
                        disabled={saving}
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
                        <span className="truncate font-medium">{label}</span>
                        <span className="ml-auto text-muted">
                          {rows.length}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="app-button-ghost shrink-0 rounded p-1"
                        aria-label={t("herdr.groups.edit", { name: label })}
                        title={t("herdr.groups.edit", { name: label })}
                        disabled={saving}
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
                {!group?.folded && rows.length > 0 && list()}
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
      )}
      {editing !== null &&
        createPortal(
          <GroupEditor
            groups={groups}
            index={editing}
            projects={projects}
            membership={membership}
            saving={saving}
            save={save}
            close={() => edit(null)}
          />,
          document.body,
        )}
    </>
  );
}

function GroupEditor({
  groups,
  index,
  projects,
  membership,
  saving,
  save,
  close,
}: {
  groups: Group[];
  index: number;
  projects: HerdrWorkspace[];
  membership: Map<string, number>;
  saving: boolean;
  save: (groups: Group[]) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const current = groups[index];
  const [name, setName] = useState(current?.name ?? "");
  const [ids, setIds] = useState(current?.ids ?? []);
  const duplicate =
    name.trim() === t("herdr.groups.other") ||
    groups.some(
      (g) =>
        g !== current && g.name.toLowerCase() === name.trim().toLowerCase(),
    );
  const valid = name.trim() && !duplicate && ids.length;
  return (
    <AppDialog
      title={
        current
          ? t("herdr.groups.edit", { name: current.name })
          : t("herdr.groups.create")
      }
      busy={saving}
      onClose={close}
    >
      <form
        className="space-y-3 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          const next = groups.map((g) => ({
            ...g,
            ids: g.ids.filter((id) => !ids.includes(id)),
          }));
          next[index] = { name: name.trim(), ids, folded: false };
          save(next);
        }}
      >
        <input
          className="app-input w-full"
          data-initial-focus
          maxLength={64}
          aria-label={t("herdr.groups.name")}
          placeholder={t("herdr.groups.name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        {duplicate && (
          <p role="alert" className="text-xs text-danger">
            {t("herdr.groups.duplicate")}
          </p>
        )}
        <p className="text-xs text-muted">{t("herdr.groups.hint")}</p>
        <div className="max-h-[35vh] overflow-y-auto">
          {projects.map(({ workspace_id: id, label, directory }) => {
            const owner = membership.get(id);
            return (
              <label
                key={id}
                className="flex items-center gap-2 rounded p-2 hover:bg-surface-hover"
              >
                <input
                  type="checkbox"
                  checked={ids.includes(id)}
                  onChange={(e) =>
                    setIds(
                      e.target.checked
                        ? [...ids, id]
                        : ids.filter((item) => item !== id),
                    )
                  }
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{label}</span>
                  <span
                    className="block truncate text-xs text-muted"
                    title={directory ?? undefined}
                  >
                    {directory}
                  </span>
                </span>
                {owner !== undefined && owner !== index && (
                  <span className="max-w-[35%] truncate text-xs text-muted">
                    {groups[owner].name}
                  </span>
                )}
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {current && (
            <button
              type="button"
              className="app-button-ghost mr-auto text-danger"
              disabled={saving}
              onClick={() => save(groups.filter((g) => g !== current))}
            >
              {t("herdr.groups.remove")}
            </button>
          )}
          <button
            type="button"
            className="app-button-ghost"
            disabled={saving}
            onClick={close}
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            className="app-button-primary"
            disabled={saving || !valid}
          >
            {t("common.save")}
          </button>
        </div>
      </form>
    </AppDialog>
  );
}
