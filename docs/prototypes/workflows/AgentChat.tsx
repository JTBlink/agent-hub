import { AgentModelMenu } from "./AgentModelMenu";
import { defaultChoice, modelLabel, type ModelChoice } from "./modelChoices";
import {
  Settings2,
  Square,
  Copy,
  Reply,
  GitFork,
  ArrowUpToLine,
  Server,
  FolderOpen,
  Terminal,
  ShieldAlert,
  Mic,
} from "lucide-react";
import { WorkspaceTabStrip } from "../../../src/components/WorkspaceTabStrip";
import "../../../src/features/agent-team/chat.css";
import "./agent-session.css";
import { useLayoutEffect, useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  ClipboardList,
  History,
  MessageSquareText,
  Plus,
  X,
} from "lucide-react";
import { ArrowLeft } from "lucide-react";
import { Avatar } from "./AgentProfile";
import { hosts, type Member, type Ticket } from "./agentData";

type Turn = {
  ask: string;
  started?: number;
  model?: string;
  stopped?: boolean;
  reply: string;
  ticket?: number;
  draft?: string;
  settings?: boolean;
};
type Chat = { owner: string; turns: Turn[] };
function answer(ask: string, person: Member, items: Ticket[]): Turn {
  if (ask === "看看 agent-hub 目前的项目进展") {
    const active = items.filter((t) => t.lane < 3);
    return {
      ask,
      reply: active.length
        ? "agent-hub 有 " +
          active.length +
          " 项工作进行中。" +
          active[0].activity +
          "。" +
          active[0].next
        : "agent-hub 暂无进行中的工单。可以到小队查看自动化计划和历史任务。",
      ticket: active[0]?.id,
    };
  }
  if (/^(你好|hi|hello)[！!。]?$/i.test(ask))
    return {
      ask,
      reply: "你好！我是 " + person.name + "。今天想一起处理什么？",
    };
  if (/分派|交给|请.+核验|协作|并行/.test(ask))
    return {
      ask,
      reply: "已拟好分派方案，请核对执行成员、协作成员和机器。",
      draft: ask,
    };
  const ticket = items.find((t) => ask.includes(String(t.id)));
  if (ticket)
    return {
      ask,
      reply: ticket.activity + "。" + ticket.next,
      ticket: ticket.id,
    };
  if (/记忆|记住|技能/.test(ask))
    return {
      ask,
      reply:
        "技能 · " +
        (person.skills || "未设置") +
        "\n记忆 · " +
        (person.memory || "还没有长期记忆。"),
      settings: true,
    };
  if (/机器|运行环境/.test(ask))
    return {
      ask,
      reply:
        "我的运行环境是 " + hosts[person.host] + "，使用 " + person.tool + "。",
      settings: true,
    };
  if (/需要我|待办|进度|在做什么/.test(ask)) {
    const blocked = items.filter((t) => t.blocked);
    return {
      ask,
      reply: blocked.length
        ? blocked.map((t) => "#" + t.id + " · " + t.activity).join("\n")
        : "没有需要你介入的工单。",
      ticket: blocked[0]?.id,
    };
  }
  return {
    ask,
    reply: "已整理成任务草稿。确认执行成员和机器后再分派。",
    draft: ask,
  };
}
function needSuggestion(items: Ticket[], person: Member) {
  const waiting = items.find((t) => t.blocked);
  return waiting
    ? "看看 #" + waiting.id + " 的处理进度"
    : person.host === 0
      ? "看看 agent-hub 目前的项目进展"
      : "在哪台机器运行？";
}
export function AgentChat({
  people,
  select,
  example,
  person,
  items,
  open,
  close,
  assign,
  settings,
}: {
  people: Member[];
  select: (id: string) => void;
  example?: string;
  person: Member;
  items: Ticket[];
  open: (id: number) => void;
  close: () => void;
  assign: (s: string) => void;
  settings: () => void;
}) {
  const [threads, save] = useState<Chat[]>([]);
  const [picked, choose] = useState<Record<string, number>>({});
  const [drafts, edit] = useState<Record<string, string>>({});
  const [history, show] = useState(false);
  const active = picked[person.id] ?? -1;
  const key = person.id + "/" + active;
  const [models, configure] = useState<Record<string, ModelChoice>>({});
  const choice = models[key] ?? defaultChoice(person);
  const [terminal, switchView] = useState(false);
  const [actions, expand] = useState(false);
  const [feedback, report] = useState("");
  const [now, tick] = useState(Date.now);
  const draftKey = key + (terminal ? "/terminal" : "");
  const text = drafts[draftKey] ?? "";
  const turns = threads[active]?.turns;
  const input = useRef<HTMLTextAreaElement>(null);
  const [popover, setPopover] = useState<"usage" | "voice" | null>(null);
  const [dismissed, dismiss] = useState("");
  const suggestion = needSuggestion(items, person);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    const fit = () => {
      field.style.height = "auto";
      field.style.height = field.scrollHeight + "px";
    };
    fit();
    const observer = new ResizeObserver(() => {
      if (field.clientWidth !== width) {
        width = field.clientWidth;
        fit();
      }
    });
    let width = field.clientWidth;
    observer.observe(field);
    return () => observer.disconnect();
  }, [text, history, terminal]);
  function fill(value: string) {
    edit({ ...drafts, [draftKey]: value.slice(0, 280) });
    expand(false);
    setPopover(null);
    input.current?.focus();
  }
  const latest = turns?.at(-1);
  const busy =
    !!latest?.started && !latest.stopped && now - latest.started < 1250;
  const suggest = !text && !terminal && !busy && dismissed !== draftKey;
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => tick(Date.now()), 200);
    return () => clearInterval(timer);
  }, [busy]);
  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => report(""), 1500);
    return () => clearTimeout(timer);
  }, [feedback]);
  const stream = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [turns, key, busy, terminal]);
  function send(q: string) {
    if (!q.trim() || busy) return;
    const started = Date.now();
    tick(started);
    setPopover(null);
    dismiss("");
    expand(false);
    const next = {
      owner: person.id,
      turns: [
        ...(turns ?? []),
        {
          ...answer(q.trim(), { ...person, tool: choice.model }, items),
          started,
          model: modelLabel(choice),
        },
      ],
    };
    if (active < 0) {
      const dest = person.id + "/" + threads.length;
      configure({ ...models, [dest]: choice });
      edit({
        ...drafts,
        [key]: "",
        [key + "/terminal"]: "",
        [dest]: terminal ? (drafts[key] ?? "") : "",
        [dest + "/terminal"]: terminal ? "" : (drafts[key + "/terminal"] ?? ""),
      });
      save([...threads, next]);
      choose({ ...picked, [person.id]: threads.length });
    } else save(threads.map((t, i) => (i === active ? next : t)));
    if (active >= 0) edit({ ...drafts, [draftKey]: "" });
  }
  const need = items.filter((t) => t.blocked);
  const recent = threads
    .map((t, i) => ({ ...t, i }))
    .filter((t) => t.owner === person.id)
    .reverse();
  if (history)
    return (
      <aside className="ag-chat ag-history" aria-label="历史会话">
        <div className="ag-bar line">
          <button
            className="app-button-ghost"
            aria-label="返回会话"
            onClick={() => show(false)}
          >
            <ArrowLeft size={16} />
          </button>
          <h2 className="grow">{person.name} · 历史会话</h2>
          <button className="app-button-ghost" title="关闭会话" onClick={close}>
            <X size={15} />
          </button>
        </div>
        <div className="ag-stream">
          {" "}
          {recent.length ? (
            recent.map((t) => (
              <button
                key={t.i}
                className="line ag-choice"
                onClick={() => {
                  choose({ ...picked, [person.id]: t.i });
                  show(false);
                }}
              >
                <MessageSquareText size={16} />
                <span className="grow">{t.turns[0].ask}</span>
                <small>{t.turns.length} 轮</small>
              </button>
            ))
          ) : (
            <p>还没有会话记录。</p>
          )}
        </div>
      </aside>
    );
  return (
    <aside className="ag-chat" aria-label="Agent 会话">
      <div className="ag-bar line">
        <WorkspaceTabStrip label="会话标签">
          {[...recent].reverse().map(({ i, turns }, n) => (
            <div className="at-chat-tab" key={i} data-active={active === i}>
              <button
                role="tab"
                aria-selected={active === i}
                onClick={() => choose({ ...picked, [person.id]: i })}
              >
                <MessageSquareText size={14} />
                <span>{n ? turns[0].ask : person.name}</span>
              </button>
            </div>
          ))}
          {active < 0 && (
            <div className="at-chat-tab" data-active="true">
              <button role="tab" aria-selected="true">
                <MessageSquareText size={14} />
                {recent.length ? "新会话" : person.name}
              </button>
            </div>
          )}
        </WorkspaceTabStrip>
        <button
          className="app-button-ghost"
          title={terminal ? "聊天" : "终端"}
          onClick={() => switchView(!terminal)}
        >
          {terminal ? <MessageSquareText size={16} /> : <Terminal size={16} />}
        </button>
        <button
          className="app-button-ghost"
          title="Agent 设置"
          onClick={settings}
        >
          <Settings2 size={16} />
        </button>
        <button
          className="app-button-ghost"
          title="历史会话"
          onClick={() => show(true)}
        >
          <History size={16} />
        </button>
        <button
          className="app-button-ghost"
          title="新会话"
          onClick={() => {
            choose({ ...picked, [person.id]: -1 });
            switchView(false);
          }}
        >
          <Plus size={17} />
        </button>
        <button className="app-button-ghost" title="关闭会话" onClick={close}>
          <X size={15} />
        </button>
      </div>
      <div
        className={"ag-stream" + (terminal ? " ag-terminal" : "")}
        ref={stream}
        aria-live="polite"
      >
        <div className="ag-column">
          {terminal && (
            <small>
              模拟终端 · {person.tool} · {hosts[person.host]}
            </small>
          )}
          {(!turns?.length || need.length > 0) && (
            <div className="ag-welcome">
              <div className="line">
                <Avatar person={person} size={27} />
                <b>{person.name}</b>
                <small>{person.tool}</small>
              </div>
              <p>
                {need.length
                  ? "有 " +
                    need.length +
                    " 张工单需要你处理。" +
                    (need.some((t) => t.id === 1416)
                      ? "建议先核对 #1416 的原运行，避免重复派单。"
                      : "可以先补充缺失的信息。")
                  : person.goal}
              </p>
              {need.map((t) => (
                <button
                  key={t.id}
                  className="line ag-ref"
                  onClick={() => open(t.id)}
                >
                  <ClipboardList size={14} />#{t.id} · {t.activity}
                </button>
              ))}
            </div>
          )}
          {turns?.map((m, i) => (
            <div key={i}>
              <p className="ag-own">{m.ask}</p>
              {m === latest && busy ? (
                <small role="status">
                  正在工作 · {Math.floor((now - m.started!) / 1000)} 秒
                </small>
              ) : m.stopped ? (
                <small>已中断</small>
              ) : (
                <>
                  <small title={m.model}>工作了 1 秒</small>
                  <p>{m.reply}</p>
                  {!terminal && (
                    <div className="line ag-reply-tools">
                      <button
                        title="复制回复"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(m.reply);
                            report("已复制");
                          } catch {
                            report("请手动复制");
                          }
                        }}
                      >
                        <Copy size={14} />
                      </button>
                      <button
                        title="引用回复"
                        onClick={() =>
                          edit({
                            ...drafts,
                            [key]:
                              "> " +
                              m.reply.replaceAll("\n", "\n> ") +
                              "\n" +
                              text,
                          })
                        }
                      >
                        <Reply size={14} />
                      </button>
                      <button
                        title="从此处分支"
                        onClick={() => {
                          configure({
                            ...models,
                            [person.id + "/" + threads.length]: choice,
                          });
                          choose({ ...picked, [person.id]: threads.length });
                          save([
                            ...threads,
                            { owner: person.id, turns: turns.slice(0, i + 1) },
                          ]);
                        }}
                      >
                        <GitFork size={14} />
                      </button>
                      <button
                        title="回到问题"
                        onClick={(e) =>
                          e.currentTarget
                            .closest(".ag-reply-tools")
                            ?.parentElement?.scrollIntoView({ block: "start" })
                        }
                      >
                        <ArrowUpToLine size={14} />
                      </button>
                      <time>
                        {new Date(m.started!).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                  )}
                  {m.draft && (
                    <button
                      className="app-button-secondary"
                      onClick={() => assign(m.draft!)}
                    >
                      查看分派草稿
                    </button>
                  )}
                  {m.ticket && (
                    <button className="ag-ref" onClick={() => open(m.ticket!)}>
                      查看 #{m.ticket}
                    </button>
                  )}
                  {m.settings && (
                    <button className="ag-ref" onClick={settings}>
                      查看 Agent 设置
                    </button>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
      </div>
      <div
        className="ag-compose"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            if (!actions && !popover && suggest) dismiss(draftKey);
            expand(false);
            setPopover(null);
          }
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) {
            expand(false);
            setPopover(null);
          }
        }}
      >
        {feedback && <small role="status">{feedback}</small>}
        {actions && (
          <div className="line wrap ag-prompts">
            {example && (
              <button onClick={() => send(example)}>试试双人协作</button>
            )}
            {[
              need.length ? "哪些需要我处理？" : "在哪台机器运行？",
              "查看技能与记忆",
            ].map((q) => (
              <button key={q} onClick={() => send(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <div className="input-box">
          <div className="ag-writing">
            {suggest && (
              <div aria-hidden="true" className="ag-suggest">
                <span>{suggestion}</span>
                <kbd>Tab</kbd>
              </div>
            )}
            <textarea
              ref={input}
              rows={1}
              value={text}
              maxLength={280}
              onChange={(e) => edit({ ...drafts, [draftKey]: e.target.value })}
              aria-label="消息"
              placeholder={
                terminal
                  ? "模拟终端输入，不执行命令"
                  : suggest
                    ? ""
                    : "给 " + person.name + " 发消息…"
              }
              onKeyDown={(e) => {
                if (
                  e.key === "Tab" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing &&
                  suggest
                ) {
                  e.preventDefault();
                  fill(suggestion);
                  return;
                }
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  send(text);
                }
              }}
            />
          </div>
          <div className="line ag-compose-tools">
            <button
              title="快捷操作"
              aria-expanded={actions}
              onClick={() => {
                setPopover(null);
                expand(!actions);
              }}
            >
              <Plus size={16} />
            </button>
            <button title="技能与记忆" onClick={settings}>
              <ShieldAlert size={14} />
            </button>
            <span className="grow" />
            {!terminal && (
              <AgentModelMenu
                choice={choice}
                change={(value) => configure({ ...models, [key]: value })}
                people={people}
                select={select}
              />
            )}
            {!terminal && (
              <>
                <button
                  className="ag-limit"
                  title="输入字数"
                  aria-expanded={popover === "usage"}
                  onClick={() => {
                    expand(false);
                    setPopover(popover === "usage" ? null : "usage");
                  }}
                >
                  <svg
                    viewBox="0 0 20 20"
                    width="18"
                    height="18"
                    fill="none"
                    strokeWidth="2.3"
                    aria-hidden="true"
                  >
                    <circle
                      cx="10"
                      cy="10"
                      r="7.5"
                      stroke="currentColor"
                      opacity=".32"
                    />
                    <circle
                      cx="10"
                      cy="10"
                      r="7.5"
                      stroke="currentColor"
                      pathLength="280"
                      strokeDasharray={Math.min(280, text.length) + " 280"}
                      transform="rotate(-90 10 10)"
                    />
                  </svg>
                </button>
                <button
                  title="语音输入演示"
                  aria-expanded={popover === "voice"}
                  onClick={() => {
                    expand(false);
                    setPopover(popover === "voice" ? null : "voice");
                  }}
                >
                  <Mic size={15} />
                </button>
                {popover && (
                  <div className="ag-tool-detail">
                    {popover === "usage" ? (
                      <span>已输入 {text.length} / 280 字符</span>
                    ) : (
                      <>
                        <span>语音输入演示 · 不录音</span>
                        <button
                          disabled={text.length + suggestion.length > 280}
                          onClick={() => fill(text + suggestion)}
                        >
                          插入示例转写
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
            {busy ? (
              <button
                title="停止"
                className="app-button-primary"
                onClick={() =>
                  save(
                    threads.map((t, i) =>
                      i === active
                        ? {
                            ...t,
                            turns: t.turns.map((turn) =>
                              turn === latest
                                ? { ...turn, stopped: true }
                                : turn,
                            ),
                          }
                        : t,
                    ),
                  )
                }
              >
                <Square size={14} />
              </button>
            ) : (
              <button
                title="发送"
                className="app-button-primary"
                disabled={!text.trim()}
                onClick={() => send(text)}
              >
                <ArrowUp size={15} />
              </button>
            )}
          </div>
        </div>
        <small className="line ag-env">
          <Server size={13} />
          {hosts[person.host]}
          <FolderOpen size={13} />
          {person.host === 0 ? "agent-hub" : "普通聊天"}
        </small>
      </div>
    </aside>
  );
}
