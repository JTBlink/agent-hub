import { useState } from "react";
import { PanelsTopLeft, ListTodo } from "lucide-react";
import {
  Bot,
  ClipboardCheck,
  Clock3,
  MessagesSquare,
  SquarePen,
  Search,
  Plus,
  ChevronDown,
  ChevronRight,
  Settings2,
  MessageSquare,
  History,
  X,
} from "lucide-react";
import { type Person, type Job, type Chat, type Room } from "./model";
import { BotIcon } from "../../../src/components/BotIcon";
import { Face, IconButton } from "./parts";
type Props = {
  menu: boolean;
  query: string;
  history: boolean;
  shown: Person[];
  showTeam: boolean;
  groups: Room[];
  recent: Chat[];
  teamMembers: Person[];
  jobs: Job[];
  chat: Chat;
  page: string;
  team: string;
  current: string;
  member: (p?: Person) => void;
  group: () => void;
  show: (page: string) => void;
  open: (id: string) => void;
  start: () => void;
  teamPage: () => void;
  task: (j: Job) => void;
  manage: () => void;
  assign: () => void;
  search: (v: string) => void;
  toggle: (on: boolean) => void;
  pick: (id: string) => void;
  expand: (on: boolean) => void;
};
export function Directory({
  menu,
  query,
  history,
  shown,
  showTeam,
  groups,
  recent,
  teamMembers,
  jobs,
  chat,
  page,
  team,
  current,
  member,
  group,
  show,
  open,
  start,
  teamPage,
  task,
  manage,
  assign,
  search,
  toggle,
  pick,
  expand,
}: Props) {
  const [workspace, selectWorkspace] = useState<
    "工作空间" | "Agent 状态" | null
  >(null);
  const squad = ["team", "roster", "task", "plans", "assign"].includes(page);
  const pending = jobs.filter((j) => j.stage === 2);
  const match = (value: string) =>
    value.toLowerCase().includes(query.trim().toLowerCase());
  const waiting = pending.filter((j) =>
    match("#" + j.id + " " + j.name + " " + j.project),
  );
  const crew = teamMembers.filter((m) =>
    match(m.name + " " + m.host + " " + m.role),
  );
  const plansVisible = match("LoopAgent 自动化任务");
  const views = [
    { key: "chat", name: "聊天", icon: "bot-chat" },
    { key: "team", name: "小队", icon: "bot-team" },
  ] as const;
  function change(index: number) {
    selectWorkspace(null);
    if (index === Number(squad)) return;
    if (index === 0) show("chat");
    else teamPage();
  }
  return (
    <nav aria-label="Bot 目录" className="directory">
      <div className="viewtools" role="tablist" aria-label="Bot 视图">
        <button
          aria-label="工作空间"
          title="工作空间"
          aria-pressed={workspace === "工作空间"}
          onClick={() => selectWorkspace("工作空间")}
        >
          <PanelsTopLeft size={17} />
        </button>
        <button
          aria-label="Agent 状态"
          title="Agent 状态"
          aria-pressed={workspace === "Agent 状态"}
          onClick={() => selectWorkspace("Agent 状态")}
        >
          <ListTodo size={18} />
        </button>
        {views.map(({ key, name, icon }, index) => {
          const active = !workspace && index === Number(squad);
          const badge = index === 1 && pending.length > 0;
          return (
            <button
              type="button"
              role="tab"
              key={key}
              id={"directory-" + key}
              aria-controls={"directory-panel-" + key}
              aria-selected={active}
              aria-label={name}
              title={badge ? name + " · " + pending.length + " 项待验收" : name}
              tabIndex={active ? 0 : -1}
              onClick={() => change(index)}
              onKeyDown={(event) => {
                const next =
                  event.key === "ArrowRight" || event.key === "ArrowLeft"
                    ? 1 - index
                    : event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? 1
                        : null;
                if (next === null) return;
                event.preventDefault();
                change(next);
                const buttons =
                  event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]',
                  );
                buttons?.[next]?.focus();
              }}
            >
              <BotIcon name={icon} size={18} />
              {badge && (
                <span className="review-count" aria-hidden="true">
                  <ClipboardCheck size={11} />
                  {pending.length}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {workspace && (
        <section className="directory-panel">
          <header className="line">
            <h2>{workspace}</h2>
          </header>
          {workspace === "工作空间"
            ? [...new Set(shown.flatMap((p) => p.projects))].map((project) => (
                <button
                  className="row"
                  key={project}
                  onClick={() => {
                    selectWorkspace(null);
                    const related = recent.find((c) => c.project === project);
                    if (related) {
                      pick(related.id);
                      show("chat");
                    } else open("coco");
                  }}
                >
                  {project}
                </button>
              ))
            : shown.map((p) => (
                <button
                  key={p.id}
                  className="row"
                  onClick={() => {
                    selectWorkspace(null);
                    open(p.id);
                  }}
                >
                  {p.name} · {p.host} · {p.tool}
                </button>
              ))}
        </section>
      )}
      <section
        id="directory-panel-team"
        role="tabpanel"
        aria-labelledby="directory-team"
        hidden={!!workspace || !squad}
        className="directory-panel"
      >
        <header className="line">
          <h2 className="grow">Bot · 小队</h2>
          <IconButton title="管理小队" onClick={manage}>
            <Settings2 />
          </IconButton>
          <IconButton title="分派小队任务" onClick={() => assign()}>
            <Plus />
          </IconButton>
        </header>
        <div className="search line">
          <Search size={14} />
          <input
            className="grow"
            placeholder="搜索小队、成员或任务"
            aria-label="搜索小队"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="scroll">
          {showTeam && (
            <button
              className="row squad-row"
              data-active={page === "team" || page === "roster"}
              onClick={teamPage}
            >
              <Face kind="team" />
              <span className="grow">
                <b>{team}</b>
                <small>自动化小队 · {teamMembers.length} 人</small>
              </span>
            </button>
          )}
          {!!crew.length && <h3>小队成员</h3>}
          {crew.map((m) => (
            <button className="row" key={m.id} onClick={() => open(m.id)}>
              <Face />
              <span className="grow">
                <b>{m.name}</b>
                <small>
                  {m.id === "coco" ? "队长" : "成员"} · {m.host}
                </small>
              </span>
              <MessageSquare size={14} />
            </button>
          ))}
          {!!waiting.length && <h3>待验收 · {waiting.length}</h3>}
          {waiting.map((j) => (
            <button
              key={j.id}
              className="thread"
              onClick={() => task(j)}
              title={j.name}
            >
              <ClipboardCheck size={15} />
              <span className="grow">{j.name}</span>
              <small>#{j.id}</small>
            </button>
          ))}
          {plansVisible && (
            <button
              className="sectionline"
              data-active={page === "plans"}
              onClick={() => show("plans")}
            >
              <Clock3 size={15} />
              自动化任务
              <span className="grow" />
              <small>5</small>
              <ChevronRight size={14} />
            </button>
          )}
          {!showTeam && !crew.length && !waiting.length && !plansVisible && (
            <p className="muted">没有匹配结果</p>
          )}
        </div>
      </section>
      <section
        id="directory-panel-chat"
        role="tabpanel"
        aria-labelledby="directory-chat"
        hidden={!!workspace || squad}
        className="directory-panel"
      >
        <header className="line">
          <h2 className="grow">Bot · 聊天</h2>
          <IconButton title="新会话" onClick={() => start()}>
            <SquarePen />
          </IconButton>
          <IconButton title="新建" active={menu} onClick={() => toggle(!menu)}>
            {menu ? <X /> : <Plus />}
          </IconButton>
        </header>
        {menu && (
          <div className="add">
            <button onClick={() => member()}>
              <Bot size={16} />
              新建 Bot
            </button>
            <button onClick={() => group()}>
              <MessagesSquare size={16} />
              新建群聊
            </button>
          </div>
        )}
        <div className="search line">
          <Search size={14} />
          <input
            className="grow"
            placeholder="搜索成员、群聊或会话"
            aria-label="搜索"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        <div className="scroll">
          {shown.length > 0 && <h3>成员</h3>}
          {shown.map((p) => (
            <div
              className="navrow"
              key={p.id}
              data-active={page === "chat" && p.id === chat.owner}
            >
              <button className="row grow" onClick={() => open(p.id)}>
                <Face />
                <span className="grow">
                  <b>{p.name}</b>
                  <small>
                    {p.id === "coco" ? "任务统筹" : p.tool} · {p.host}
                  </small>
                </span>
              </button>
              <IconButton title={p.name + " 设置"} onClick={() => member(p)}>
                <Settings2 />
              </IconButton>
            </div>
          ))}
          {!!groups.length && (
            <>
              <h3>群聊</h3>
              {groups.map((r) => (
                <button
                  key={r.id}
                  className="row"
                  data-active={page === "chat" && r.id === chat.owner}
                  onClick={() => open(r.id)}
                >
                  <Face kind="room" />
                  <b className="grow">{r.name}</b>
                  <small>{r.ids.length}</small>
                </button>
              ))}
            </>
          )}
          {!!recent.length && (
            <>
              <button className="sectionline" onClick={() => expand(!history)}>
                <History size={14} />
                最近会话
                <span className="grow" />
                {history ? (
                  <ChevronDown size={15} />
                ) : (
                  <ChevronRight size={15} />
                )}
              </button>
              {history &&
                recent.map((c) => (
                  <button
                    className="thread"
                    key={c.id}
                    data-active={page === "chat" && current === c.id}
                    onClick={() => {
                      pick(c.id);
                      show("chat");
                    }}
                  >
                    <MessageSquare size={14} />
                    <span className="grow">{c.title}</span>
                    <small>{c.lines.at(-1)?.at}</small>
                  </button>
                ))}
            </>
          )}
          {!recent.length && !shown.length && !groups.length && (
            <p className="muted">没有匹配结果</p>
          )}
        </div>
        <button className="create-room" onClick={() => group()}>
          <MessagesSquare size={16} />
          新建群聊
          <span className="grow" />
          <Plus size={14} />
        </button>
      </section>
    </nav>
  );
}
