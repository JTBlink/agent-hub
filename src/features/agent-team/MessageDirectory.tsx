import { useEffect, useState } from "react";
import {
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
import { useLocation, useNavigate } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";
import { useApp } from "../../context/AppContext";
import { BotIcon } from "../../components/BotIcon";
import { CardActionMenu } from "../../components/CardActionMenu";
import { chatThreads, initialMessage, messageIndex } from "./messages";
import { leaderId, type Book, type Room, type ProjectRef } from "./model";
import { useBook, workspace } from "./store";
import { useText } from "./text";
import { chatIdentityFor, matchesChat } from "./chatMachines";
import { ChatIdentity } from "./ChatIdentity";
import { RoomDialog } from "./RoomDialog";
import "./team.css";
import "./directory.css";

export default function MessageDirectory() {
  const { projects } = useApp();
  const { record, busy, error } = useBook();
  const t = useText();
  const role = t("defaultRole");
  useEffect(() => {
    if (!workspace.get().record && !workspace.get().error)
      void workspace.load(role);
  }, [role]);
  if (error)
    return (
      <button
        className="app-button-ghost"
        title={error}
        onClick={() => void workspace.load(role)}
      >
        {t("title")} · {t("reload")}
      </button>
    );
  if (!record) return <small className="p-2 text-muted">{t("loading")}</small>;
  return <Chats book={record.data} busy={!!busy} projects={projects} />;
}

function Chats({
  book,
  busy,
  projects,
}: {
  book: Book;
  busy: boolean;
  projects: ProjectRef[];
}) {
  const t = useText();
  const nav = useNavigate();
  const { pathname, search } = useLocation();
  const path = workbenchModules.messages.path;
  const params = new URLSearchParams(search);
  const current = initialMessage(book, params);
  const active =
    pathname === path && !params.has("members") && current.screen === "chat"
      ? "room" in current
        ? current.room
        : current.member
      : undefined;
  const [folded, fold] = useState(false);
  const [query, filter] = useState<string>();
  const [editing, edit] = useState<Room>();
  const text = query?.trim().toLowerCase() ?? "";
  const latest = messageIndex(book);
  const pinned = book.pinnedChats ?? [leaderId];
  const owners = new Set([
    leaderId,
    active,
    ...(book.openedBots ?? []),
    ...latest.keys(),
  ]);
  const describe = chatIdentityFor(book.people, t);
  const projectNames = new Map(projects.map((p) => [p.id, p.name]));
  const all = [
    ...book.people.filter((p) => owners.has(p.id) || pinned.includes(p.id)),
    ...book.rooms,
  ];
  const entries = all
    .map((item) => ({ item, identity: describe(item) }))
    .filter(({ identity }) => matchesChat(identity, text));
  const time = (id: string) => latest.get(id)?.messages.at(-1)?.at ?? 0;
  entries.sort(
    ({ item: a }, { item: b }) =>
      Number(pinned.includes(b.id)) - Number(pinned.includes(a.id)) ||
      time(b.id) - time(a.id),
  );
  const recent =
    query === undefined
      ? []
      : chatThreads(book)
          .filter((th) =>
            [
              th.title,
              projectNames.get(th.projectId),
              all.find((o) => o.id === th.owner)?.name,
            ]
              .join(" ")
              .toLowerCase()
              .includes(text),
          )
          .slice(0, 12);
  const open = (id: string, thread?: string) => {
    const to = new URLSearchParams(
      book.rooms.some((r) => r.id === id) ? { room: id } : { member: id },
    );
    if (thread !== undefined) to.set("thread", thread);
    filter(undefined);
    nav(path + "?" + to, { replace: pathname === path });
  };
  const toggle = (id: string) =>
    void workspace
      .change((b) => ({
        ...b,
        pinnedChats: pinned.includes(id)
          ? pinned.filter((i) => i !== id)
          : [id, ...pinned],
      }))
      .catch(() => {});
  return (
    <section className="bot-chats" aria-label={t("botChats")}>
      <header>
        <button
          className="bot-heading"
          aria-expanded={!folded}
          onClick={() => {
            fold(!folded);
            filter(undefined);
          }}
        >
          {folded ? <ChevronRight /> : <ChevronDown />}
          {t("title")}
        </button>
        <button
          aria-pressed={pathname === path && params.has("members")}
          onClick={() => nav(path + "?members=1")}
        >
          <UsersRound />
          {t("manageBots")}
        </button>
        <button
          title={t(query === undefined ? "findChats" : "closeSearch")}
          aria-label={t(query === undefined ? "findChats" : "closeSearch")}
          onClick={() => {
            fold(false);
            filter(query === undefined ? "" : undefined);
          }}
        >
          {query === undefined ? <Search /> : <X />}
        </button>
        <CardActionMenu
          label={t("create")}
          triggerClassName="h-6 w-6"
          triggerIcon={<Plus />}
          actions={[
            {
              key: "chat",
              label: t("newChat"),
              icon: <SquarePen size={15} />,
              onSelect: () => open(active ?? leaderId, ""),
            },
            {
              key: "bot",
              label: t("add"),
              icon: <BotIcon name="bot" size={15} />,
              onSelect: () => nav(path + "?members=1&add=1"),
            },
            {
              key: "room",
              label: t("newRoom"),
              icon: <MessagesSquare size={15} />,
              onSelect: () => nav(path + "?newGroup=1"),
            },
          ]}
        />
      </header>
      {!folded && (
        <>
          {query !== undefined && (
            <input
              autoFocus
              type="search"
              className="app-input"
              aria-label={t("findChats")}
              placeholder={t("searchChats")}
              value={query}
              onChange={(e) => filter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") filter(undefined);
              }}
            />
          )}
          <div className="bot-list">
            {entries.map(({ item, identity }) => {
              const room = "ids" in item;
              const fixed = pinned.includes(item.id);
              const label =
                t(fixed ? "unpinChat" : "pinChat") + " " + item.name;
              const sending = latest
                .get(item.id)
                ?.messages.at(-1)
                ?.deliveries.some((d) => d.state === "sending");
              return (
                <div
                  key={item.id}
                  className="bot-row"
                  data-selected={active === item.id}
                >
                  <button
                    className="bot-open"
                    aria-current={active === item.id ? "page" : undefined}
                    title={item.name}
                    onClick={() => open(item.id)}
                  >
                    <span
                      className={
                        "bot-avatar " +
                        (room
                          ? "is-room"
                          : item.id === leaderId
                            ? "is-leader"
                            : "")
                      }
                    >
                      {room ? (
                        <MessagesSquare size={15} />
                      ) : (
                        <BotIcon name="bot" size={16} />
                      )}
                    </span>
                    <span className="sr-only">
                      {t(room ? "rooms" : "direct")}
                    </span>
                    <ChatIdentity {...identity} />
                    {sending && (
                      <span
                        aria-label={t("sending")}
                        role="status"
                        className="ml-auto h-3 w-3 shrink-0 animate-spin rounded-full border-2 border-accent border-l-transparent"
                      />
                    )}
                  </button>
                  {room && (
                    <button
                      title={t("groupMembers") + " · " + item.name}
                      aria-label={t("groupMembers") + " · " + item.name}
                      onClick={() => edit(item)}
                    >
                      <UsersRound />
                      {item.ids.length}
                    </button>
                  )}
                  <button
                    disabled={busy}
                    className="bot-pin"
                    aria-pressed={fixed}
                    aria-label={label}
                    title={label}
                    onClick={() => toggle(item.id)}
                  >
                    {fixed ? (
                      <>
                        <Pin className="pin-on" />
                        <PinOff className="pin-off" />
                      </>
                    ) : (
                      <Pin />
                    )}
                  </button>
                </div>
              );
            })}
            {!!recent.length && <h3>{t("recents")}</h3>}
            {recent.map((th) => (
              <button
                className="bot-recent"
                key={th.id}
                title={th.title}
                onClick={() => open(th.owner, th.id)}
              >
                <History />
                <span className="truncate">{th.title}</span>
                <small className="truncate">
                  {projectNames.get(th.projectId)}
                </small>
              </button>
            ))}
            {!entries.length && !recent.length && (
              <p className="p-2 text-muted">{t("empty")}</p>
            )}
          </div>
        </>
      )}
      {editing && (
        <RoomDialog
          book={book}
          room={editing}
          close={() => edit(undefined)}
          removed={() => {
            edit(undefined);
            if (active === editing.id) open(leaderId);
          }}
        />
      )}
    </section>
  );
}
