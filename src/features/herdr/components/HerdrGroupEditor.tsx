import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Search, Star, X } from "lucide-react";
import { ThemedSelect } from "../../../components/ThemedSelect";
import { AppDialog } from "../../../components/AppDialog";
import { cn } from "../../../utils";
import {
  memberFor,
  type ProjectChoice,
  type Catalog,
  type ProjectGroup as Group,
} from "../lib/herdrProjectGroups";

export function GroupEditor({
  groups,
  current,
  catalog,
  preselect,
  saving,
  saveError,
  stale,
  save,
  close,
}: {
  groups: Group[];
  current?: Group;
  catalog: Catalog;
  preselect?: ProjectChoice;
  saving: boolean;
  saveError: boolean;
  stale: boolean;
  save: (groups: Group[]) => void;
  close: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(current?.name ?? "");
  const [description, setDescription] = useState(current?.description ?? "");
  const [members, setMembers] = useState(() => {
    if (current) return current.members;
    if (!preselect) return [];
    const previous = groups
      .flatMap((g) => g.members)
      .find((m) => catalog.resolve(m) === preselect);
    return [previous ? { ...previous, primary: false } : memberFor(preselect)];
  });
  const [query, setQuery] = useState("");
  const filter = query.trim().toLowerCase();
  const duplicate =
    name.trim() === t("herdr.groups.other") ||
    groups.some(
      (g) =>
        g.id !== current?.id &&
        g.name.toLowerCase() === name.trim().toLowerCase(),
    );
  const valid = !!name.trim() && !duplicate && !stale;
  const selected = new Map(
    members.map((m) => [catalog.resolve(m)?.key ?? m.id, m]),
  );
  const owners = new Map(
    groups
      .filter((g) => g.id !== current?.id)
      .flatMap((g) =>
        g.members.map((m) => [catalog.resolve(m)?.key, g] as const),
      ),
  );
  const options = catalog.options.filter(
    (item) =>
      !filter ||
      [item.name, item.binding.path, ...item.spaces.map((s) => s.label)].some(
        (v) => v?.toLowerCase().includes(filter),
      ),
  );
  const remove = (id: string) => setMembers(members.filter((m) => m.id !== id));
  function submit() {
    if (!valid || saving) return;
    const next: Group = {
      id: current?.id ?? crypto.randomUUID(),
      name: name.trim(),
      description: description.trim(),
      members,
      folded: current?.folded ?? false,
    };
    const result = groups.map((g) =>
      g.id === next.id
        ? next
        : {
            ...g,
            members: g.members.filter(
              (m) => !selected.has(catalog.resolve(m)?.key ?? m.id),
            ),
          },
    );
    save(current ? result : [...result, next]);
  }
  return (
    <AppDialog
      title={current ? t("herdr.groups.manage") : t("herdr.groups.create")}
      className="open:flex open:flex-col max-w-xl max-h-[calc(94vh/var(--app-scale))]"
      busy={saving}
      onClose={close}
    >
      <form
        className="flex min-h-0 flex-col gap-3 text-sm"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="min-h-24 space-y-3 overflow-y-auto px-1 pb-1">
          <label className="block space-y-1 text-xs font-medium text-secondary">
            <span>{t("herdr.groups.name")}</span>
            <input
              className="app-input w-full text-sm"
              data-initial-focus
              disabled={saving}
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          {duplicate && (
            <p role="alert" className="text-xs text-danger">
              {t("herdr.groups.duplicate")}
            </p>
          )}
          <label className="block space-y-1 text-xs font-medium text-secondary">
            <span>{t("herdr.groups.description")}</span>
            <textarea
              className="app-input block w-full resize-y text-sm"
              rows={2}
              maxLength={4096}
              value={description}
              disabled={saving}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("herdr.groups.example")}
            />
          </label>
          <div className="flex items-center justify-between gap-2 text-xs text-secondary">
            <span>{t("herdr.groups.projects")}</span>
            <span role="status" className="tabular-nums">
              {t("project.selectedCount", { count: members.length })}
            </span>
          </div>
          <label className="relative block">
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
          <div className="min-h-14 max-h-[calc(37vh/var(--app-scale))] space-y-1 overflow-y-auto rounded-lg border border-border p-1">
            {members
              .filter((m) => !catalog.resolve(m))
              .map((m) => (
                <div key={m.id} className="flex items-center gap-2 p-2 text-xs">
                  <span
                    className="min-w-0 flex-1 truncate"
                    title={m.binding?.path ?? undefined}
                  >
                    {m.name || m.binding?.workspace_id} ·{" "}
                    {t("herdr.groups.unresolved")}
                  </span>
                  <ThemedSelect
                    aria-label={t("herdr.groups.bind")}
                    className="max-w-[50%] text-xs"
                    value=""
                    disabled={saving}
                    onChange={(e) => {
                      const item = catalog.options.find(
                        (item) => item.key === e.target.value,
                      );
                      if (item)
                        setMembers(
                          members.map((member) =>
                            member === m
                              ? {
                                  ...member,
                                  name: m.name || item.name,
                                  binding: item.binding,
                                }
                              : member,
                          ),
                        );
                    }}
                  >
                    <option disabled value="">
                      {t("herdr.groups.bind")}
                    </option>
                    {catalog.options
                      .filter(
                        (item) =>
                          !selected.has(item.key) && !owners.has(item.key),
                      )
                      .map((item) => (
                        <option key={item.key} value={item.key}>
                          {item.name + " · " + (item.binding.path || item.key)}
                        </option>
                      ))}
                  </ThemedSelect>
                  <button
                    type="button"
                    disabled={saving}
                    className="app-button-ghost p-1"
                    aria-label={t("herdr.groups.detach", { name: m.name })}
                    onClick={() => remove(m.id)}
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            {!options.length && (
              <p className="p-3 text-center text-xs text-muted">
                {t("herdr.noMatches")}
              </p>
            )}
            {options.map((item) => {
              const member = selected.get(item.key);
              const owner = owners.get(item.key);
              const primary = t("herdr.groups.makePrimary", {
                name: item.name,
              });
              const path = item.binding.path ?? item.binding.workspace_id ?? "";
              return (
                <div
                  key={item.key}
                  className={cn(
                    "rounded p-2",
                    member ? "bg-surface-active" : "hover:bg-surface-hover",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
                      <input
                        type="checkbox"
                        disabled={saving}
                        checked={!!member}
                        className="size-4 shrink-0 accent-accent"
                        onChange={() => {
                          if (member) remove(member.id);
                          else {
                            const prior = owner?.members.find(
                              (m) => catalog.resolve(m) === item,
                            );
                            setMembers([
                              ...members,
                              prior
                                ? { ...prior, primary: false }
                                : memberFor(item),
                            ]);
                          }
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span title={item.name} className="block truncate">
                          {item.name}
                        </span>
                        <span
                          title={path}
                          className="block truncate text-xs text-muted"
                        >
                          {path}
                        </span>
                      </span>
                      {owner && (
                        <span
                          className="max-w-[32%] truncate text-xs text-secondary"
                          title={owner.name}
                        >
                          {owner.name}
                        </span>
                      )}
                    </label>
                    {member && (
                      <button
                        type="button"
                        disabled={saving}
                        aria-pressed={member.primary}
                        aria-label={primary}
                        title={primary}
                        className={cn(
                          "app-button-ghost flex shrink-0 items-center gap-1 rounded px-2 py-1 text-xs focus-visible:ring-2 focus-visible:ring-accent",
                          member.primary ? "text-accent" : "text-secondary",
                        )}
                        onClick={() =>
                          setMembers(
                            members.map((m) => ({
                              ...m,
                              primary: m.id === member.id && !m.primary,
                            })),
                          )
                        }
                      >
                        <Star
                          size={14}
                          fill={member.primary ? "currentColor" : "none"}
                        />
                        {t("herdr.groups.primary")}
                      </button>
                    )}
                  </div>
                  {member && (
                    <div className="ml-6 mt-1.5">
                      <input
                        className="app-input w-full text-xs"
                        maxLength={1024}
                        disabled={saving}
                        aria-label={t("herdr.groups.role", { name: item.name })}
                        value={member.description}
                        placeholder={t("herdr.groups.roleHint")}
                        onChange={(e) =>
                          setMembers(
                            members.map((m) =>
                              m === member
                                ? { ...m, description: e.target.value }
                                : m,
                            ),
                          )
                        }
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        {stale || saveError ? (
          <p role="alert" className="text-xs text-danger">
            {t(stale ? "herdr.groups.stale" : "herdr.groups.error")}
          </p>
        ) : (
          <p className="text-xs text-secondary">{t("herdr.groups.hint")}</p>
        )}
        <div className="flex justify-end gap-2">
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
