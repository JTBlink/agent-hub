import { useState } from "react";
import { MessageSquareText, Plus, Search, Settings2 } from "lucide-react";
import { Page, MemberLine } from "./parts";
import { useText } from "./text";
import type { Book, ProjectRef } from "./model";
import type { Go } from "./AgentTeam";
import { workspace } from "./store";
export function MemberManager({
  book,
  projects,
  go,
  back,
}: {
  book: Book;
  projects: ProjectRef[];
  go: Go;
  back: () => void;
}) {
  const t = useText();
  const [query, search] = useState("");
  const text = query.trim().toLowerCase();
  async function open(id: string) {
    if (!book.openedBots?.includes(id)) {
      await workspace.change((b) => ({
        ...b,
        openedBots: [...(b.openedBots ?? []), id],
      }));
    }
    go({ screen: "chat", member: id });
  }
  return (
    <Page
      title={t("manageBots")}
      back={back}
      action={
        <button
          className="app-button-primary"
          onClick={() => go({ screen: "add" })}
        >
          <Plus size={15} />
          {t("add")}
        </button>
      }
    >
      <h2>
        {t("allAgents")} · {book.people.length}
      </h2>
      <label className="at-line">
        <Search size={15} />
        <input
          className="app-input at-fill"
          type="search"
          placeholder={t("findBot")}
          aria-label={t("findBot")}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="at-list">
        {book.people.flatMap((p) => {
          const names = p.links
            .map(
              (l) =>
                projects.find((pr) => pr.id === l.projectId)?.name ?? l.path,
            )
            .join(" · ");
          if (
            ![p.name, p.role, p.machine?.name ?? t("local"), p.tool, names]
              .join(" ")
              .toLowerCase()
              .includes(text)
          )
            return [];
          return (
            <div className="at-row bot-profile flex-wrap" key={p.id}>
              <button
                className="at-line at-fill"
                onClick={() => go({ screen: "edit", member: p.id })}
              >
                <MemberLine person={p} />
              </button>
              <span className="at-fill">
                <span className="line-clamp-2" title={p.role}>
                  {p.role}
                </span>
                <small title={names} className="block truncate">
                  {names || t("noProjectsLinked")}
                </small>
              </span>
              <button
                className="app-button-ghost"
                title={t("chat") + " · " + p.name}
                aria-label={t("chat") + " · " + p.name}
                onClick={() => void open(p.id).catch(() => {})}
              >
                <MessageSquareText size={16} />
              </button>
              <button
                className="app-button-secondary"
                onClick={() => go({ screen: "edit", member: p.id })}
                aria-label={t("edit") + " · " + p.name}
              >
                <Settings2 size={14} />
                {t("settings")}
              </button>
            </div>
          );
        })}
        <p className="hidden only:block">{t("empty")}</p>
      </div>
    </Page>
  );
}
