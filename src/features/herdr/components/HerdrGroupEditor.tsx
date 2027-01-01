import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Search } from "lucide-react";
import { AppDialog } from "../../../components/AppDialog";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import type { ProjectGroup as Group } from "../lib/herdrProjectGroups";

export function GroupEditor({
  groups,
  index,
  projects,
  membership,
  saving,
  saveError,
  save,
  close,
}: {
  groups: Group[];
  index: number;
  projects: HerdrWorkspace[];
  membership: Map<string, number>;
  saving: boolean;
  saveError: boolean;
  save: (groups: Group[]) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const current = groups[index];
  const [name, setName] = useState(current?.name ?? "");
  const [ids, setIds] = useState(current?.ids ?? []);
  const [query, setQuery] = useState("");
  const filter = query.trim().toLowerCase();
  const visible = projects.filter(
    ({ label, directory }) =>
      !filter ||
      label.toLowerCase().includes(filter) ||
      directory?.toLowerCase().includes(filter),
  );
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
      className="open:flex open:flex-col"
      busy={saving}
      onClose={close}
    >
      <form
        className="flex min-h-0 flex-col gap-3 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (saving || !valid) return;
          const next = groups.map((g) => ({
            ...g,
            ids: g.ids.filter((id) => !ids.includes(id)),
          }));
          next[index] = { name: name.trim(), ids, folded: false };
          save(next);
        }}
      >
        <label className="space-y-1 text-xs font-medium text-secondary">
          <span>{t("herdr.groups.name")}</span>
          <input
            disabled={saving}
            className="app-input w-full text-sm"
            data-initial-focus
            maxLength={64}
            aria-label={t("herdr.groups.name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        {duplicate && (
          <p role="alert" className="text-xs text-danger">
            {t("herdr.groups.duplicate")}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 text-xs text-secondary">
          <span>{t("herdr.groups.projects")}</span>
          <span role="status" className="shrink-0 tabular-nums">
            {t("project.selectedCount", { count: ids.length })}
          </span>
        </div>
        <label className="relative">
          <Search
            size={14}
            className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            className="app-input w-full pl-8"
            aria-label={t("sidebar.searchProjects")}
            placeholder={t("sidebar.searchProjects")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="min-h-14 max-h-[calc(35vh/var(--app-scale))] overflow-y-auto rounded-lg border border-border p-1">
          {!visible.length && (
            <p role="status" className="p-3 text-center text-xs text-muted">
              {t("herdr.noMatches")}
            </p>
          )}
          {visible.map(({ workspace_id: id, label, directory }) => {
            const owner = membership.get(id);
            return (
              <label
                key={id}
                className="flex cursor-pointer items-center gap-2 rounded p-2 hover:bg-surface-hover has-[:checked]:bg-surface-active"
              >
                <input
                  type="checkbox"
                  disabled={saving}
                  className="size-4 shrink-0 accent-accent"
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
                  <span title={label} className="block truncate">
                    {label}
                  </span>
                  <span
                    className="block truncate text-xs text-muted"
                    title={directory ?? undefined}
                  >
                    {directory}
                  </span>
                </span>
                {owner !== undefined && owner !== index && (
                  <span
                    title={groups[owner].name}
                    className="max-w-[35%] truncate text-xs text-muted"
                  >
                    {groups[owner].name}
                  </span>
                )}
              </label>
            );
          })}
        </div>
        {saveError ? (
          <p role="alert" className="text-xs text-danger">
            {t("herdr.groups.error")}
          </p>
        ) : (
          <p className="text-xs text-secondary">{t("herdr.groups.hint")}</p>
        )}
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
            {t(current ? "common.save" : "common.create")}
          </button>
        </div>
      </form>
    </AppDialog>
  );
}
