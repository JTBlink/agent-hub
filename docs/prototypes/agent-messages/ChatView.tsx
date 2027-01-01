import { WorkspaceTabStrip } from "../../../src/components/WorkspaceTabStrip";
import {
  sessionProviders,
  terminalProvider,
} from "../../../src/lib/terminalAgents";
import "../../../src/features/agent-team/chat.css";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  Copy,
  AtSign,
  ChevronRight,
  ClipboardList,
  Clock3,
  FolderOpen,
  MessageSquare,
  PanelRight,
  Plus,
  Settings2,
  Terminal,
  Users,
  SlidersHorizontal,
  CornerDownRight,
  Check,
} from "lucide-react";
import {
  SegmentedTabs,
  SegmentedTabPanel,
} from "../../../src/components/SegmentedTabs";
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
  chat: Chat;
  room?: Room;
  person: Person;
  people: Person[];
  jobs: Job[];
  team: string;
  update: (patch: Partial<Chat>) => void;
  newChat: () => void;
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
  chat,
  room,
  person,
  people,
  jobs,
  team,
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
  const available = !room && person.host === "本机" && !!capabilities?.native;
  const native = chat.native ?? (available && !chat.lines.length);
  const manual = !native && !room && !capabilities?.history;
  const [view, mode] = useState(false);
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
  const [context, inspect] = useState(false);
  const [termDraft, type] = useState("");
  const [picker, pick] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null),
    feed = useRef<HTMLDivElement>(null);
  const members = room
    ? people.filter((p) => room.ids.includes(p.id))
    : [person];
  const seat = members.find((p) => p.id === chat.seat) ?? members[0];
  const name = room?.name ?? person.name;
  const chosen = room ? audience(chat.draft, room, people) : members;
  const active = chat.lines
    .map((l) => jobs.find((j) => j.id === l.job))
    .filter((j): j is Job => !!j)
    .at(-1);
  const projects = [...new Set(members.flatMap((m) => m.projects))];
  const edit = (draft: string) => {
    update({ draft });
    ask(false);
    show(!!room && draft.endsWith("@"));
  };
  const mention = (s: string) => {
    edit(chat.draft.replace(/[@＠]$/, "") + "@" + s + " ");
    input.current?.focus();
  };
  function submit(inTerm = false) {
    const text = (inTerm ? termDraft : chat.draft).trim(),
      targets = inTerm ? [seat] : chosen;
    if (!text || !targets) return;
    if (targets.length > 1 && !confirm) {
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
      const job = answer === true ? (active ?? jobs[0]) : undefined;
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
            : "收到。我会在" +
              (chat.project || "当前会话") +
              "里继续跟进。需要跟踪交付时，可以把这条消息转为小队任务。",
      };
    });
    update({
      native,
      lines: [...chat.lines, { body: text, at }, ...responses],
      draft: inTerm ? chat.draft : "",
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
          {room && <small>{members.length} 位成员</small>}
          {!native && !manual && (
            <SegmentedTabs
              id="talk"
              className="line mode-tools"
              buttonClassName="icon"
              labelClassName="sr-only"
              selected={terminal ? "term" : "chat"}
              label="会话视图"
              tabs={[
                {
                  id: "chat",
                  icon: (
                    <span title="聊天">
                      <MessageSquare size={16} />
                    </span>
                  ),
                  label: "聊天",
                },
                {
                  id: "term",
                  icon: (
                    <span title="终端">
                      <Terminal size={16} />
                    </span>
                  ),
                  label: "终端",
                },
              ]}
              onSelect={(m) => {
                mode(m === "term");
                ask(false);
              }}
            />
          )}
          <IconButton title="新会话" onClick={newChat}>
            <Plus />
          </IconButton>
          <IconButton
            title={room ? "群聊设置" : "Agent 设置"}
            onClick={settings}
          >
            <Settings2 />
          </IconButton>
          <IconButton title="会话详情" active={details} onClick={toggle}>
            <PanelRight />
          </IconButton>
        </header>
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
                            {team}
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
                      <button
                        onClick={() => assign(line.body)}
                        title="转为任务"
                      >
                        <CornerDownRight size={12} />
                        转为任务
                      </button>
                      <small>{line.at}</small>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          <div className="compose column">
            {confirm && (
              <div className="note line wrap">
                发送给 {chosen?.map((m) => m.name).join("、")}，每位成员分别消耗
                Token。
                <button className="accent" onClick={() => ask(false)}>
                  取消
                </button>
              </div>
            )}
            {context && (
              <div className="note">
                <b>本轮上下文</b>
                <p>
                  {chat.project || "普通聊天"} · 当前会话 {chat.lines.length}{" "}
                  条消息
                </p>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chat.context !== false}
                    onChange={(e) => update({ context: e.target.checked })}
                  />
                  使用成员的职责与长期记忆
                </label>
              </div>
            )}
            {picker && (
              <div className="choose">
                {["", ...projects].map((p) => (
                  <button
                    key={p}
                    onClick={() => {
                      update({ project: p });
                      pick(false);
                    }}
                  >
                    {p || "普通聊天"}
                    {p === chat.project && <Check size={14} />}
                  </button>
                ))}
              </div>
            )}
            {mentions && room && (
              <div className="choose">
                {[...members.map((m) => m.name), "所有人"].map((s) => (
                  <button key={s} onClick={() => mention(s)}>
                    @{s}
                  </button>
                ))}
              </div>
            )}
            <div className="editor">
              <textarea
                ref={input}
                rows={2}
                aria-label="消息内容"
                placeholder={
                  room ? "输入消息，@ 成员邀请回复…" : "给 " + name + " 发消息…"
                }
                value={chat.draft}
                onChange={(e) => edit(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    submit();
                  }
                  if (e.key === "Escape") {
                    ask(false);
                    show(false);
                    inspect(false);
                    pick(false);
                  }
                }}
              />
              <div className="line wrap">
                <button
                  className="subtle"
                  onClick={() => {
                    pick(!picker);
                    inspect(false);
                  }}
                >
                  <FolderOpen size={15} />
                  {chat.project || "普通聊天"}
                </button>
                {room ? (
                  <>
                    <IconButton
                      title="提及成员"
                      onClick={() => show(!mentions)}
                    >
                      <AtSign />
                    </IconButton>
                    <Select
                      label="回复方式"
                      value={room.replyTo}
                      options={[
                        ["mentions", "仅 @ 回复"],
                        ...members.map((m) => [m.id, m.name + " 回复"]),
                        ["all", "全员回复"],
                      ]}
                      set={(id) => {
                        replyMode(id);
                        ask(false);
                      }}
                    />
                  </>
                ) : null}
                <span className="grow" />
                <IconButton
                  title="本轮上下文"
                  active={context}
                  onClick={() => {
                    inspect(!context);
                    pick(false);
                  }}
                >
                  <SlidersHorizontal />
                </IconButton>
                {(room || !chosen) && (
                  <small className="hint">
                    {!chosen
                      ? "请检查提及的成员"
                      : room
                        ? chosen.length
                          ? chosen.map((p) => p.name).join(" · ")
                          : "仅记录消息"
                        : "Enter 发送"}
                  </small>
                )}
                {available &&
                !chat.lines.length &&
                tool?.id !== "custom_acp" ? (
                  <Select
                    label="执行模式"
                    value={native ? "原生聊天" : "终端托管"}
                    options={[["原生聊天"], ["终端托管"]]}
                    set={(value) => update({ native: value === "原生聊天" })}
                  />
                ) : (
                  native && <small>原生聊天</small>
                )}
                {!room && (
                  <button className="subtle" onClick={settings}>
                    {person.tool}
                  </button>
                )}
                <button
                  className="send"
                  aria-label={confirm ? "确认发送" : "发送"}
                  disabled={!chat.draft.trim() || !chosen}
                  onClick={() => submit()}
                >
                  {confirm ? "确认发送" : <ArrowUp size={18} />}
                </button>
              </div>
            </div>
            {!room && (
              <small className="line chat-env">
                {person.host} · {chat.project || "普通聊天"}
              </small>
            )}
          </div>
        </SegmentedTabPanel>
        <SegmentedTabPanel
          id="talk"
          tab="term"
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
            <h3>{room ? "群成员 · " + members.length : "当前 Agent"}</h3>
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
              <small>群成员与小队名单独立维护。</small>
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
          {!room && person.team && (
            <section>
              <h3>所属小队</h3>
              <button className="row" onClick={teamPage}>
                <Face kind="team" />
                <span className="grow">
                  <b>{team}</b>
                  <small>
                    自动化任务 · {person.id === "coco" ? "队长" : "成员"}
                  </small>
                </span>
                <ChevronRight size={15} />
              </button>
            </section>
          )}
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
