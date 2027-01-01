import { useEffect, useRef, useState } from "react";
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
  reply: string;
  ticket?: number;
  draft?: string;
  settings?: boolean;
};
type Chat = { owner: string; turns: Turn[] };
function answer(ask: string, person: Member, items: Ticket[]): Turn {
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
export function AgentChat({
  example,
  person,
  items,
  open,
  close,
  assign,
  settings,
}: {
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
  const text = drafts[key] ?? "";
  const turns = threads[active]?.turns;
  const stream = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [turns, key]);
  function send(q: string) {
    if (!q.trim()) return;
    const next = {
      owner: person.id,
      turns: [...(turns ?? []), answer(q.trim(), person, items)],
    };
    if (active < 0) {
      save([...threads, next]);
      choose({ ...picked, [person.id]: threads.length });
    } else save(threads.map((t, i) => (i === active ? next : t)));
    edit({ ...drafts, [key]: "" });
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
        <MessageSquareText size={16} />
        <h2 className="grow">与 {person.name} 对话</h2>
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
            edit({ ...drafts, [person.id + "/-1"]: "" });
          }}
        >
          <Plus size={17} />
        </button>
        <button className="app-button-ghost" title="关闭会话" onClick={close}>
          <X size={15} />
        </button>
      </div>
      <div className="ag-stream" ref={stream} aria-live="polite">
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
          <button key={t.id} className="line ag-ref" onClick={() => open(t.id)}>
            <ClipboardList size={14} />#{t.id} · {t.activity}
          </button>
        ))}
        {turns?.map((m, i) => (
          <div key={i}>
            <p className="ag-own">{m.ask}</p>
            <b>{person.name}</b>
            <p>{m.reply}</p>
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
          </div>
        ))}
      </div>
      <div className="ag-compose">
        <div className="line wrap">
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
        <div className="input-box">
          <textarea
            value={text}
            maxLength={280}
            onChange={(e) => edit({ ...drafts, [key]: e.target.value })}
            aria-label="消息"
            placeholder="询问工单进度，或描述新任务…"
            onKeyDown={(e) => {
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
          <div className="line">
            <small className="grow">模拟对话 · Shift + Enter 换行</small>
            <button
              title="发送"
              className="app-button-primary"
              disabled={!text.trim()}
              onClick={() => send(text)}
            >
              <ArrowUp size={15} />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
