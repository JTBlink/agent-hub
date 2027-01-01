import { useState } from "react";
import { MessageSquarePlus, Search } from "lucide-react";
import { Face } from "./parts";
import { useText } from "./text";
import type { Book, ProjectRef } from "./model";
import { messageIndex } from "./messages";
export function MessageDirectory({
  book,
  projects,
  active,
  open,
  create,
}: {
  book: Book;
  projects: ProjectRef[];
  active?: string;
  open: (id: string, group: boolean) => void;
  create: () => void;
}) {
  const t = useText();
  const [query, search] = useState("");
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
          <button
            className="at-row"
            key={id}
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
        ))}
      </>
    );
  }
  const rooms = section(true),
    direct = section(false);
  return (
    <nav className="at-nav" aria-label={t("messages")}>
      <div className="at-line">
        <h2 className="at-fill">{t("messages")}</h2>
        <button
          className="app-button-ghost"
          title={t("newRoom")}
          aria-label={t("newRoom")}
          onClick={create}
        >
          <MessageSquarePlus size={16} />
        </button>
      </div>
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
      {rooms}
      {direct}
      {!direct && !rooms && <p>{t("empty")}</p>}
    </nav>
  );
}
