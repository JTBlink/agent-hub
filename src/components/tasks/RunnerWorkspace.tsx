import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Server } from "lucide-react";
import type { Project, TaskBinding } from "../../lib/tauri";
import { ThemedSelect } from "../ThemedSelect";
import { ToggleSwitch } from "../ToggleSwitch";
import { RunnerDetails } from "./RunnerDetails";
import { RunnerTable } from "./RunnerTable";
import { RunnerCategories, type RunnerCategory } from "./RunnerCategories";
import {
  getRunnerConnectionStates,
  matchesRunnerFilter,
  type RunnerFilter,
  runnerReference,
  runnerStateLabel,
} from "./runnerStatus";
import {
  TaskScopeToolbar,
  type TaskScopeToolbarProps,
} from "./TaskScopeToolbar";
import {
  useRepositoryRunners,
  type VisibleRunner,
} from "./useRepositoryRunners";

export function RunnerWorkspace({
  bindings,
  projects,
  title,
  discovering,
  notice,
  refreshKey,
  scopeKey,
  toolbar,
  onConnect,
}: {
  bindings: TaskBinding[];
  projects: Project[];
  title: ReactNode;
  discovering: boolean;
  notice?: ReactNode;
  refreshKey: number;
  scopeKey: string;
  toolbar: Omit<
    TaskScopeToolbarProps,
    "identities" | "leading" | "loading" | "children"
  >;
  onConnect: () => void;
}) {
  const { t, i18n } = useTranslation();
  const relativeTime = new Intl.RelativeTimeFormat(i18n?.language, {
    numeric: "auto",
  });
  const detailsId = useId();
  const detailsTrigger = useRef<HTMLButtonElement | null>(null);
  const closeDetails = () => {
    setSelection(null);
    if (detailsTrigger.current?.isConnected) detailsTrigger.current.focus();
  };
  const [category, setCategory] = useState<RunnerCategory | null>(null);
  const [status, setStatus] = useState<RunnerFilter>("all");
  const [query, setQuery] = useState("");
  const [os, setOs] = useState("all");
  const [tag, setTag] = useState<string | null>(null);
  const [selection, setSelection] = useState<{
    scopeKey: string;
    itemKey: string;
  } | null>(null);
  const [auto, setAuto] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(0);
  const {
    items: inventory,
    sources,
    loading,
    updatedAt,
  } = useRepositoryRunners(
    bindings,
    refreshKey + autoRefresh,
    scopeKey,
    discovering,
  );
  useEffect(() => {
    if (!auto || loading || discovering || !bindings.length) return;
    const timer = window.setTimeout(
      () => setAutoRefresh((value) => value + 1),
      30_000,
    );
    return () => window.clearTimeout(timer);
  }, [auto, loading, discovering, bindings.length, autoRefresh, refreshKey]);
  const selected =
    selection?.scopeKey === scopeKey
      ? inventory.find((item) => item.key === selection.itemKey)
      : null;
  if (selection && !selected) setSelection(null);
  const hasGitLab = bindings.some(({ provider }) => provider === "gitlab");
  const showAssignable = sources.some(({ inventory }) =>
    Array.isArray(inventory?.assignable),
  );
  const defaultCategory = hasGitLab ? "assigned" : "all";
  const activeCategory =
    (hasGitLab && (category !== "assignable" || showAssignable)
      ? category
      : null) ?? defaultCategory;
  const inCategory = (item: VisibleRunner, value: RunnerCategory) => {
    if (value === "assignable") return item.assignable;
    if (item.assignable) return false;
    if (value === "all") return true;
    return (
      item.bindings[0].provider === "gitlab" &&
      item.runner.scope === (value === "assigned" ? "project" : value)
    );
  };
  const items = inventory.filter((item) => inCategory(item, activeCategory));
  const osChoices = [
    ...new Set(items.flatMap(({ runner }) => (runner.os ? [runner.os] : []))),
    ...(os !== "all" && os !== "unknown" ? [os] : []),
  ]
    .filter((value, index, all) => all.indexOf(value) === index)
    .sort();
  const connectionStates = getRunnerConnectionStates(
    items.map(({ runner }) => runner.state),
    status,
  );
  const filters: RunnerFilter[] = [
    "all",
    ...connectionStates.map((state): RunnerFilter => `state:${state}`),
    "paused",
  ];
  const normalized = query.trim().toLowerCase();
  const availableTags = new Set(
    items.flatMap(({ runner }) => runner.labels ?? []),
  );
  const tagChoices = [
    ...new Set([...availableTags, ...(tag === null ? [] : [tag])]),
  ].sort((left, right) => left.localeCompare(right));
  const visible = items
    .filter((item) => {
      const {
        runner,
        bindings: [source],
      } = item;
      return (
        matchesRunnerFilter(item.runner, status) &&
        (tag === null || runner.labels?.includes(tag)) &&
        (os === "all" ||
          runner.os === os ||
          (os === "unknown" && runner.os === null)) &&
        [
          runner.name,
          source.host,
          String(runner.id),
          runnerReference(runner),
          runner.created_by ?? "",
          ...(runner.labels ?? []),
        ].some((value) => value.toLowerCase().includes(normalized))
      );
    })
    .sort(
      (left, right) =>
        connectionStates.indexOf(left.runner.state) -
        connectionStates.indexOf(right.runner.state),
    );
  const names = (item: VisibleRunner) => [
    ...new Set(
      item.bindings.map(
        (binding) =>
          projects.find((project) => project.id === binding.project_id)?.name ??
          binding.repository,
      ),
    ),
  ];
  const failures = sources.filter((source) => source.error);
  const unknown = t("runners.unknown");
  return (
    <>
      <TaskScopeToolbar
        {...toolbar}
        leading={title}
        loading={discovering || loading}
        identities={[
          ...new Set(
            sources.flatMap(({ inventory, binding }) =>
              inventory?.identity
                ? [`${binding.host} · ${inventory.identity}`]
                : [],
            ),
          ),
        ]}
      />
      {notice}
      {failures.map(({ binding, error }) => (
        <p key={binding.id} role="alert" className="mb-2 text-xs text-warning">
          {binding.host}/{binding.repository} ·{" "}
          {t(`tasks.errors.${error?.kind}`, {
            defaultValue: t("common.error"),
          })}{" "}
          · {error?.message}
        </p>
      ))}
      {sources.some((source) => source.inventory?.limited) && (
        <p role="status" className="mb-2 text-xs text-warning">
          {t("runners.limited")}
        </p>
      )}
      {!discovering && !bindings.length ? (
        <div className="app-panel flex flex-col items-center gap-3 px-4 py-12 text-center text-sm">
          <Server aria-hidden="true" className="text-muted" />
          <p>
            {t(
              toolbar.provider === "all"
                ? "tasks.notConnected"
                : "runners.platformEmpty",
            )}
          </p>
          <button
            type="button"
            className="app-button-secondary"
            onClick={() =>
              toolbar.provider === "all"
                ? onConnect()
                : toolbar.onProvider("all")
            }
          >
            {t(
              toolbar.provider === "all"
                ? "tasks.connections"
                : "tasks.allProviders",
            )}
          </button>
        </div>
      ) : (
        <>
          <RunnerCategories
            showCategories={hasGitLab}
            value={activeCategory}
            showAssignable={showAssignable}
            count={(value) =>
              inventory.filter((item) => inCategory(item, value)).length
            }
            projects={sources
              .filter(({ inventory }) => inventory?.can_create_runner)
              .map(({ binding }) => binding)}
            onChange={(value) => {
              setCategory(value);
              setSelection(null);
              setStatus("all");
              setOs("all");
              setTag(null);
            }}
            onCreated={() => setAutoRefresh((value) => value + 1)}
          >
            <ThemedSelect
              className="h-7 w-36 gap-2 py-0 text-xs"
              aria-label={t("runners.status")}
              value={status}
              onChange={(event) => {
                const next = filters.find(
                  (filter) => filter === event.target.value,
                );
                if (next) setStatus(next);
              }}
            >
              {filters.map((state) => {
                const label =
                  state === "all" || state === "paused"
                    ? t(`runners.${state}`)
                    : runnerStateLabel(state.slice("state:".length), t);
                const count = items.filter((item) =>
                  matchesRunnerFilter(item.runner, state),
                ).length;
                return (
                  <option
                    key={state}
                    value={state}
                  >{`${label} (${count})`}</option>
                );
              })}
            </ThemedSelect>
            {tagChoices.length > 0 && (
              <ThemedSelect
                className="h-7 max-w-48 gap-2 py-0 text-xs"
                aria-label={t("runners.labels")}
                fitContent
                singleLineOptions
                value={tag === null ? "all" : `tag:${tag}`}
                onChange={(event) => {
                  const value = event.target.value;
                  setTag(value === "all" ? null : value.slice("tag:".length));
                }}
              >
                <option value="all">{t("runners.allTags")}</option>
                {tagChoices.map((value) => (
                  <option key={value} value={`tag:${value}`}>
                    {value}
                  </option>
                ))}
              </ThemedSelect>
            )}
            <ThemedSelect
              className="h-7 gap-2 py-0 text-xs"
              aria-label={t("runners.os")}
              value={os}
              onChange={(event) => setOs(event.target.value)}
            >
              <option value="all">{t("runners.allSystems")}</option>
              {osChoices.map((value) => (
                <option key={value}>{value}</option>
              ))}
              <option value="unknown">{unknown}</option>
            </ThemedSelect>
            <input
              className="app-input h-7 min-w-36 flex-1 text-xs"
              aria-label={t("runners.search")}
              placeholder={t("runners.search")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </RunnerCategories>
          <div
            className="flex min-h-0 flex-1 gap-3"
            onKeyDown={(event) => {
              if (
                selected &&
                event.key === "Escape" &&
                !(
                  event.target instanceof Element &&
                  event.target.closest("dialog[open]")
                )
              ) {
                event.preventDefault();
                closeDetails();
              }
            }}
          >
            <div className="flex min-w-0 flex-1 flex-col">
              <div
                className="app-panel min-h-0 overflow-auto"
                aria-busy={discovering || loading}
              >
                <RunnerTable
                  items={items}
                  visible={visible}
                  selectedKey={selected?.key}
                  detailsId={detailsId}
                  tag={tag}
                  relativeTime={relativeTime}
                  projectNames={names}
                  onTag={setTag}
                  onManaged={(item, deleted) => {
                    if (deleted && selected?.key === item.key) closeDetails();
                    setAutoRefresh((value) => value + 1);
                  }}
                  onSelect={(item, trigger) => {
                    detailsTrigger.current = trigger;
                    setSelection({ scopeKey, itemKey: item.key });
                  }}
                />
                {!visible.length &&
                  !loading &&
                  !discovering &&
                  (!failures.length ||
                    items.length > 0 ||
                    sources.some((source) => source.inventory)) && (
                    <div className="space-y-3 p-8 text-center text-sm text-muted">
                      <p>
                        {t(
                          items.length
                            ? "runners.noMatch"
                            : failures.length
                              ? "runners.partialEmpty"
                              : "runners.empty",
                        )}
                      </p>
                      {items.length > 0 && (
                        <button
                          type="button"
                          className="app-button-secondary"
                          onClick={() => {
                            setQuery("");
                            setOs("all");
                            setTag(null);
                            setStatus("all");
                          }}
                        >
                          {t("tasks.clearFilters")}
                        </button>
                      )}
                    </div>
                  )}
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-3 pt-2 text-xs text-muted">
                {updatedAt && (
                  <span>
                    {t("runners.updated", {
                      time: updatedAt.toLocaleTimeString(),
                    })}
                  </span>
                )}
                <span className="inline-flex items-center gap-2">
                  <ToggleSwitch
                    checked={auto}
                    onChange={() => setAuto((value) => !value)}
                    title={t("runners.autoRefresh")}
                  />
                  {t("runners.autoRefresh")}
                </span>
              </div>
            </div>
            {selected && (
              <RunnerDetails
                key={selected.key}
                id={detailsId}
                item={selected}
                projects={selected.assignable ? [] : names(selected)}
                onClose={closeDetails}
                onInventoryChanged={() => setAutoRefresh((value) => value + 1)}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}
