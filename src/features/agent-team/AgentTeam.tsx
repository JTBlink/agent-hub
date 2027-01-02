import { provider } from "./providers";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { initialMessage } from "./messages";
import { Directory } from "./TeamDirectory";
import MessageDirectory from "./MessageDirectory";
import { MemberManager } from "./MemberManager";
import { workbenchModules } from "../../app/product/workbench";
import { useNavigate, useLocation } from "react-router-dom";
import {
  ChevronRight,
  MessagesSquare,
  Settings2,
  Users,
  ArrowUpRight,
  Send,
  FolderOpen,
  CalendarClock,
  RefreshCw,
} from "lucide-react";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { useApp } from "../../context/AppContext";
import { getErrorMessage } from "../../lib/error";
import { DEFAULT_HERDR_SESSION } from "@app/herdr";
import { listMachines, type Machine } from "@app/herdr";
import { leaderId, type Book, type Profile, type ProjectRef } from "./model";
import { useBook, workspace } from "./store";
import { useText } from "./text";
import { Page, Face } from "./parts";
import { Conversation } from "./Conversation";
import { ProfileForm, RosterForm } from "./Members";
import { RunPage } from "./RunPage";
import { RunRows, Squad } from "./Tasks";
import "./team.css";

type Screen =
  | "members"
  | "home"
  | "add"
  | "edit"
  | "team"
  | "teamSettings"
  | "newRoom"
  | "editRoom"
  | "chat"
  | "assign"
  | "run";
export type View = {
  screen: Screen;
  member?: string;
  room?: string;
  run?: string;
  initial?: string;
  thread?: string;
};
export type Go = (view: View, replace?: boolean) => void;

function Home({
  book,
  person,
  projects,
  go,
}: {
  book: Book;
  person: Profile;
  projects: ProjectRef[];
  go: Go;
}) {
  const t = useText(),
    nav = useNavigate();
  const [archived, show] = useState(false);
  const recent = book.threads
    .filter(
      (th) =>
        th.owner === person.id && !book.runs.some((r) => r.thread === th.id),
    )
    .slice(0, 4);
  const runs = book.runs.filter(
    (r) =>
      (archived || r.state !== "archived") &&
      (person.id === leaderId ||
        book.threads
          .find((th) => th.id === r.thread)
          ?.messages.some((m) =>
            m.deliveries.some((d) => d.member === person.id),
          )),
  );
  const member = person.id;
  const edit = () => go({ screen: "edit", member });
  return (
    <Page
      title={person.name}
      action={
        <>
          <button
            className="app-button-ghost"
            title={t("edit")}
            aria-label={t("edit")}
            onClick={edit}
          >
            <Settings2 size={17} />
          </button>
          <button
            className="app-button-primary"
            onClick={() => go({ screen: "chat", member })}
          >
            <MessagesSquare size={15} />
            {t("chat")}
          </button>
        </>
      }
    >
      <div className="at-profile">
        <Face />
        <div className="at-fill">
          <h2>{member === leaderId ? t("assistant") : person.name}</h2>
          <p className="at-text">{person.role}</p>
          <small>
            {person.machine?.name ?? t("local")} · {provider(person.tool).label}
          </small>
        </div>
      </div>
      {person.team && (
        <button
          className="at-row at-card"
          onClick={() => go({ screen: "team" })}
        >
          <Users size={17} />
          <span className="at-fill">
            {book.team} · {member === leaderId ? t("leader") : t("member")}
          </span>
          {t("plans")}
          <ChevronRight size={14} />
        </button>
      )}
      <div className="at-line">
        <h2 className="at-fill">
          {t("projects")} · {person.links.length}
        </h2>
        <button className="at-link" onClick={edit}>
          {t("projectSettings")}
        </button>
      </div>
      {!person.links.length ? (
        <button className="at-row at-card" onClick={edit}>
          <FolderOpen size={17} />
          {t("setup")}
        </button>
      ) : (
        <div className="at-line">
          {person.links.map((l) => (
            <span className="at-chip" key={l.projectId}>
              {projects.find((p) => p.id === l.projectId)?.name ?? t("missing")}
            </span>
          ))}
        </div>
      )}
      <div className="at-line">
        <button
          className="app-button-secondary"
          onClick={() => go({ screen: "assign", member })}
        >
          <Send size={15} />
          {t("assign")}
        </button>
        <button
          className="app-button-secondary"
          onClick={() => go({ screen: "newRoom" })}
        >
          <MessagesSquare size={15} />
          {t("newRoom")}
        </button>
        <button className="at-link" onClick={() => nav("/automation")}>
          <CalendarClock size={15} />
          {t("manage")}
          <ArrowUpRight size={14} />
        </button>
      </div>
      {!!recent.length && (
        <>
          <h2>{t("history")}</h2>
          <div className="at-list">
            {recent.map((th) => (
              <button
                key={th.id}
                className="at-row"
                onClick={() => go({ screen: "chat", thread: th.id, member })}
              >
                <span className="at-fill">{th.title}</span>
                <small>
                  {projects.find((p) => p.id === th.projectId)?.name ??
                    t("missing")}
                </small>
              </button>
            ))}
          </div>
        </>
      )}
      <div className="at-line">
        <h2 className="at-fill">{t("runs")}</h2>
        <button className="at-link" onClick={() => show(!archived)}>
          {archived ? t("activeOnly") : t("includeArchived")}
        </button>
      </div>
      <RunRows runs={runs} open={(run) => go({ screen: "run", run })} />
    </Page>
  );
}

function Workspace({
  messages,
  book,
  projects,
  machines,
}: {
  book: Book;
  projects: ProjectRef[];
  machines: Machine[];
  messages: boolean;
}) {
  const t = useText();
  const side = useContext(SidebarVisibilityContext);
  const route = useNavigate();
  const location = useLocation();
  const [stack, navigate] = useState<View[]>(() => {
    const params = new URLSearchParams(location.search);
    if (messages && params.has("members")) {
      const stack: View[] = [{ screen: "members" }];
      const member = book.people.find((p) => p.id === params.get("edit"));
      if (member) stack.push({ screen: "edit", member: member.id });
      if (params.has("add")) stack.push({ screen: "add" });
      return stack;
    }
    if (messages) return [initialMessage(book, params)];
    const run = params.get("run");
    if (run && book.runs.some((row) => row.id === run))
      return [{ screen: "team" }, { screen: "run", run }];
    if (!params.has("member")) return [{ screen: "team" }];
    const member =
      book.people.find((p) => p.id === params.get("member"))?.id ?? leaderId;
    return [{ screen: "home", member }];
  });
  const selection = useRef<string | undefined>(undefined);
  const view = stack[stack.length - 1];
  const { member = leaderId, screen, room: roomId } = view;
  const home = (id: string) => {
    if (messages)
      route(
        workbenchModules["agent-team"].path +
          "?member=" +
          encodeURIComponent(id),
      );
    else navigate([{ screen: "home", member: id }]);
  };
  const go: Go = (page, replace = false) => {
    if (page.screen === "chat" || (!messages && page.screen === "newRoom")) {
      const params = new URLSearchParams();
      if (page.screen === "newRoom") params.set("newGroup", "1");
      if (page.member) params.set("member", page.member);
      if (page.room) params.set("room", page.room);
      if (page.thread !== undefined) params.set("thread", page.thread);
      route(workbenchModules.messages.path + "?" + params, {
        replace: messages,
      });
      return;
    }
    navigate((rows) => [...(replace ? [] : rows), page]);
  };
  const back = () => {
    if (stack.length > 1) navigate((rows) => rows.slice(0, -1));
    else home(member);
  };
  const person = book.people.find((p) => p.id === member) ?? book.people[0];
  const room = book.rooms.find((r) => r.id === roomId);
  const run = book.runs.find((r) => r.id === view.run);
  const directory = messages ? (
    side?.workspaceChats ? null : (
      <MessageDirectory />
    )
  ) : (
    <Directory view={view} book={book} go={go} />
  );
  function content() {
    if (screen === "members")
      return (
        <MemberManager
          book={book}
          projects={projects}
          go={go}
          back={() => go({ screen: "chat", member: leaderId })}
        />
      );
    if (screen === "team")
      return (
        <Squad
          book={book}
          back={back}
          settings={() => go({ screen: "teamSettings" })}
          open={(run) => go({ screen: "run", run })}
          assign={() => go({ screen: "assign", member: leaderId })}
          profile={home}
        />
      );
    if (screen === "add" || screen === "edit")
      return (
        <ProfileForm
          book={book}
          back={back}
          person={screen === "edit" ? person : undefined}
          projects={projects}
          machines={machines}
          show={messages && stack[0].screen === "members" ? back : home}
        />
      );
    if (screen === "newRoom" && book.people.length < 2)
      return (
        <Page title={t("newRoom")} back={back}>
          <p>{t("needTwo")}</p>
          <button
            className="app-button-primary"
            onClick={() => go({ screen: "add" })}
          >
            {t("add")}
          </button>
        </Page>
      );
    if (
      screen === "newRoom" ||
      screen === "editRoom" ||
      screen === "teamSettings"
    )
      return (
        <RosterForm
          book={book}
          room={room}
          team={screen === "teamSettings"}
          removed={() => home(leaderId)}
          back={back}
          open={(id) => go({ screen: "chat", room: id }, true)}
        />
      );
    if (screen === "run" && run)
      return (
        <RunPage
          book={book}
          run={run}
          back={back}
          follow={(id, body) => {
            const th = book.threads.find((r) => r.id === id);
            if (th)
              go({
                screen: "assign",
                member: th.owner,
                initial: body,
                thread: id,
                run: run.id,
              });
          }}
        />
      );
    if (screen === "chat" || screen === "assign")
      return (
        <Conversation
          key={JSON.stringify([roomId, member, screen, view.thread])}
          book={book}
          person={person}
          projects={projects}
          task={screen === "assign"}
          selection={selection}
          initial={view.initial}
          room={room}
          threadId={view.thread}
          revisionOf={run}
          back={back}
          settings={() =>
            go(
              room
                ? { screen: "editRoom", room: room.id }
                : { screen: "edit", member },
            )
          }
          openMember={(member) => go({ screen: "chat", member })}
          openTask={(run) =>
            navigate((rows) => [
              ...(screen === "chat" ? rows : rows.slice(0, view.run ? -2 : -1)),
              { screen: "run", run },
            ])
          }
          removed={() => go({ screen: "chat", member: leaderId })}
        />
      );
    return (
      <Home
        key={member}
        book={book}
        person={person}
        projects={projects}
        go={go}
      />
    );
  }
  return (
    <>
      {side?.routeSidebarContainer
        ? createPortal(directory, side.routeSidebarContainer)
        : !side && directory}
      <div className="at-main" key={screen + ":" + member + ":" + roomId}>
        {content()}
      </div>
    </>
  );
}

export default function AgentTeam({
  messages = false,
}: {
  messages?: boolean;
}) {
  const location = useLocation();
  const t = useText();
  const { projects } = useApp();
  const state = useBook();
  const [machines, update] = useState<Machine[]>([]);
  const [warning, report] = useState("");
  const role = t("defaultRole");
  const mounted = useRef(true);
  const refresh = useCallback(() => {
    void workspace.load(role);
    void listMachines(DEFAULT_HERDR_SESSION)
      .then((list) => {
        if (mounted.current) {
          update(list);
          report("");
        }
      })
      .catch((e) => {
        if (mounted.current) report(getErrorMessage(e, "Herdr Core"));
      });
  }, [role]);
  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);
  return (
    <div className="at-root">
      {(state.error || warning) && (
        <div className="at-alert" role="alert">
          <span className="at-fill">{state.error || warning}</span>
          <button disabled={state.busy} className="at-link" onClick={refresh}>
            <RefreshCw size={15} />
            {t("reload")}
          </button>
        </div>
      )}
      <fieldset
        className="at-work"
        disabled={state.busy || !!state.error}
        aria-busy={state.busy}
      >
        {state.record ? (
          <Workspace
            key={location.key + ":" + state.generation}
            messages={messages}
            projects={projects}
            machines={machines}
            book={state.record.data}
          />
        ) : (
          <p>{state.busy ? t("loading") : t("failed")}</p>
        )}
      </fieldset>
    </div>
  );
}
