import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  GripVertical,
  Layers2,
  Plus,
  Search,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { isToolbarLaunch, type ToolbarEntry } from "../../lib/terminalToolbar";
import { cn } from "../../utils";
import { ThemedSelect } from "../ThemedSelect";
import { ToggleSwitch } from "../ToggleSwitch";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";

const newCommand: ToolbarEntry = {
  id: "",
  action: "command",
  label: "",
  icon: "terminal",
  command: "",
  visible: true,
};

export function TerminalToolbarList({
  entries,
  choices,
  selected,
  query,
  full,
  label,
  detail,
  onQuery,
  onSelect,
  onAdd,
  inherited = [],
  onOverride,
  canReorder = () => true,
  onMove,
  onToggle,
}: {
  entries: ToolbarEntry[];
  choices: ToolbarEntry[];
  selected?: string;
  query: string;
  full: boolean;
  label: (entry: ToolbarEntry) => string;
  detail: (entry: ToolbarEntry) => {
    subtitle: string;
    schemeName?: string;
    scopeLabel: string;
    overridden?: boolean;
  };
  onQuery: (query: string) => void;
  onSelect: (id: string) => void;
  onAdd: (entry: ToolbarEntry) => void;
  inherited?: ToolbarEntry[];
  onOverride?: (entry: ToolbarEntry) => void;
  canReorder?: (entry: ToolbarEntry) => boolean;
  onMove: (from: string, to: string) => void;
  onToggle: (entry: ToolbarEntry) => void;
}) {
  const { t } = useTranslation();
  const [dragging, setDragging] = useState<ToolbarEntry>();
  const [dropTarget, setDropTarget] = useState<string>();
  const selectedRow = useRef<HTMLLIElement>(null);
  const availableChoices = choices.filter(
    (choice) =>
      choice.agent || !entries.some(({ action }) => action === choice.action),
  );
  const overrideChoices = inherited.filter(
    (candidate) => !entries.some(({ id }) => id === candidate.id),
  );
  const term = query.trim().toLocaleLowerCase();
  const visible = term
    ? entries.filter((entry) => {
        const { subtitle, schemeName } = detail(entry);
        return [entry.id, label(entry), subtitle, schemeName]
          .join(" ")
          .toLocaleLowerCase()
          .includes(term);
      })
    : entries;
  const entry = visible.find(({ id }) => id === selected);
  const group =
    entry && canReorder(entry)
      ? visible.filter(
          (item) =>
            canReorder(item) &&
            isToolbarLaunch(item) === isToolbarLaunch(entry),
        )
      : [];
  const index = group.findIndex(({ id }) => id === selected);
  useLayoutEffect(() => {
    selectedRow.current?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  }, [selected]);

  return (
    <section
      className="flex h-full min-h-0 min-w-0 flex-col bg-bg-secondary"
      aria-label={t("terminalToolbar.entries")}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-3 pb-2 pt-3 sm:px-4">
        <h3 className="min-w-0 text-sm font-semibold">
          {t("terminalToolbar.entries")}
        </h3>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {onOverride && (
            <ThemedSelect
              aria-label={t("terminalToolbar.addOverride")}
              title={t(
                full
                  ? "terminalToolbar.limit"
                  : overrideChoices.length
                    ? "terminalToolbar.addOverride"
                    : "terminalToolbar.noOverridesAvailable",
              )}
              value=""
              disabled={full || !overrideChoices.length}
              fitContent
              singleLineOptions
              leadingIcon={<Layers2 size={15} aria-hidden="true" />}
              className="min-h-9 gap-1.5 px-2.5 text-xs font-medium"
              onChange={(event) => {
                const original = overrideChoices.find(
                  ({ id }) => id === event.target.value,
                );
                if (original) onOverride(original);
              }}
            >
              <option value="" hidden>
                {t("terminalToolbar.addOverride")}
              </option>
              {overrideChoices.map((original) => (
                <option key={original.id} value={original.id}>
                  {overrideChoices.some(
                    (other) =>
                      other.id !== original.id &&
                      label(other) === label(original),
                  )
                    ? t("terminalToolbar.overrideEntry", {
                        name: label(original),
                        id: original.id,
                      })
                    : label(original)}
                </option>
              ))}
            </ThemedSelect>
          )}
          <ThemedSelect
            aria-label={t("common.add")}
            title={full ? t("terminalToolbar.limit") : undefined}
            value=""
            disabled={full}
            fitContent
            singleLineOptions
            leadingIcon={<Plus size={15} aria-hidden="true" />}
            className="min-h-9 gap-1.5 border-accent-border bg-accent-bg px-2.5 text-xs font-medium text-primary"
            onChange={(event) => {
              const id = event.target.value;
              const choice =
                id === "new-command"
                  ? newCommand
                  : availableChoices.find((item) => item.id === id);
              if (choice) onAdd(choice);
            }}
          >
            <option value="" hidden>
              {t("common.add")}
            </option>
            <option value="new-command">
              {t("terminalToolbar.addCommand")}
            </option>
            {availableChoices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {t("terminalToolbar.addEntry", { name: label(choice) })}
              </option>
            ))}
          </ThemedSelect>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2 sm:px-4">
        <label className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-border-subtle bg-surface px-2.5 text-muted focus-within:border-accent-border focus-within:ring-2 focus-within:ring-accent">
          <Search size={15} aria-hidden="true" className="shrink-0" />
          <input
            data-initial-focus
            type="search"
            aria-label={t("terminalToolbar.search")}
            placeholder={t("terminalToolbar.search")}
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            className="min-w-0 flex-1 bg-transparent py-1 text-sm text-primary outline-none"
          />
        </label>
        {entry && group.length > 1 && (
          <div className="flex shrink-0 gap-1">
            {[
              { step: -1, key: "up", Icon: ArrowUp },
              { step: 1, key: "down", Icon: ArrowDown },
            ].map(({ step, key, Icon }) => {
              const neighbor = group[index + step];
              const title = t(`terminalToolbar.${key}`, { name: label(entry) });
              return (
                <button
                  key={key}
                  type="button"
                  aria-label={title}
                  title={title}
                  disabled={!neighbor}
                  className="app-button-ghost size-8"
                  onClick={() => neighbor && onMove(entry.id, neighbor.id)}
                >
                  <Icon size={15} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2 sm:px-4">
        {!visible.length && (
          <p className="px-1 py-3 text-sm text-secondary" role="status">
            {t(
              term ? "terminalToolbar.noMatches" : "terminalToolbar.noEntries",
            )}
          </p>
        )}
        {[true, false].map((launch) => {
          const items = visible.filter(
            (item) => isToolbarLaunch(item) === launch,
          );
          if (!items.length) return null;
          return (
            <section key={String(launch)} className="mt-2 first:mt-0">
              <h4 className="px-1 pb-1 text-xs font-medium text-secondary">
                {t(
                  launch
                    ? "terminalToolbar.agents"
                    : "terminalToolbar.operations",
                )}
              </h4>
              <ul className="space-y-0.5">
                {items.map((item) => {
                  const title = label(item);
                  const { subtitle, scopeLabel, overridden } = detail(item);
                  const active = item.id === selected;
                  const canDrag = canReorder(item);
                  const canDrop =
                    canDrag &&
                    dragging &&
                    dragging.id !== item.id &&
                    isToolbarLaunch(dragging) === launch;
                  return (
                    <li
                      key={item.id}
                      ref={active ? selectedRow : undefined}
                      className={cn(
                        "flex min-h-10 items-center gap-1 rounded-md border pr-2",
                        active
                          ? "border-accent-border bg-accent-bg"
                          : "border-transparent hover:bg-surface-hover",
                        dropTarget === item.id && "border-accent",
                      )}
                      onDragOver={(event) => {
                        if (canDrop) {
                          event.preventDefault();
                          setDropTarget(item.id);
                        }
                      }}
                      onDragLeave={(event) => {
                        if (
                          !(event.relatedTarget instanceof Node) ||
                          !event.currentTarget.contains(event.relatedTarget)
                        )
                          setDropTarget(undefined);
                      }}
                      onDrop={(event) => {
                        if (!canDrop) return;
                        event.preventDefault();
                        onMove(dragging.id, item.id);
                        setDragging(undefined);
                        setDropTarget(undefined);
                      }}
                    >
                      <span
                        draggable={canDrag}
                        aria-hidden="true"
                        className={cn(
                          "flex min-h-9 w-5 shrink-0 items-center justify-center text-muted",
                          canDrag && "cursor-grab active:cursor-grabbing",
                        )}
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/plain", item.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging(item);
                        }}
                        onDragEnd={() => {
                          setDragging(undefined);
                          setDropTarget(undefined);
                        }}
                      >
                        {canDrag && <GripVertical size={14} />}
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelect(item.id)}
                        aria-pressed={active}
                        title={[title, subtitle].filter(Boolean).join(" · ")}
                        className="flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-sm py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                      >
                        <span className="inline-flex size-[22px] shrink-0 items-center justify-center">
                          <TerminalShortcutIcon
                            entry={item}
                            markAgent
                            markProject={!!scopeLabel}
                            markOverride={overridden}
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-primary">
                            {title}
                          </span>
                          {!!subtitle && (
                            <span className="block truncate text-xs text-secondary">
                              {subtitle}
                            </span>
                          )}
                        </span>
                      </button>
                      <ToggleSwitch
                        title={t("terminalToolbar.show", { name: title })}
                        checked={item.visible}
                        onChange={() => onToggle(item)}
                      />
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </section>
  );
}
