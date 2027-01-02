import { useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronRight,
  History,
  MessagesSquare,
  Pin,
  PinOff,
  Plus,
  Search,
  SquarePen,
  UsersRound,
  X,
} from "lucide-react";
import { CardActionMenu } from "../../../src/components/CardActionMenu";
import { BotIcon } from "../../../src/components/BotIcon";
import {
  chatIdentityFor,
  matchesChat,
} from "../../../src/features/agent-team/chatMachines";
import { ChatIdentity } from "../../../src/features/agent-team/ChatIdentity";
import { useText } from "../../../src/features/agent-team/text";
import { IconButton } from "./parts";
import type { Chat, Person, Room } from "./model";

type Props = {
  people: Person[];
  rooms: Room[];
  threads: Chat[];
  active?: string;
  managing: boolean;
  open: (id: string) => void;
  start: () => void;
  member: () => void;
  group: (room?: Room) => void;
  manage: () => void;
  select: (id: string) => void;
};

export function MixedChats({
  people,
  rooms,
  threads,
  active,
  managing,
  open,
  start,
  member,
  group,
  manage,
  select,
}: Props) {
  const [folded, fold] = useState(false);
  const [searching, search] = useState(false);
  const [query, filter] = useState("");
  const [pinned, pin] = useState(["coco"]);
  const [read, mark] = useState<string[]>(active ? [active] : []);
  const text = query.trim().toLowerCase();
  const t = useText();
  const describe = chatIdentityFor(
    people.map(({ id, name, host }) => ({
      id,
      name,
      machine: host === "本机" ? undefined : { id: host, name: host },
    })),
    t,
  );
  const participants = new Set(threads.map((thread) => thread.owner));
  const entries = [
    ...people.filter((person) => participants.has(person.id)),
    ...rooms,
  ]
    .map((item) => {
      const at = threads.findIndex((th) => th.owner === item.id);
      const unread =
        read.includes(item.id) || item.id === active
          ? 0
          : item.id === "dev-room"
            ? 2
            : item.id === "builder"
              ? 1
              : 0;
      return {
        ...item,
        identity: describe(item),
        at: at < 0 ? Infinity : at,
        unread,
        pinned: pinned.includes(item.id),
      };
    })
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.at - b.at);
  const visible = entries.filter(({ identity }) => matchesChat(identity, text));
  const recent = threads.filter(
    (th) =>
      th.lines.length &&
      (th.title + " " + th.project).toLowerCase().includes(text),
  );
  const unread = entries.reduce((total, item) => total + item.unread, 0);
  function reset() {
    search(false);
    filter("");
  }
  return (
    <section className="ws-chats" aria-label="Bot 会话">
      <header className="line">
        <button
          className="ws-heading grow"
          aria-expanded={!folded}
          onClick={() => {
            fold(!folded);
            reset();
          }}
        >
          {folded ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          Bot
          {folded && unread > 0 && <span className="ws-count">{unread}</span>}
        </button>
        <button className="ws-manage" aria-pressed={managing} onClick={manage}>
          <UsersRound size={14} />
          成员管理
        </button>
        <IconButton
          title={searching ? "关闭搜索" : "搜索会话"}
          onClick={() => {
            if (searching) reset();
            else {
              search(true);
              fold(false);
            }
          }}
        >
          {searching ? <X /> : <Search />}
        </IconButton>
        <CardActionMenu
          label="新建"
          triggerClassName="icon"
          triggerIcon={<Plus size={16} />}
          actions={[
            {
              key: "chat",
              label: "新会话",
              icon: <SquarePen size={15} />,
              onSelect: start,
            },
            {
              key: "bot",
              label: "新建 Bot",
              icon: <BotIcon name="bot" size={16} />,
              onSelect: member,
            },
            {
              key: "room",
              label: "新建群聊",
              icon: <MessagesSquare size={15} />,
              onSelect: () => group(),
            },
          ]}
        />
      </header>
      {!folded && (
        <>
          {searching && (
            <div className="line search">
              <Search size={14} />
              <input
                autoFocus
                className="grow"
                type="search"
                placeholder={t("searchChats")}
                aria-label="搜索会话内容"
                value={query}
                onChange={(e) => filter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") reset();
                }}
              />
            </div>
          )}
          <div className="ws-chat-list">
            {visible.map((item) => {
              const room = "ids" in item;
              const busy = item.id === "reviewer";
              const action =
                (item.pinned ? "取消置顶" : "置顶") + " " + item.name;
              return (
                <div
                  key={item.id}
                  className="ws-conversation"
                  data-selected={active === item.id}
                >
                  <button
                    className="ws-open"
                    aria-current={active === item.id ? "page" : undefined}
                    onClick={() => {
                      mark((old) => [...new Set([...old, item.id])]);
                      reset();
                      open(item.id);
                    }}
                    title={item.name}
                  >
                    <span className={"ws-avatar " + (room ? "room" : item.id)}>
                      {room ? (
                        <MessagesSquare size={15} />
                      ) : (
                        <BotIcon name="bot" size={16} />
                      )}
                    </span>
                    <span className="sr-only">{room ? "群聊" : "单聊"}</span>
                    <ChatIdentity {...item.identity} />
                    {busy && (
                      <span
                        className="ws-pulse"
                        title="执行中"
                        role="img"
                        aria-label="执行中"
                      />
                    )}
                    {!!item.unread && (
                      <span
                        className="ws-count"
                        aria-label={item.unread + " 条未读"}
                      >
                        {item.unread}
                      </span>
                    )}
                  </button>
                  {room && (
                    <button
                      className="ws-group-members"
                      title={"管理 " + item.name + " 的群成员"}
                      aria-label={"管理 " + item.name + " 的群成员"}
                      aria-haspopup="dialog"
                      onClick={() => group(item)}
                    >
                      <UsersRound size={14} />
                      {item.ids.length}
                    </button>
                  )}
                  <button
                    className="ws-pin"
                    title={action}
                    aria-label={action}
                    aria-pressed={item.pinned}
                    onClick={() =>
                      pin((old) =>
                        item.pinned
                          ? old.filter((id) => id !== item.id)
                          : [item.id, ...old],
                      )
                    }
                  >
                    {item.pinned ? (
                      <>
                        <Pin className="ws-pinned" size={13} />
                        <PinOff className="ws-unpin" size={13} />
                      </>
                    ) : (
                      <Pin size={13} />
                    )}
                  </button>
                </div>
              );
            })}
            {searching && !!recent.length && (
              <>
                <h3 className="line">
                  <History size={13} />
                  最近会话
                </h3>
                {recent.map((th) => (
                  <button
                    key={th.id}
                    className="thread"
                    onClick={() => {
                      reset();
                      mark((old) => [...new Set([...old, th.owner])]);
                      select(th.id);
                    }}
                  >
                    <span className="grow">{th.title}</span>
                    <ArrowRight size={13} />
                  </button>
                ))}
              </>
            )}
            {!visible.length && !recent.length && (
              <p className="muted">没有匹配的会话</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
