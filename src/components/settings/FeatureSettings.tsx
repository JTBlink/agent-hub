import { useRef, useState, type RefObject } from "react";
import { Lock, PanelLeft, RotateCcw, Search, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { activityEntry } from "../../app/product/activityEntries";
import {
  canConfigureSidebarEntry,
  resetSidebarChoices,
  setSidebarChoice,
  useSidebarPreferences,
  type SidebarChoice,
} from "../../app/product/sidebarPreferences";
import { ActivityBarIcon } from "../ActivityBarIcon";
import { ThemedSelect } from "../ThemedSelect";
import "./feature-settings.css";

const choices: readonly SidebarChoice[] = ["default", "show", "hide"];
const filters = ["all", "sidebar", "experiments", "changed"] as const;
type Filter = (typeof filters)[number];

function SidebarPreview({
  primary,
  bottom,
}: {
  primary: string[];
  bottom: string[];
}) {
  const { t } = useTranslation();
  return (
    <aside
      className="feature-settings-preview app-panel-muted"
      aria-labelledby="feature-preview-title"
    >
      <h3
        id="feature-preview-title"
        className="flex items-center gap-2 border-b border-border-subtle px-3 py-2 text-sm font-semibold"
      >
        <PanelLeft size={16} aria-hidden="true" />
        {t("featureSettings.preview")}
      </h3>
      {[primary, bottom].map((items, index) => (
        <ul key={index} className="feature-settings-preview-list px-2 py-1.5">
          {items.map((id) => {
            const entry = activityEntry(id);
            if (!entry) return null;
            const name = t(entry.label);
            return (
              <li
                key={id}
                title={name}
                className="flex min-h-7 items-center gap-2 px-1.5 text-xs text-secondary"
              >
                <span
                  className="flex size-4 shrink-0 items-center justify-center text-muted"
                  aria-hidden="true"
                >
                  <ActivityBarIcon name={entry.icon} className="size-4" />
                </span>
                <span className="feature-settings-preview-label">{name}</span>
              </li>
            );
          })}
        </ul>
      ))}
    </aside>
  );
}

interface SidebarEntry {
  id: string;
  name: string;
  description: string;
}

function FeatureSettingsToolbar({
  input,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  changed,
}: {
  input: RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (query: string) => void;
  filter: Filter;
  onFilterChange: (filter: Filter) => void;
  changed: number;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="relative flex items-center">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 text-muted"
          aria-hidden="true"
        />
        <input
          ref={input}
          type="search"
          className="feature-settings-search app-input h-9 w-full pl-9 pr-9"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          aria-label={t("featureSettings.search")}
          placeholder={t("featureSettings.search")}
        />
        {query && (
          <button
            type="button"
            className="app-button-ghost absolute right-1"
            aria-label={t("featureSettings.clear")}
            onClick={() => {
              onQueryChange("");
              input.current?.focus();
            }}
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        className="mt-2 flex flex-wrap gap-x-4 gap-y-1 border-b border-border-subtle"
        role="group"
        aria-label={t("featureSettings.filter")}
      >
        {filters.map((key) => (
          <button
            type="button"
            key={key}
            aria-pressed={key === filter}
            onClick={() => onFilterChange(key)}
            className="border-b-2 border-transparent px-1 py-1.5 text-xs font-medium text-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent aria-pressed:border-accent aria-pressed:text-accent-light"
          >
            {key === "changed"
              ? t("featureSettings.changedCount", { count: changed })
              : t(`featureSettings.${key}`)}
          </button>
        ))}
      </div>
    </>
  );
}

function SidebarEntryList({
  entries,
  overrides,
  onSelect,
}: {
  entries: SidebarEntry[];
  overrides: ReadonlyMap<string, SidebarChoice>;
  onSelect: (id: string, choice: SidebarChoice) => void;
}) {
  const { t } = useTranslation();
  return (
    <section className="mt-4" aria-labelledby="feature-sidebar-title">
      <h3 id="feature-sidebar-title" className="font-semibold">
        {t("featureSettings.sidebar")}
      </h3>
      <p className="mb-2 mt-1 text-xs leading-5 text-muted">
        {t("featureSettings.sidebarDescription")}
      </p>
      <ul className="app-panel">
        {entries.map(({ id, name, description }) => (
          <li
            key={id}
            className="feature-settings-row border-border-subtle"
            data-changed={overrides.has(id)}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h4 className="font-medium">{name}</h4>
                {overrides.has(id) && (
                  <span className="text-xs text-accent-light">
                    {t("featureSettings.modified")}
                  </span>
                )}
              </div>
              {description && (
                <p className="mt-0.5 text-xs leading-5 text-secondary">
                  {description}
                </p>
              )}
              <code className="block break-all text-xs leading-5 text-muted">
                #sidebar-{id}
              </code>
            </div>
            <ThemedSelect
              className="w-full"
              value={overrides.get(id) ?? "default"}
              aria-label={t("featureSettings.entryLabel", { name })}
              onChange={(event) => {
                const choice = choices.find(
                  (value) => value === event.target.value,
                );
                if (choice) onSelect(id, choice);
              }}
            >
              {choices.map((choice) => (
                <option key={choice} value={choice}>
                  {t(`featureSettings.${choice}`)}
                </option>
              ))}
            </ThemedSelect>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Experiments({ description }: { description: string }) {
  const { t } = useTranslation();
  return (
    <section className="mt-4" aria-labelledby="feature-experiments-title">
      <h3 id="feature-experiments-title" className="mb-2 font-semibold">
        {t("featureSettings.experiments")}
      </h3>
      <div className="app-panel feature-settings-row">
        <div>
          <h4 className="font-medium">AI Native</h4>
          <p className="mt-0.5 text-xs leading-5 text-secondary">
            {description}
          </p>
          <code className="text-xs leading-5 text-muted">#ai-native</code>
        </div>
        <span className="flex items-center gap-1.5 py-1 text-xs text-muted">
          <Lock size={14} className="shrink-0" aria-hidden="true" />
          {t("featureSettings.unavailable")}
        </span>
      </div>
    </section>
  );
}

export function FeatureSettings() {
  const { t } = useTranslation();
  const { sidebar, overrides, visiblePrimary, visibleBottom } =
    useSidebarPreferences();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [feedback, setFeedback] = useState<
    "saved" | "reset" | "saveFailed" | null
  >(null);
  const input = useRef<HTMLInputElement>(null);
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (...parts: string[]) => {
    const text = parts.join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  };
  const available = [...sidebar.primary, ...sidebar.bottom].flatMap((id) => {
    if (!canConfigureSidebarEntry(id)) return [];
    const entry = activityEntry(id);
    return entry
      ? [
          {
            id,
            name: t(entry.label),
            description: t(`featureSettings.entries.${id}`, {
              defaultValue: "",
            }),
          },
        ]
      : [];
  });
  const changed = available.filter(({ id }) => overrides.has(id)).length;
  const entries =
    filter === "experiments"
      ? []
      : available.filter(
          ({ id, name, description }) =>
            (filter !== "changed" || overrides.has(id)) &&
            matches(name, `#sidebar-${id}`, description),
        );
  const experimentDescription = t("featureSettings.aiNativeDescription");
  const showExperiment =
    (filter === "all" || filter === "experiments") &&
    matches("AI Native", "#ai-native", experimentDescription);

  function save(change: () => void, result: "saved" | "reset") {
    try {
      change();
      setFeedback(result);
      if (result === "reset") input.current?.focus();
    } catch {
      setFeedback("saveFailed");
    }
  }

  return (
    <section
      className="feature-settings"
      aria-labelledby="feature-settings-title"
    >
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="feature-settings-title" className="text-xl font-semibold">
            {t("settings.tabs.features")}
          </h2>
          <p className="mt-1 text-sm leading-6 text-secondary">
            {t("featureSettings.description")}
          </p>
          <code className="mt-1 inline-block rounded border border-border-subtle bg-bg-secondary px-1.5 py-0.5 text-xs text-muted">
            agent-hub://flags
          </code>
        </div>
        <button
          type="button"
          className="app-button-secondary min-h-8 focus-visible:ring-2 focus-visible:ring-accent"
          disabled={overrides.size === 0}
          onClick={() => save(resetSidebarChoices, "reset")}
        >
          <RotateCcw size={14} aria-hidden="true" />
          {t("featureSettings.resetAll")}
        </button>
      </header>
      <div className="feature-settings-grid">
        <div className="min-w-0">
          <FeatureSettingsToolbar
            input={input}
            query={query}
            onQueryChange={setQuery}
            filter={filter}
            onFilterChange={setFilter}
            changed={changed}
          />
          {feedback === "saveFailed" ? (
            <p className="mt-2 text-xs text-danger" role="alert">
              {t("featureSettings.saveFailed")}
            </p>
          ) : (
            <p className="sr-only" role="status">
              {feedback ? t(`featureSettings.${feedback}`) : ""}
            </p>
          )}
          {!!entries.length && (
            <SidebarEntryList
              entries={entries}
              overrides={overrides}
              onSelect={(id, choice) => {
                save(() => setSidebarChoice(id, choice), "saved");
                if (filter === "changed" && choice === "default")
                  input.current?.focus();
              }}
            />
          )}
          {showExperiment && (
            <Experiments description={experimentDescription} />
          )}
          {!entries.length && !showExperiment && (
            <div className="app-panel mt-3 p-4 text-center">
              <p className="text-sm text-secondary">
                {t(
                  filter === "changed" && !terms.length
                    ? "featureSettings.noChanges"
                    : "featureSettings.noResults",
                )}
              </p>
              <button
                type="button"
                className="app-button-ghost mt-1"
                onClick={() => {
                  setQuery("");
                  setFilter("all");
                  input.current?.focus();
                }}
              >
                {t("featureSettings.showAll")}
              </button>
            </div>
          )}
        </div>
        <SidebarPreview primary={visiblePrimary} bottom={visibleBottom} />
      </div>
    </section>
  );
}
