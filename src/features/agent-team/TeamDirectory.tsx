import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search,
  MessageSquareText,
  Settings2,
  Send,
  ClipboardCheck,
  CalendarClock,
  UserRoundPlus,
} from "lucide-react";
import { workbenchModules } from "../../app/product/workbench";
import { Face, MemberLine } from "./parts";
import { useText } from "./text";
import { BotDirectory } from "./BotDirectory";
import { leaderId, type Book } from "./model";
import type { Go, View } from "./AgentTeam";

export function Directory({
  book,
  view,
  go,
}: {
  book: Book;
  view: View;
  go: Go;
}) {
  const t = useText();
  const nav = useNavigate();
  const pending = book.runs.filter((r) => r.state === "review");

  const [search, filter] = useState("");
  const match = (text: string) =>
    text.toLowerCase().includes(search.trim().toLowerCase());
  const reviews = pending.filter((r) => match(r.title));
  const showTeam = match(book.team + " " + t("team"));

  const people = book.people.filter(
    (p) =>
      p.team &&
      match(
        p.name +
          " " +
          p.role +
          " " +
          p.tool +
          " " +
          (p.machine?.name ?? t("local")),
      ),
  );
  function select(next: View) {
    filter("");
    go(next, true);
  }
  return (
    <BotDirectory
      selected="team"
      pending={pending.length}
      action={
        <>
          <button
            className="app-button-ghost"
            title={t("teamSettings")}
            onClick={() => go({ screen: "teamSettings" })}
          >
            <Settings2 size={16} />
          </button>
          <button
            className="app-button-ghost"
            title={t("assignTeam")}
            onClick={() => go({ screen: "assign", member: leaderId })}
          >
            <Send size={15} />
          </button>
        </>
      }
    >
      <div className="at-line at-search">
        <Search size={14} />
        <input
          className="at-fill"
          type="search"
          aria-label={t("search")}
          value={search}
          placeholder={t("search")}
          onChange={(e) => filter(e.target.value)}
        />
      </div>
      {showTeam && (
        <button
          className="at-row"
          aria-current={
            view.screen === "team" || view.screen === "teamSettings"
              ? "page"
              : undefined
          }
          onClick={() => select({ screen: "team" })}
        >
          <Face kind="team" />
          <span className="at-fill">
            <strong>{book.team}</strong>
            <small>{t("team")}</small>
          </span>
          <small>{book.people.filter((p) => p.team).length}</small>
        </button>
      )}
      {!!people.length && (
        <h3>
          {t("squadMembers")} · {people.length}
        </h3>
      )}
      {people.map((p) => (
        <div key={p.id} className="at-line at-member">
          <button
            className="at-row"
            aria-current={view.member === p.id ? "page" : undefined}
            onClick={() => select({ screen: "home", member: p.id })}
          >
            <MemberLine person={p} />
          </button>
          <button
            className="app-button-ghost"
            title={t("chat") + " · " + p.name}
            onClick={() => go({ screen: "chat", member: p.id })}
          >
            <MessageSquareText size={15} />
          </button>
        </div>
      ))}
      {!people.length && !showTeam && !reviews.length && <p>{t("empty")}</p>}
      {!!reviews.length && (
        <h3>
          {t("review")} · {reviews.length}
        </h3>
      )}
      {reviews.map((r) => (
        <button
          key={r.id}
          className="at-row"
          onClick={() => go({ screen: "run", run: r.id })}
        >
          <ClipboardCheck size={15} />
          <span className="at-fill" title={r.title}>
            {r.title}
          </span>
        </button>
      ))}
      <div className="at-nav-footer">
        <button className="at-row" onClick={() => go({ screen: "add" })}>
          <UserRoundPlus size={15} />
          {t("add")}
        </button>
        <button
          className="at-row"
          onClick={() => nav(workbenchModules.automation.path)}
        >
          <CalendarClock size={15} />
          {t("plans")}
        </button>
      </div>
    </BotDirectory>
  );
}
