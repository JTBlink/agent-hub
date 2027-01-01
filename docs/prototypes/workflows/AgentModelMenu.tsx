import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, RefreshCw, Search, Zap } from "lucide-react";
import { AgentIcon } from "../../../src/components/AgentIcon";
import { sessionProviders } from "../../../src/lib/terminalAgents";
import type { Member } from "./agentData";

import {
  defaultChoice,
  modelLabel,
  levels,
  examples,
  type ModelChoice,
} from "./modelChoices";
export function AgentModelMenu({
  choice,
  change,
  people,
  select,
}: {
  choice: ModelChoice;
  change: (v: ModelChoice) => void;
  people: Member[];
  select: (id: string) => void;
}) {
  const [open, toggle] = useState(false);
  const [agent, browse] = useState(choice.agent);
  const [query, search] = useState("");
  const [index, highlight] = useState(0);
  const [refreshing, refresh] = useState(false);
  const root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const q = query.trim().toLowerCase();
  const entries = sessionProviders
    .filter((p) => p.id !== "claude_teams")
    .flatMap((p) =>
      (examples[p.id] ?? [p.label]).map((model) => ({
        agent: p.id,
        model,
        label: p.label,
        member: "",
      })),
    );
  const rows = q
    ? [
        ...people.map((p) => ({
          agent: defaultChoice(p).agent,
          model: p.name,
          label: "Bot",
          member: p.id,
        })),
        ...entries,
      ].filter((r) => (r.model + " " + r.label).toLowerCase().includes(q))
    : entries.filter((r) => r.agent === agent);
  const close = () => {
    toggle(false);
    trigger.current?.focus();
  };
  function choose(row: (typeof rows)[number]) {
    if (row.member) select(row.member);
    else
      change({
        ...choice,
        agent: row.agent,
        model: row.model,
        fast: row.agent === "codex" && choice.fast,
      });
    close();
  }
  useEffect(() => {
    if (!open) return;
    const outside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) toggle(false);
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  useEffect(() => {
    if (refreshing) {
      const timer = setTimeout(() => refresh(false), 500);
      return () => clearTimeout(timer);
    }
  }, [refreshing]);
  useEffect(() => {
    if (open)
      root.current
        ?.querySelector('[data-highlight="true"]')
        ?.scrollIntoView({ block: "nearest" });
  }, [index, open, query, agent]);
  return (
    <div
      className="am-root"
      ref={root}
      onKeyDown={(e) => {
        if (open && e.key === "Escape") {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className="line am-trigger"
        aria-label="选择模型"
        aria-expanded={open}
        onClick={() => {
          browse(choice.agent);
          search("");
          const selected = entries
            .filter((r) => r.agent === choice.agent)
            .findIndex((r) => r.model === choice.model);
          highlight(Math.max(0, selected));
          toggle(!open);
        }}
      >
        <AgentIcon agentKey={choice.agent} className="size-4" />
        <span>{modelLabel(choice)}</span>
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="am-panel">
          <div className="line am-search">
            <Search size={14} />
            <input
              autoFocus
              placeholder="搜索所有模型和 Bot…"
              value={query}
              aria-label="搜索所有模型和 Bot"
              onChange={(e) => {
                search(e.target.value);
                highlight(0);
              }}
              onKeyDown={(e) => {
                if (!rows.length || e.nativeEvent.isComposing) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  choose(rows[index] ?? rows[0]);
                }
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  highlight(
                    (index + (e.key === "ArrowDown" ? 1 : rows.length - 1)) %
                      rows.length,
                  );
                }
              }}
            />
            <button
              title="刷新示例模型"
              disabled={refreshing}
              onClick={() => {
                refresh(true);
                search("");
                highlight(0);
                browse(choice.agent);
              }}
            >
              <RefreshCw
                size={13}
                className={refreshing ? "animate-spin" : ""}
              />
            </button>
          </div>
          <div className="am-body">
            <div className="am-rail">
              {sessionProviders
                .filter((p) => p.id !== "claude_teams")
                .map((p) => (
                  <button
                    key={p.id}
                    title={p.label}
                    aria-label={p.label}
                    aria-pressed={!q && agent === p.id}
                    onClick={() => {
                      browse(p.id);
                      search("");
                      highlight(0);
                    }}
                  >
                    <AgentIcon agentKey={p.id} className="size-4" />
                  </button>
                ))}
            </div>
            <div className="am-rows" role="listbox" aria-label="模型与 Bot">
              {rows.map((r, i) => (
                <button
                  role="option"
                  key={r.member || r.agent + r.model}
                  aria-selected={
                    !r.member &&
                    choice.agent === r.agent &&
                    choice.model === r.model
                  }
                  data-highlight={index === i}
                  className="line"
                  onMouseEnter={() => highlight(i)}
                  onClick={() => choose(r)}
                >
                  <span className="grow">{r.model}</span>
                  {q && <small>{r.label}</small>}
                  {!r.member &&
                    choice.agent === r.agent &&
                    choice.model === r.model && <Check size={14} />}
                </button>
              ))}
              {!rows.length && <p>没有匹配的模型或 Bot</p>}
            </div>
          </div>
          {choice.agent === "codex" && agent === "codex" && !q && (
            <div className="line am-effort">
              <span>{levels[choice.level]}</span>
              <input
                type="range"
                min="0"
                max="3"
                step="1"
                aria-label="推理强度"
                aria-valuetext={levels[choice.level]}
                value={choice.level}
                onChange={(e) =>
                  change({ ...choice, level: Number(e.target.value) })
                }
              />
              <button
                className="line"
                aria-pressed={choice.fast}
                onClick={() => change({ ...choice, fast: !choice.fast })}
              >
                <Zap size={13} />
                Fast
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
