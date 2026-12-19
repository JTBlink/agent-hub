import { ChevronDown, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import { repositoryChoices, type RepositoryChoices } from "./api";
import { repositoryKey, sameScope, type RepositoryScope } from "./report";

type PickerProps = {
  scope: RepositoryScope;
  onApply: (next: RepositoryScope) => Promise<boolean>;
};

export function ScanRepositoryPicker({
  scope,
  label,
  disabled,
  onApply,
}: PickerProps & { label: string; disabled: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="app-button-ghost ml-auto h-8 min-w-0 max-w-full gap-1.5 px-1 text-xs"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t("contributions.configureScan")}
        title={t("contributions.configureScan")}
        disabled={disabled}
        onClick={() => setOpen(true)}
      >
        <span className="shrink-0 text-muted">
          {t("contributions.repositoryScope")}
        </span>
        <span className="truncate">{label}</span>
        <ChevronDown className="shrink-0" size={13} aria-hidden="true" />
      </button>
      {open && (
        <ScanDialog
          scope={scope}
          onApply={onApply}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}

type Tab = "all" | "members" | "others" | "selected";

function ScanDialog({
  scope,
  onApply,
  close,
}: PickerProps & { close: () => void }) {
  const { t } = useTranslation();
  const [lists, setLists] = useState<RepositoryChoices[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, retry] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [draft, setDraft] = useState(scope);
  const [tab, setTab] = useState<Tab>("all");
  const [query, setQuery] = useState("");
  useEffect(() => {
    let live = true;
    repositoryChoices("gitlab").then(
      (result) => {
        if (live) setLists(result);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const rows = useMemo(
    () =>
      (lists ?? []).flatMap(({ host, members, others }) =>
        [...members, ...others].map(({ id, name, description }, index) => ({
          description: description?.trim(),
          key: repositoryKey(host, id),
          host,
          name,
          member: index < members.length,
        })),
      ),
    [lists],
  );
  const members = rows.filter((row) => row.member);
  const selected = new Set(
    draft === "member" ? members.map((row) => row.key) : draft.selected,
  );
  const available = new Set(rows.map((row) => row.key));
  const missing = lists
    ? [...selected].filter((key) => !available.has(key))
    : [];
  const search = query.trim().toLowerCase();
  const visible = rows.filter((row) => {
    if (tab === "selected" && !selected.has(row.key)) return false;
    if (tab === "members" && !row.member) return false;
    if (tab === "others" && row.member) return false;
    return (row.host + "/" + row.name + " " + (row.description ?? ""))
      .toLowerCase()
      .includes(search);
  });
  const change = (keys: string[], checked: boolean) => {
    const next = new Set(selected);
    for (const key of keys) {
      if (checked) next.add(key);
      else next.delete(key);
    }
    setDraft({ selected: [...next].sort() });
  };
  const allChecked =
    visible.length > 0 && visible.every((row) => selected.has(row.key));
  const count = t("contributions.selectedCount", { count: selected.size });
  const apply = async () => {
    if (saving) return;
    setSaving(true);
    setSaveFailed(false);
    if (await onApply(draft)) close();
    else {
      setSaveFailed(true);
      setSaving(false);
    }
  };
  return (
    <AppDialog
      title={t("contributions.configureScan")}
      busy={saving}
      onClose={close}
      className="max-w-2xl open:flex open:flex-col"
    >
      <div
        inert={saving}
        className="flex min-h-0 min-w-0 flex-col gap-3 text-xs"
      >
        <p className="text-secondary">{t("contributions.scanHint")}</p>
        <label className="app-input flex h-9 shrink-0 items-center gap-2 px-3 focus-within:border-accent">
          <Search size={15} className="text-muted" aria-hidden="true" />
          <input
            type="search"
            data-initial-focus
            className="min-w-0 flex-1 bg-transparent outline-none"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t("contributions.searchScan")}
            placeholder={t("contributions.searchScan")}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 [&_[role=radiogroup]]:flex-wrap [&_[role=radiogroup]]:shrink">
          <SingleChoiceGroup<Tab>
            label={t("contributions.repositoryScope")}
            value={tab}
            onChange={setTab}
            options={[
              {
                value: "all",
                label: t("contributions.allCount", { count: rows.length }),
              },
              {
                value: "members",
                label: t("contributions.joinedCount", {
                  count: members.length,
                }),
              },
              {
                value: "others",
                label: t("contributions.otherCount", {
                  count: rows.length - members.length,
                }),
              },
              { value: "selected", label: count },
            ]}
          />
          <button
            type="button"
            className="app-button-ghost text-xs"
            disabled={!visible.length}
            onClick={() =>
              change(
                visible.map((row) => row.key),
                !allChecked,
              )
            }
          >
            {t(
              allChecked
                ? "contributions.uncheckResults"
                : "contributions.checkResults",
            )}
          </button>
        </div>
        <div className="h-[min(40vh,340px)] min-h-20 divide-y divide-border-subtle overflow-y-auto rounded-lg border border-border-subtle">
          {visible.map((row) => (
            <label
              key={row.key}
              className="flex min-h-11 cursor-pointer items-center gap-3 px-3 hover:bg-surface-hover focus-within:bg-surface-hover"
            >
              <input
                type="checkbox"
                className="shrink-0 accent-accent"
                aria-label={row.host + "/" + row.name}
                checked={selected.has(row.key)}
                onChange={(e) => change([row.key], e.target.checked)}
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium" title={row.name}>
                  {row.name}
                </span>
                {(lists?.length ?? 0) > 1 && (
                  <span className="block truncate text-muted">{row.host}</span>
                )}
                {row.description && (
                  <span
                    className="block truncate text-muted"
                    title={row.description}
                  >
                    {row.description}
                  </span>
                )}
              </span>
              <span className={row.member ? "text-accent-light" : "text-muted"}>
                {t(
                  row.member
                    ? "contributions.joined"
                    : "contributions.otherVisible",
                )}
              </span>
            </label>
          ))}
          {!visible.length && (
            <p
              role="status"
              className="grid h-full place-items-center p-3 text-muted"
            >
              {failed
                ? t("common.error")
                : lists
                  ? t("contributions.emptyRows")
                  : t("common.loading")}
            </p>
          )}
        </div>
        {missing.length > 0 && (
          <div className="flex items-center justify-between gap-2 text-warning">
            <span title={missing.join(", ")}>
              {t("contributions.missingSelected", { count: missing.length })}
            </span>
            <button
              type="button"
              className="app-button-ghost"
              onClick={() => change(missing, false)}
            >
              {t("contributions.removeMissing")}
            </button>
          </div>
        )}
        {lists
          ?.filter((list) => list.failure)
          .map((list) => (
            <p key={list.host} className="truncate text-warning">
              {list.host} · {t("contributions.discoveryFailed")}
            </p>
          ))}
        {saveFailed && (
          <p role="alert" className="text-warning">
            {t("contributions.scanSaveFailed")}
          </p>
        )}
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <span className="mr-auto font-medium tabular-nums" role="status">
            {draft === "member" ? t("contributions.memberScope") : count}
          </span>
          {(failed || lists?.some((list) => list.failure)) && (
            <button
              className="app-button-ghost"
              type="button"
              onClick={() => {
                setLists(undefined);
                setFailed(false);
                retry(attempt + 1);
              }}
            >
              {t("common.retry")}
            </button>
          )}
          <button
            type="button"
            className="app-button-ghost"
            disabled={draft === "member"}
            onClick={() => setDraft("member")}
          >
            {t("contributions.restoreMembers")}
          </button>
          <button
            type="button"
            className="app-button-secondary"
            onClick={close}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="app-button-primary"
            disabled={
              saving ||
              sameScope(scope, draft) ||
              (draft !== "member" && !selected.size)
            }
            onClick={() => void apply()}
          >
            {t("contributions.saveScan")}
          </button>
        </div>
      </div>
    </AppDialog>
  );
}
