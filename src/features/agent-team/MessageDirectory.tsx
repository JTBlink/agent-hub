import { useState } from "react";
import {
  MessageSquarePlus,
  Search,
  Clock3,
  SquarePen,
  Plus,
  Settings2,
  UserRoundPlus,
} from "lucide-react";
import { BotDirectory } from "./BotDirectory";
import { Face } from "./parts";
import { useText } from "./text";
import type { Book, ProjectRef } from "./model";
import { chatThreads, messageIndex } from "./messages";
export function MessageDirectory({
  book,
  projects,
  active,
  chatSearch,
  open,
  create,
  add,
  profile,
}: {
  book: Book;
  projects: ProjectRef[];
  active?: string;
  chatSearch: () => string;
  open: (id: string, group: boolean, thread?: string) => void;
  create: () => void;
  add: () => void;
  profile: (id: string) => void;
}) {
  const t = useText();
  const [query, search] = useState("");
  const [adding, expand] = useState(false);
  const recent = chatThreads(book)
    .filter((th) => th.title.toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 8);
  const latest = messageIndex(book);
  const time = (id: string) => latest.get(id)?.messages.at(-1)?.at ?? 0;
  function section(group: boolean) {
    const entries = (group ? book.rooms : book.people)
      .map((item) => {
        const thread = latest.get(item.id);
        const project = projects.find((p) => p.id === thread?.projectId);
        const caption =
          project?.name ??
          ("ids" in item
            ? t("membersCount").replace("{n}", String(item.ids.length))
            : (item.machine?.name ?? t("local")));
        return { name: item.name, id: item.id, caption, at: time(item.id) };
      })
      .filter((item) =>
        (item.name + " " + item.caption)
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )
      .sort((a, b) => b.at - a.at);
    if (!entries.length) return null;
    return (
      <>
        <h3>{t(group ? "rooms" : "direct")}</h3>
        {entries.map(({ id, name, caption, at }) => (
          <div className="at-line at-member" key={id}>
            <button
              className="at-row"
              aria-current={active === id ? "page" : undefined}
              onClick={() => {
                search("");
                open(id, group);
              }}
            >
              <Face kind={group ? "room" : "agent"} />
              <span className="at-fill">
                <strong>{name}</strong>
                <small>{caption}</small>
              </span>
              {at > 0 && (
                <small title={new Date(at).toLocaleString()}>
                  {new Date(at).toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                    hour12: false,
                  })}
                </small>
              )}
            </button>
            {!group && (
              <button
                className="app-button-ghost"
                title={name + " · " + t("settings")}
                onClick={() => profile(id)}
              >
                <Settings2 size={15} />
              </button>
            )}
          </div>
        ))}
      </>
    );
  }
  const rooms = section(true),
    direct = section(false);
  return (
    <BotDirectory
      selected="chat"
      chatSearch={chatSearch}
      pending={book.runs.filter((r) => r.state === "review").length}
      action={
        <>
          <button
            className="app-button-ghost"
            title={t("newChat")}
            onClick={() =>
              open(
                active ?? book.people[0].id,
                book.rooms.some((r) => r.id === active),
                "",
              )
            }
          >
            <SquarePen size={16} />
          </button>
          <button
            className="app-button-ghost"
            title={t("create")}
            aria-expanded={adding}
            onClick={() => expand(!adding)}
          >
            <Plus size={17} />
          </button>
        </>
      }
    >
      {adding && (
        <div className="at-stack">
          <button
            className="at-row"
            onClick={() => {
              expand(false);
              add();
            }}
          >
            <UserRoundPlus size={16} />
            {t("add")}
          </button>
          <button
            className="at-row"
            onClick={() => {
              expand(false);
              create();
            }}
          >
            <MessageSquarePlus size={16} />
            {t("newRoom")}
          </button>
        </div>
      )}
      <div className="at-line at-search">
        <Search size={14} />
        <input
          className="at-fill"
          type="search"
          placeholder={t("searchChats")}
          aria-label={t("searchChats")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      {direct}
      {rooms}
      {!direct && !rooms && !recent.length && <p>{t("empty")}</p>}
      {!!recent.length && (
        <details open className="at-recents">
          <summary>{t("recents")}</summary>
          {recent.map((th) => (
            <button
              key={th.id}
              className="at-row"
              title={th.title}
              onClick={() =>
                open(
                  th.owner,
                  book.rooms.some((r) => r.id === th.owner),
                  th.id,
                )
              }
            >
              <Clock3 size={14} />
              <span className="at-fill">{th.title}</span>
            </button>
          ))}
        </details>
      )}
      {!adding && (
        <div className="at-nav-footer">
          <button className="at-row" onClick={create}>
            <MessageSquarePlus size={16} />
            {t("newRoom")}
          </button>
        </div>
      )}
    </BotDirectory>
  );
}
