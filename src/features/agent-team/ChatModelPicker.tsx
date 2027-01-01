import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  ChevronDown,
  RefreshCw,
  Search,
  Settings2,
  Users,
  Zap,
} from "lucide-react";
import { AgentIcon } from "../../components/AgentIcon";
import { useModelPopup } from "./useModelPopup";
import {
  effortLabel,
  selectModel,
  type ChatModel,
  type ModelChoice,
  type ModelTool,
} from "../../lib/chatModels";
import { provider } from "./providers";
import { useText } from "./text";
import type { Profile } from "./model";
import "./chatModels.css";

export type PickerState = {
  choice?: ModelChoice;
  change: (choice: ModelChoice) => void;
  people: Pick<Profile, "id" | "tool" | "name">[];
  openMember: (id: string) => void;
  disabled?: boolean;
};
type Props = PickerState & {
  tool: ModelTool;
  load: (tool: ModelTool) => Promise<ChatModel[]>;
  settings: () => void;
};

export function ChatModelPicker({
  tool,
  people,
  choice,
  change,
  settings,
  openMember,
  disabled,
  load,
}: Props) {
  const t = useText();
  const id = useId();
  const { trigger, popup, open, toggle, close } = useModelPopup();
  const [catalog, setCatalog] = useState<ChatModel[]>();
  const [loading, busy] = useState(false);
  const [failed, fail] = useState(false);
  const [agents, showAgents] = useState(false);
  const [query, search] = useState("");
  const [index, highlight] = useState<number>();
  const name = provider(tool).label;
  const label = choice
    ? [
        choice.label,
        choice.effort && effortLabel(choice.effort, t("extraHigh")),
        choice.serviceTier && choice.serviceTier !== "default" && t("fastMode"),
      ]
        .filter(Boolean)
        .join(" ")
    : name;
  const selected = catalog?.find((m) =>
    choice ? m.model === choice.model : m.isDefault,
  );
  const filter = query.trim().toLowerCase();
  const models = (catalog ?? []).filter((m) =>
    filter
      ? (m.model + " " + m.label + " " + name).toLowerCase().includes(filter)
      : !agents,
  );
  const members = people.filter((p) =>
    filter
      ? (p.name + " " + provider(p.tool).label).toLowerCase().includes(filter)
      : agents,
  );
  const count = models.length + members.length;
  const active =
    index !== undefined && index < count
      ? index
      : Math.max(
          0,
          models.findIndex((m) => m === selected),
        );
  const showOptions =
    selected && !agents && models.includes(selected) && !loading;
  async function refresh() {
    if (loading) return;
    busy(true);
    fail(false);
    highlight(undefined);
    try {
      const result = await load(tool);
      if (!Array.isArray(result)) throw new Error("No model catalog");
      setCatalog(result);
    } catch {
      fail(true);
      setCatalog(undefined);
    } finally {
      busy(false);
    }
  }
  useEffect(() => {
    if (open)
      document
        .getElementById(id + "-" + active)
        ?.scrollIntoView({ block: "nearest" });
  }, [active, open, id, count]);
  function pick(i: number) {
    if (disabled) return;
    const model = models[i],
      member = members[i - models.length];
    if (model && !loading) change(selectModel(tool, model, choice));
    else if (member) openMember(member.id);
    else return;
    close();
  }
  function browse(next: boolean) {
    showAgents(next);
    search("");
    highlight(undefined);
    popup.current?.querySelector("input")?.focus();
  }
  return (
    <>
      <button
        type="button"
        ref={trigger}
        className="at-engine at-model-trigger"
        title={label}
        aria-label={t("chooseModel") + " · " + label}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (open) return close();
          browse(false);
          toggle(true);
          if (!catalog) void refresh();
        }}
      >
        <AgentIcon
          agentKey={tool}
          className="size-3.5 border-none bg-transparent rounded-none"
        />
        <span className="truncate">{label}</span>
        <ChevronDown size={12} />
      </button>
      {open &&
        createPortal(
          <div
            role="dialog"
            aria-label={t("chooseModel")}
            ref={popup}
            className="at-model-popup bg-surface text-primary border border-border-subtle rounded-lg shadow-card-hover"
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Escape") {
                e.stopPropagation();
                e.preventDefault();
                close();
              }
              if (e.key === "Tab") {
                const controls = e.currentTarget.querySelectorAll(
                  "button:not(:disabled),input:not(:disabled)",
                );
                if (
                  e.target === controls[e.shiftKey ? 0 : controls.length - 1]
                ) {
                  e.preventDefault();
                  close();
                }
              }
            }}
          >
            <div className="at-model-search border-b border-border-subtle text-tertiary">
              <Search size={14} />
              <input
                role="combobox"
                aria-expanded
                aria-label={t("modelSearch")}
                aria-controls={id}
                aria-autocomplete="list"
                aria-activedescendant={count ? id + "-" + active : undefined}
                value={query}
                placeholder={t("modelSearch")}
                onChange={(e) => {
                  search(e.target.value);
                  highlight(0);
                }}
                onKeyDown={(e) => {
                  if (
                    !count ||
                    e.nativeEvent.isComposing ||
                    e.nativeEvent.keyCode === 229
                  )
                    return;
                  const key = e.key;
                  if (key === "Enter") {
                    e.preventDefault();
                    pick(active);
                    return;
                  }
                  const next =
                    key === "Home"
                      ? 0
                      : key === "End"
                        ? count - 1
                        : key === "ArrowDown"
                          ? (active + 1) % count
                          : key === "ArrowUp"
                            ? (active + count - 1) % count
                            : null;
                  if (next !== null) {
                    e.preventDefault();
                    highlight(next);
                  }
                }}
              />
              <button
                type="button"
                title={t("refresh")}
                disabled={loading}
                onClick={() => {
                  browse(false);
                  void refresh();
                }}
              >
                <RefreshCw
                  size={14}
                  className={loading ? "animate-spin" : ""}
                />
              </button>
            </div>
            <div className="flex min-h-0 flex-1">
              <div className="at-model-rail border-r border-border-subtle">
                <button
                  type="button"
                  aria-pressed={!agents}
                  title={name}
                  onClick={() => browse(false)}
                >
                  <AgentIcon
                    agentKey={tool}
                    className="size-[18px] border-none bg-transparent"
                  />
                </button>
                <button
                  type="button"
                  aria-pressed={agents}
                  title={t("allAgents")}
                  onClick={() => browse(true)}
                >
                  <Users size={17} />
                </button>
                <button
                  type="button"
                  className="mt-auto"
                  title={t("settings")}
                  onClick={() => {
                    close();
                    settings();
                  }}
                >
                  <Settings2 size={16} />
                </button>
              </div>
              <div
                className="min-w-0 flex-1 overflow-auto"
                role="listbox"
                id={id}
                aria-label={t("chooseModel")}
              >
                {Array.from({ length: count }, (_, i) => {
                  const row = models[i],
                    person = members[i - models.length];
                  const text = row?.label ?? person.name;
                  return (
                    <button
                      type="button"
                      role="option"
                      key={row ? "m-" + row.model : "p-" + person.id}
                      aria-selected={!!row && row === selected}
                      id={id + "-" + i}
                      tabIndex={-1}
                      disabled={disabled || (!!row && loading)}
                      title={text}
                      data-active={active === i}
                      onMouseMove={() => highlight(i)}
                      onClick={() => pick(i)}
                    >
                      {person && (
                        <AgentIcon agentKey={person.tool} className="size-4" />
                      )}
                      <span className="truncate flex-1">{text}</span>
                      {person && <small>{provider(person.tool).label}</small>}
                      {row && row === selected && (
                        <Check size={14} className="text-tertiary" />
                      )}
                    </button>
                  );
                })}
                {!count && (
                  <p className="p-3 text-secondary" role="status">
                    {t(
                      loading
                        ? "loading"
                        : failed
                          ? "modelError"
                          : filter || agents
                            ? "modelEmpty"
                            : "noModels",
                    )}
                  </p>
                )}
              </div>
            </div>
            {showOptions && (
              <ModelOptions
                row={selected}
                value={selectModel(tool, selected, choice)}
                change={change}
              />
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

function ModelOptions({
  row,
  value,
  change,
}: {
  row: ChatModel;
  value: ModelChoice;
  change: PickerState["change"];
}) {
  const t = useText();
  const level = row.efforts.indexOf(value.effort ?? "");
  const fast = !!row.fastTier && row.fastTier === value.serviceTier;
  if (!row.efforts.length && !row.fastTier) return null;
  return (
    <div className="at-model-options border-t border-border-subtle">
      {!!row.efforts.length && (
        <>
          <span>
            {level < 0
              ? t("effort")
              : effortLabel(row.efforts[level], t("extraHigh"))}
          </span>
          <input
            type="range"
            aria-label={t("effort")}
            aria-valuetext={
              level < 0
                ? t("effort")
                : effortLabel(row.efforts[level], t("extraHigh"))
            }
            min={level < 0 ? -1 : 0}
            max={row.efforts.length - 1}
            value={level}
            disabled={level === 0 && row.efforts.length === 1}
            onChange={(e) =>
              change({ ...value, effort: row.efforts[e.target.valueAsNumber] })
            }
          />
        </>
      )}
      {value.tool === "codex" && (
        <button
          type="button"
          disabled={!row.fastTier}
          aria-pressed={fast}
          onClick={() =>
            change({
              ...value,
              serviceTier: fast ? "default" : (row.fastTier ?? undefined),
            })
          }
        >
          <Zap size={13} />
          {t("fastMode")}
        </button>
      )}
    </div>
  );
}
