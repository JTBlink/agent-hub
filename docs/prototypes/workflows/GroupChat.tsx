import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  ClipboardList,
  Forward,
  MessagesSquare,
  Settings2,
  Users,
  Workflow,
  X,
} from "lucide-react";
import { Avatar } from "./AgentProfile";
import { available, hosts, type Member, type Ticket } from "./agentData";
import {
  exchange,
  now,
  roster,
  type Post,
  type Room,
  type ResultLink,
} from "./groupData";
import { GroupComposer } from "./GroupComposer";
import { GroupActionPage, type GroupAction } from "./GroupPages";
import "./group-chat.css";

type Props = {
  room: Room;
  people: Member[];
  tickets: Ticket[];
  details: boolean;
  showDetails: (v: boolean) => void;
  change: (r: Room) => void;
  settings: () => void;
  create: (
    room: Room,
    kind: ResultLink["kind"],
    owner: Member,
    title: string,
    body: string,
  ) => ResultLink;
  open: (link: ResultLink) => void;
};
function Message({
  post,
  forward,
  open,
}: {
  post: Post;
  forward?: () => void;
  open: (link: ResultLink) => void;
}) {
  const { author, text, at, note, link } = post;
  if (link)
    return (
      <button className="line gc-result" onClick={() => open(link)}>
        {link.kind === "工作流" ? (
          <Workflow size={15} />
        ) : (
          <ClipboardList size={15} />
        )}
        {link.kind} · {link.name}
        <ArrowUpRight size={14} />
      </button>
    );
  return (
    <article className={author ? "gc-post" : "gc-post gc-mine"}>
      {author && <Avatar person={author} size={33} />}
      <div>
        <div className="line gc-byline">
          {author && (
            <>
              <b>{author.name}</b>
              <small>
                {hosts[author.host].split(" · ")[0]} · {author.tool}
              </small>
            </>
          )}
          <small>{at}</small>
        </div>
        <p>{text}</p>
        {note && <small>{note}</small>}
        {forward && (
          <button
            className="line gc-forward"
            title={"让" + author?.name + "交接这条消息"}
            onClick={forward}
          >
            <Forward size={13} />
            接力
          </button>
        )}
      </div>
    </article>
  );
}
export function GroupChat({
  room,
  people,
  tickets,
  details,
  showDetails,
  change,
  settings,
  create,
  open,
}: Props) {
  const [actionPage, set] = useState<{ action: GroupAction; post?: Post }>();
  const group = roster(room, people);
  const stream = useRef<HTMLDivElement>(null);
  const online = group.filter(available);
  const links = room.posts.flatMap((p) => (p.link ? [p.link] : []));
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [room.posts]);
  function send(text: string) {
    change({
      ...room,
      draft: "",
      posts: [
        ...room.posts,
        ...exchange(text, group, tickets, { replyTo: room.replyTo }),
      ],
    });
  }
  function mention(m: Member) {
    change({ ...room, draft: room.draft + "@" + m.name + " " });
    if (window.innerWidth < 1120) showDetails(false);
    document
      .querySelector<HTMLTextAreaElement>(".gc-compose textarea")
      ?.focus();
  }
  function submit(owner: Member, title: string, body: string) {
    if (!actionPage) return;
    const { action, post } = actionPage;
    if (action === "接力") {
      const author = group.find((m) => m.id === post?.author?.id);
      if (!author || !available(author)) return;
      change({
        ...room,
        posts: [
          ...room.posts,
          ...exchange("@" + owner.name + " " + body, group, tickets, {
            author,
            target: owner,
          }),
        ],
      });
    } else {
      const link = create(room, action, owner, title, body);
      change({
        ...room,
        posts: [...room.posts, { text: title, at: now(), link }],
      });
    }
    set(undefined);
  }
  if (actionPage)
    return (
      <GroupActionPage
        action={actionPage.action}
        post={actionPage.post}
        group={group}
        room={room}
        close={() => set(undefined)}
        submit={submit}
      />
    );
  return (
    <>
      <main className="gc-main" aria-label="群聊">
        <header className="gc-head line">
          <span className="gc-icon">
            <MessagesSquare size={20} />
          </span>
          <div className="grow">
            <h1>{room.name}</h1>
            <small>
              {group.length} 位成员 · {online.length} 在线 ·{" "}
              {new Set(group.map((m) => m.host)).size} 台机器
            </small>
          </div>
          <button
            className="app-button-ghost"
            title="群成员"
            aria-pressed={details}
            onClick={() => showDetails(!details)}
          >
            <Users size={16} />
          </button>
          <button
            className="app-button-ghost"
            title="群聊设置"
            onClick={settings}
          >
            <Settings2 size={16} />
          </button>
        </header>
        <div className="gc-scroll" role="log" ref={stream} aria-label="群消息">
          {!room.posts.length ? (
            <div className="gc-welcome">
              <MessagesSquare size={30} />
              <h2>开始讨论</h2>
              <p>用 @ 点名成员，或在输入框下方选择谁来回复。</p>
            </div>
          ) : (
            room.posts.map((post, i) => (
              <Message
                key={i}
                post={post}
                open={open}
                forward={
                  group.some((m) => m.id === post.author?.id && available(m))
                    ? () => set({ action: "接力", post })
                    : undefined
                }
              />
            ))
          )}
        </div>
        <div className="gc-actions line wrap">
          <button
            disabled={!room.posts.length}
            className="line"
            onClick={() => set({ action: "工单" })}
          >
            <ClipboardList size={14} />
            转为工单
          </button>
          <button
            disabled={!room.posts.length}
            className="line"
            onClick={() => set({ action: "工作流" })}
          >
            <Workflow size={14} />
            转为工作流
          </button>
          <button
            disabled={!room.posts.length}
            className="line"
            onClick={() => set({ action: "任务" })}
          >
            <ArrowUpRight size={15} />
            分派任务
          </button>
        </div>
        <GroupComposer
          people={group}
          replyTo={room.replyTo}
          setReplyTo={(replyTo) => change({ ...room, replyTo })}
          draft={room.draft}
          edit={(draft) => change({ ...room, draft })}
          send={send}
        />
      </main>
      {details && (
        <>
          <aside className="ag-chat gc-details" aria-label="群成员与产出">
            <div className="ag-bar line">
              <h2 className="grow">群成员 · {group.length}</h2>
              <button
                className="app-button-ghost"
                title="关闭群成员"
                onClick={() => showDetails(false)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="gc-roster">
              {group.map((m) => (
                <button
                  key={m.id}
                  className="ag-member line"
                  onClick={() => mention(m)}
                  title={"提及 " + m.name}
                >
                  <Avatar person={m} />
                  <span className="grow">
                    <b>{m.name}</b>
                    <small>
                      {hosts[m.host]} · {m.tool}
                    </small>
                  </span>
                  <span
                    title={available(m) ? "在线" : "离线"}
                    className={"ag-light " + (available(m) ? "" : "off")}
                  />
                </button>
              ))}
              <button className="app-button-secondary" onClick={settings}>
                管理成员
              </button>
            </div>
            <div className="gc-links">
              <h2>群聊产出</h2>
              {!links.length ? (
                <p>从讨论创建的工单、工作流和任务会显示在这里。</p>
              ) : (
                links.map((link, i) => (
                  <button className="line" key={i} onClick={() => open(link)}>
                    <span className="grow">
                      {link.kind} · {link.name}
                    </span>
                    <ArrowUpRight size={14} />
                  </button>
                ))
              )}
            </div>
          </aside>
        </>
      )}
    </>
  );
}
