import { GroupBar } from "./GroupBar";
import { ConversationModes } from "../../../src/components/ConversationModes";
import { roomMembers } from "../../../src/features/agent-team/rooms";
import { ChatComposer } from "./ChatComposer";
import { WorkspaceTabStrip } from "../../../src/components/WorkspaceTabStrip";
import {
  sessionProviders,
  terminalProvider,
} from "../../../src/lib/terminalAgents";
import "../../../src/features/agent-team/chat.css";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Copy,
  ChevronRight,
  ClipboardList,
  Clock3,
  FolderOpen,
  MessageSquare,
  Info,
  History,
  Settings,
  ArrowUp,
  GitFork,
  Reply,
  Plus,
  Settings2,
  Terminal,
  Users,
  FileText,
} from "lucide-react";
import { SegmentedTabPanel } from "../../../src/components/SegmentedTabs";
import {
  audience,
  clock,
  type Chat,
  type Room,
  type Person,
  type Job,
  type Line,
} from "./model";
import { Face, IconButton, Select, Badge } from "./parts";
type Props = {
  chats: Chat[];
  select: (id: string) => void;
  openMember: (id: string) => void;
  chat: Chat;
  room?: Room;
  person: Person;
  people: Person[];
  jobs: Job[];
  rooms: Room[];
  workspace: boolean;
  convert: (kind: import("./Conclusion").Kind) => void;
  requirements: import("./Conclusion").Requirement[];
  requirement: (value: import("./Conclusion").Requirement) => void;
  update: (patch: Partial<Chat>) => void;
  newChat: (draft?: string) => void;
  openJob: (j: Job) => void;
  teamPage: () => void;
  settings: () => void;
  assign: (text: string) => void;
  replyMode: (id: string) => void;
  details: boolean;
  toggle: () => void;
};
export function ChatView({
  chats,
  select,
  openMember,
  chat,
  room,
  person,
  people,
  jobs,
  rooms,
  workspace,
  convert,
  requirements,
  requirement,
  update,
  newChat,
  openJob,
  settings,
  teamPage,
  assign,
  replyMode,
  details,
  toggle,
}: Props) {
  const [feedback, notify] = useState("");
  const tool = sessionProviders.find((p) => p.label === person.tool);
  const capabilities = tool && terminalProvider(tool.id);
  const members = room ? roomMembers(room.ids, people) : [person];
  const available = room
    ? members.every((m) => {
        const entry = sessionProviders.find((p) => p.label === m.tool);
        return entry && terminalProvider(entry.id).native;
      })
    : !!capabilities?.native;
  const native = chat.native ?? (available && !chat.lines.length);
  const manual = !native && !room && !capabilities?.history;
  const [view, mode] = useState(workspace);
  const terminal = manual || view;
  const tabs = chats
    .slice()
    .sort(
      (a, b) =>
        (a.openedAt ?? 0) - (b.openedAt ?? 0) ||
        Number(b.id === "report") - Number(a.id === "report"),
    );
  const [confirm, ask] = useState(false);
  const [mentions, show] = useState(false);
  const [termDraft, type] = useState("");
  const feed = useRef<HTMLDivElement>(null);
  const seat = members.find((p) => p.id === chat.seat) ?? members[0];
  const name = room?.name ?? person.name;
  const chosen = room ? audience(chat.draft, room, people) : members;
  const active = chat.lines
    .map((l) => jobs.find((j) => j.id === l.job))
    .filter((j): j is Job => !!j)
    .at(-1);
  const edit = (draft: string) => {
    update({ draft });
    ask(false);
    show(!!room && draft.endsWith("@"));
  };
  function submit(inTerm = false) {
    const text =
        (inTerm ? termDraft : chat.draft).trim() ||
        (!inTerm && chat.images?.length ? "图片 × " + chat.images.length : ""),
      targets = inTerm ? [seat] : chosen;
    if (!text || !targets) return;
    if (
      (targets.length > 1 ||
        (!inTerm && chat.images?.length && person.host !== "本机")) &&
      !confirm
    ) {
      ask(true);
      return;
    }
    const at = clock();
    const responses: Line[] = targets.map((p) => {
      const answer = /你好|hello|hi\b/i.test(text)
        ? "你好，我是 " +
          p.name +
          "。想先看看任务进度，还是直接聊聊手头的工作？"
        : /任务|进展|状态|验收|跟进|核对|验证|检查/.test(text);
      const job =
        answer === true
          ? (active ??
            jobs.find((j) =>
              room
                ? j.roomId === room.id
                : j.owner === person.id && j.project === chat.project,
            ))
          : undefined;
      return {
        from: p.id,
        name: p.name,
        at,
        job: job?.id,
        body: job
          ? job.stage === 3
            ? "这项任务已经归档，可以查看完整记录。"
            : (job.notes.at(-1) ?? "这项任务已登记，等待安排执行。")
          : typeof answer === "string"
            ? answer
            : "收到。我会在" + (chat.project || "当前会话") + "里继续跟进。",
      };
    });
    update({
      native,
      lines: [...chat.lines, { body: text, at }, ...responses],
      draft: inTerm ? chat.draft : "",
      images: inTerm ? chat.images : undefined,
      title: chat.lines.length ? chat.title : text.slice(0, 25),
    });
    ask(false);
    show(false);
    type("");
  }
  useEffect(() => {
    if (feed.current) feed.current.scrollTop = feed.current.scrollHeight;
  }, [chat.lines.length, terminal]);
  return (
    <>
      <section className="main">
        <header className="bar line chat-bar">
          <WorkspaceTabStrip label="会话标签">
            {tabs.map((tab, i) => (
              <div
                key={tab.id}
                className="at-chat-tab"
                data-active={tab.id === chat.id}
              >
                <button
                  role="tab"
                  aria-selected={tab.id === chat.id}
                  title={tab.title}
                  onClick={() => select(tab.id)}
                >
                  <MessageSquare size={14} />
                  <span>{i === 0 ? name : tab.title}</span>
                </button>
              </div>
            ))}
          </WorkspaceTabStrip>

          {(!native || workspace) && !manual && (
            <ConversationModes
              id="talk"
              terminal={terminal}
              viewTerminal={(value) => {
                mode(value);
                ask(false);
              }}
            />
          )}
          <IconButton title="新会话" onClick={() => newChat()}>
            <Plus />
          </IconButton>
          <details className="chat-history">
            <summary className="chat-action" title="历史会话">
              <History size={14} />
              历史
            </summary>
            <div>
              {tabs.map((tab) => (
                <button
                  key={tab.id}
                  onClick={(event) => {
                    event.currentTarget
                      .closest("details")
                      ?.removeAttribute("open");
                    select(tab.id);
                  }}
                >
                  {tab.title}
                </button>
              ))}
            </div>
          </details>
          <button
            className="chat-action"
            title="会话详情"
            aria-pressed={details}
            onClick={toggle}
          >
            <Info size={14} />
            详情
          </button>
          <button
            className="chat-action"
            title={room ? "管理群成员" : "Bot 设置"}
            onClick={settings}
          >
            {room ? <Users size={14} /> : <Settings size={14} />}
            {room ? "群成员 · " + room.ids.length : "设置"}
          </button>
        </header>
        {room && !terminal && (
          <GroupBar
            {...{
              room,
              chat,
              jobs,
              convert,
              openJob,
              requirements,
              requirement,
            }}
            assign={() => assign("")}
          />
        )}
        <SegmentedTabPanel
          id="talk"
          tab="chat"
          active={!terminal}
          className={terminal ? "hidden" : "chatpanel"}
        >
          <div className="feed" ref={feed}>
            <div className="column">
              {!chat.lines.length && (
                <div className="hello">
                  <Face big kind={room ? "room" : "person"} />
                  <h1>{room ? name : "和 " + name + " 聊聊"}</h1>
                  <p>
                    {room
                      ? "默认只唤起被 @ 的成员，普通消息仅保留在群里。"
                      : "直接发消息，或选择一个项目作为本轮上下文。"}
                  </p>
                  {!room && (
                    <button
                      className="outline-action"
                      onClick={() => edit("帮我看看今天有哪些任务需要验收。")}
                    >
                      查看待验收任务 <ArrowRight size={14} />
                    </button>
                  )}
                </div>
              )}
              {chat.lines.map((line, i) => {
                const job = jobs.find((j) => j.id === line.job);
                const brief = requirements.find(
                  (r) => r.id === line.requirement,
                );
                return line.from ? (
                  <article key={i} className="answer" title={line.at}>
                    {room && <Face />}
                    <div className="grow">
                      {room && (
                        <div className="line">
                          <b>{line.name}</b>
                          <small>{line.at}</small>
                        </div>
                      )}
                      {!room && <small>工作了 2 秒</small>}
                      <p>{line.body}</p>
                      {brief && (
                        <button
                          className="receipt"
                          onClick={() => requirement(brief)}
                        >
                          <span className="line">
                            <FileText size={16} className="accent" />
                            <span className="muted">#{brief.id}</span>
                            <b className="grow">{brief.title}</b>
                            <ChevronRight size={15} />
                          </span>
                          <span className="line receipt-meta">
                            {brief.project} · 查看需求
                          </span>
                        </button>
                      )}
                      {job && (
                        <button
                          className="receipt"
                          onClick={() => openJob(job)}
                        >
                          <span className="line">
                            <ClipboardList size={16} className="accent" />
                            <span className="muted">#{job.id}</span>
                            <b className="grow">{job.name}</b>
                            <Badge stage={job.stage} />
                          </span>
                          <span className="line receipt-meta">
                            <Users size={14} />
                            {rooms.find((r) => r.id === job.roomId)?.name ??
                              "任务"}
                            <span>·</span>
                            {job.source}
                            <span className="grow" />
                            <span className="accent line">
                              查看任务
                              <ChevronRight size={14} />
                            </span>
                          </span>
                        </button>
                      )}
                      <div className="line turn-actions">
                        <IconButton
                          title="复制回复"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(line.body);
                              notify("已复制回复");
                            } catch {
                              notify("请手动复制");
                            }
                            window.setTimeout(() => notify(""), 1800);
                          }}
                        >
                          <Copy />
                        </IconButton>
                        <IconButton
                          title="引用回复"
                          onClick={() =>
                            edit(
                              "> " +
                                line.body.slice(0, 600) +
                                "\n\n" +
                                chat.draft,
                            )
                          }
                        >
                          <Reply />
                        </IconButton>
                        {!room && (
                          <IconButton
                            title="从本轮创建新会话"
                            onClick={() =>
                              newChat(
                                "> 提问 · " +
                                  chat.lines[i - 1]?.body +
                                  "\n\n> 回复 · " +
                                  line.body +
                                  "\n\n",
                              )
                            }
                          >
                            <GitFork />
                          </IconButton>
                        )}
                        <IconButton
                          title="回到本轮提问"
                          onClick={() =>
                            feed.current
                              ?.querySelectorAll("article")
                              .item(Math.max(0, i - 1))
                              ?.scrollIntoView({
                                block: "start",
                              })
                          }
                        >
                          <ArrowUp />
                        </IconButton>
                        <small>{line.at}</small>
                        {!native && (
                          <IconButton
                            title="打开终端"
                            onClick={() => {
                              mode(true);
                              ask(false);
                            }}
                          >
                            <Terminal />
                          </IconButton>
                        )}
                        {feedback && i === chat.lines.length - 1 && (
                          <small role="status">{feedback}</small>
                        )}
                      </div>
                    </div>
                  </article>
                ) : (
                  <article key={i} className="mine">
                    <p>{line.body}</p>
                    <div className="line">
                      {!room && (
                        <button
                          onClick={() => assign(line.body)}
                          title="转为任务"
                        >
                          <ClipboardList size={12} />
                          转为任务
                        </button>
                      )}
                      <small>{line.at}</small>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          <ChatComposer
            chat={chat}
            room={room}
            person={person}
            people={people}
            settings={settings}
            openMember={openMember}
            replyMode={replyMode}
            update={update}
            members={members}
            chosen={chosen}
            confirm={confirm}
            ask={ask}
            mentions={mentions}
            show={show}
            native={native}
            available={available}
            edit={edit}
            submit={submit}
          />
        </SegmentedTabPanel>
        <SegmentedTabPanel
          id="talk"
          tab="terminal"
          active={terminal}
          className={terminal ? "term" : "hidden"}
        >
          <div className="line">
            <Terminal size={16} />
            {available && manual && !chat.lines.length && (
              <button onClick={() => update({ native: true })}>原生聊天</button>
            )}
            {seat.host} / {seat.tool} · {chat.project || "普通聊天"}
            <span className="grow" />
            {room && (
              <Select
                label="终端成员"
                value={seat.id}
                options={members.map((p) => [p.id, p.name])}
                set={(id) => {
                  update({ seat: id });
                  type("");
                }}
              />
            )}
          </div>
          <div className="term-log">
            {chat.lines
              .filter((l) => !l.from || l.from === seat.id)
              .map((l, i) => (
                <p key={i}>
                  <strong>{l.name ?? "›"}</strong> {l.body}
                </p>
              ))}
          </div>
          <label className="line">
            <b>›</b>
            <input
              aria-label="模拟终端输入"
              placeholder="继续会话，演示内容不会执行"
              value={termDraft}
              onChange={(e) => type(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing)
                  submit(true);
              }}
            />
          </label>
        </SegmentedTabPanel>
      </section>
      {details && (
        <aside className="inspector">
          <header className="line">
            <h2 className="grow">会话详情</h2>
            <IconButton title="设置" onClick={settings}>
              <Settings2 />
            </IconButton>
          </header>
          <section>
            <h3>{room ? "群成员 · " + members.length : "当前 Bot"}</h3>
            {members.map((m) => (
              <div className="line profile" key={m.id}>
                <Face />
                <div className="grow">
                  <b>{m.name}</b>
                  <small>
                    {m.host} · {m.tool}
                  </small>
                </div>
              </div>
            ))}
            {room ? (
              <small>派单从本群选择执行人和核验人。</small>
            ) : (
              <p>{person.role}</p>
            )}
          </section>
          <section>
            <h3>上下文</h3>
            <div className="line profile">
              <FolderOpen size={16} />
              {chat.project || "普通聊天"}
            </div>
            <small>
              {chat.context === false
                ? "本轮关闭记忆"
                : room
                  ? "各成员使用自己的记忆"
                  : [person.notes?.[chat.project], person.memory]
                      .filter(Boolean)
                      .join(" ") || "暂无长期记忆"}
            </small>
          </section>
          <section>
            <h3>任务</h3>
            <button className="row" onClick={teamPage}>
              <ClipboardList size={15} />
              查看全部任务
              <ChevronRight size={15} />
            </button>
          </section>
          {active && (
            <section>
              <h3>关联任务</h3>
              <button className="joblink" onClick={() => openJob(active)}>
                <Badge stage={active.stage} />
                <p>
                  #{active.id} {active.name}
                </p>
                <small className="line">
                  <Clock3 size={13} />
                  查看执行记录 <ArrowRight size={14} />
                </small>
              </button>
            </section>
          )}
        </aside>
      )}
    </>
  );
}
