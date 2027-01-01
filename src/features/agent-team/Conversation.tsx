import { provider } from "./providers";
import "./chat.css";
import { ChatHeader, ChatDetails } from "./ChatHeader";
import { HistoryList } from "./HistoryList";
import { SegmentedTabPanel } from "../../components/SegmentedTabs";
import { TerminalPanel } from "./TerminalPanel";
import { ChatTabs } from "./ChatTabs";
import { useChatDraft } from "./useChatDraft";
import { keepDraft } from "./messages";
import { MessageInput } from "./MessageInput";
import { useRef, useState } from "react";
import { ChatStream } from "./ChatStream";
import { ChatIntro } from "./ChatIntro";
import { ChatEnvironment } from "./ChatEnvironment";
import { ChatTools } from "./ChatTools";
import { getErrorMessage } from "../../lib/error";
import {
  generalChat,
  leaderId,
  matchesMachine,
  validBinding,
  type Book,
  type Run,
  type Profile,
  type ProjectRef,
  type Room,
  type Thread,
} from "./model";
import { audience, roomMembers } from "./rooms";
import { dispatch } from "./dispatch";
import { transferToTerminal } from "./nativeChat";
import { workspace } from "./store";
import { AssignmentFields, Pick, ProjectPick } from "./parts";
import { useText } from "./text";
import { ChatTimeline } from "./ChatTimeline";
import { useChatSession } from "./useChatSession";
import { quotedDraft, timeline } from "./sessionTimeline";
import { ContextPreview } from "./ContextPreview";

type Props = {
  book: Book;
  projects: ProjectRef[];
  person: Profile;
  room?: Room;
  task?: boolean;
  threadId?: string;
  revisionOf?: Run;
  initial?: string;
  selection: React.RefObject<string | undefined>;
  back: () => void;
  settings: () => void;
  openMember: (id: string) => void;
  openTask: (id: string) => void;
  assign?: (body: string) => void;
};
export function Conversation({
  book,
  projects,
  person,
  room,
  task = false,
  revisionOf,
  threadId,
  initial,
  selection,
  back,
  settings,
  openTask,
  openMember,
  assign,
}: Props) {
  const t = useText();
  const owner = room?.id ?? person.id;
  const team = room
    ? roomMembers(room.ids, book.people)
    : person.id === leaderId
      ? book.people.filter((p) => p.team)
      : [person];
  const previous = revisionOf
    ? book.threads.find((th) => th.id === revisionOf.thread)
    : undefined;
  const original = previous?.messages.at(-1)?.deliveries;
  const [executor, pick] = useState(original?.[0]?.member ?? person.id);
  const [review, check] = useState(original?.[1]?.member ?? "");
  const primary = team.find((p) => p.id === executor) ?? person;
  const availableProjects = projects.filter((p) =>
    room ? team.some((m) => validBinding(m, p)) : validBinding(primary, p),
  );
  const general = { id: generalChat, name: t("general"), path: "" };
  if (!task && (room ? team.some((p) => !p.machine) : !person.machine))
    availableProjects.unshift(general);
  const [activity, setActivity] = useState<Record<string, boolean>>({});
  function setNativeBusy(id: string, busy: boolean) {
    setActivity((old) => (old[id] === busy ? old : { ...old, [id]: busy }));
  }
  const {
    id,
    select,
    thread,
    threads,
    canChoose,
    native,
    scope,
    choose,
    body,
    setBody,
    edit,
    options,
    toggle,
    choice,
    changeModel,
    changeMode: setMode,
    restore,
    resetProject,
    handoff,
    transfer,
  } = useChatDraft({
    book,
    owner,
    person,
    task,
    room,
    initial,
    availableProjects,
    team,
    primary,
    threadId,
    revisionOf,
    selection,
  });
  const project = availableProjects.find((p) => p.id === scope);
  const [history, browse] = useState(false);
  const [turn, rotate] = useState(() => crypto.randomUUID());
  const [showTerminal, viewTerminal] = useState(false);
  const manual =
    !native &&
    !task &&
    !room &&
    !provider(thread?.messages[0]?.deliveries[0]?.tool ?? person.tool).history;
  const terminal = showTerminal || manual;
  const [seat, selectSeat] = useState("");
  const [pending, submitting] = useState(false);
  function changeMode(value: boolean) {
    report("");
    viewTerminal(false);
    setMode(value);
  }
  const [preview, show] = useState(false);
  const [error, report] = useState("");
  const [details, panel] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const terminalMembers = room ? team : [person];
  const selected =
    terminalMembers.find((m) => m.id === seat) ?? terminalMembers[0];
  const delivery = thread?.messages
    .flatMap((m) =>
      !room || m.seats?.includes(room.seats[selected.id]) ? m.deliveries : [],
    )
    .reverse()
    .find((d) => d.member === selected.id);
  const snapshot = useChatSession(
    !room && !task ? delivery : undefined,
    !terminal && !history,
  );
  const rows = timeline(thread, snapshot);
  const [outgoing, echo] = useState("");
  const addressed = room && !handoff ? audience(body, room, team) : [];
  const recipients = handoff
    ? team.filter((m) => m.id === handoff.to)
    : room
      ? (addressed ?? [])
      : task
        ? [
            primary,
            ...team.filter((m) => m.id === review && m.id !== primary.id),
          ]
        : [person];
  const incompatible = project
    ? recipients.filter((p) => !validBinding(p, project))
    : [];
  const changed =
    revisionOf &&
    (!original?.length ||
      original.length !== recipients.length ||
      original.some((d, i) => d.member !== recipients[i]?.id));
  const request =
    project && addressed && !changed
      ? {
          people: recipients,
          native,
          choice: native ? choice : undefined,
          turn: task ? undefined : turn,
          body: body.trim(),
          owner,
          room,
          thread,
          options,
          project,
          task,
          revisionOf,
          from: handoff?.from,
        }
      : undefined;
  function switchThread(next?: Thread) {
    restore(next);
    viewTerminal(false);
    browse(false);
    show(false);
    report("");
  }
  if (history)
    return (
      <HistoryList
        threads={threads}
        close={() => browse(false)}
        select={(key) => switchThread(threads.find((r) => r.id === key))}
        remove={(key) =>
          void workspace
            .change((b) => ({
              ...b,
              threads: b.threads.filter((r) => r.id !== key),
            }))
            .then(() => switchThread())
            .catch(() => {})
        }
      />
    );
  const invalidProvider =
    !!delivery &&
    !room &&
    !task &&
    (person.tool !== delivery.tool ||
      !matchesMachine(person.machine, delivery.machine));
  const canSend =
    !!request &&
    !!body.trim() &&
    !incompatible.length &&
    !pending &&
    !manual &&
    !invalidProvider &&
    !(
      native &&
      recipients.some((p) => {
        const last = thread?.messages
          .filter((m) => !room || m.seats?.includes(room.seats[p.id]))
          .flatMap((m) => m.deliveries)
          .reverse()
          .find((d) => d.member === p.id);
        return last && (activity[last.id] ?? !task);
      })
    ) &&
    snapshot?.live !== false;
  const confirm = task || !!handoff || recipients.length > 1;
  function prepare() {
    if (!canSend) return;
    if (confirm) show(true);
    else void send();
  }
  async function start() {
    if (!project || pending) return;
    submitting(true);
    report("");
    try {
      const result = await dispatch(
        {
          owner,
          room,
          project,
          thread,
          people: [selected],
          body: t("terminalMode") + " · " + selected.name,
          terminalOnly: true,
          options,
        },
        t,
      );
      select(result.thread);
      if (!handoff) {
        keepDraft(owner, undefined, id);
        keepDraft(owner, { thread: result.thread, scope, body, options });
      }
    } catch (e) {
      report(getErrorMessage(e, t("failed")));
    } finally {
      submitting(false);
    }
  }
  async function send() {
    if (!request || pending) return;
    submitting(true);
    report("");
    try {
      if (!task) {
        echo(request.body);
        show(false);
        setBody("");
      }
      let recorded = false;
      const result = await dispatch(request, t, (key) => {
        if (!task) {
          recorded = true;
          echo("");
          select(key);
          if (!handoff) keepDraft(owner, undefined, id);
        }
      }).catch((e) => {
        if (!task && !recorded) setBody(body);
        echo("");
        throw e;
      });
      rotate(crypto.randomUUID());
      if (!task && !handoff) keepDraft(owner, undefined, id);
      setBody("");
      show(false);
      select(result.thread);
      transfer(undefined);
      if (result.task) openTask(result.task);
    } catch (e) {
      report(getErrorMessage(e, t("unknown")));
    } finally {
      submitting(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  const title = task ? t("assign") : (room?.name ?? person.name);
  const reply = (body: string) => {
    setBody(body);
    show(false);
    input.current?.focus();
  };
  function changeProject(v: string) {
    if (scope === v) return;
    resetProject(v);
    show(false);
    report("");
  }
  return (
    <section
      inert={pending}
      className={task ? "at-page" : "at-page at-conversation"}
    >
      <ChatHeader
        switchable={
          !manual &&
          (!native ||
            (!!delivery &&
              !room &&
              !delivery.machine &&
              !!provider(delivery.tool).history &&
              activity[delivery.id] === false))
        }
        title={title}
        task={task}
        terminal={terminal}
        back={back}
        settings={settings}
        viewTerminal={(on) => {
          if (on && native && thread && delivery) {
            if (pending) return;
            submitting(true);
            report("");
            void transferToTerminal(thread, delivery)
              .then(() => viewTerminal(true))
              .catch((e) => report(getErrorMessage(e, t("failed"))))
              .finally(() => submitting(false));
            return;
          }
          viewTerminal(on);
          report("");
          if (!on) requestAnimationFrame(() => input.current?.focus());
        }}
        browse={browse}
        details={details}
        toggleDetails={() => panel(!details)}
        tabs={
          !task && (
            <ChatTabs
              title={title}
              owner={owner}
              threads={threads}
              current={id}
              select={switchThread}
              group={!!room}
            />
          )
        }
      />
      {!task && details && (
        <ChatDetails members={terminalMembers} project={project} />
      )}
      {(task || terminal) && (
        <div className="at-scope">
          {revisionOf ? (
            <p>
              {t("return")} · {project?.name} ·{" "}
              {recipients.map((p) => p.name).join(" / ")}
            </p>
          ) : (
            <ProjectPick
              value={project?.id ?? ""}
              projects={availableProjects}
              choose={changeProject}
            />
          )}
          {terminal && room && (
            <Pick
              label={t("terminalMember")}
              value={selected.id}
              options={team.map((m) => [m.id, m.name])}
              onChange={(id) => {
                selectSeat(id);
                report("");
              }}
            />
          )}
        </div>
      )}
      <TerminalPanel
        chat={manual && canChoose ? () => changeMode(true) : undefined}
        terminal={terminal}
        selected={selected}
        delivery={delivery}
        error={error}
        project={project}
        settings={settings}
        pending={pending}
        start={start}
      />
      <SegmentedTabPanel
        id="at-chat"
        tab="chat"
        active={!terminal}
        className={terminal ? "hidden" : "at-chat"}
      >
        <ChatStream
          thread={id}
          count={rows.length + (outgoing ? 1 : 0)}
          active={!terminal}
        >
          {task && !revisionOf && (
            <AssignmentFields
              team={team}
              executor={executor}
              review={review}
              onChange={(agent, reviewer) => {
                if (agent !== executor) {
                  pick(agent);
                  choose("");
                }
                check(reviewer);
                show(false);
              }}
            />
          )}
          {!availableProjects.length && (
            <p className="at-warn">
              {t("notLinked")}{" "}
              <button className="at-link" onClick={settings}>
                {t("settings")}
              </button>
            </p>
          )}
          {thread && !project && <p role="alert">{t("changed")}</p>}
          {!thread && !outgoing && (
            <ChatIntro
              title={title}
              primary={primary}
              room={room}
              team={team}
              task={task}
            />
          )}
          <ChatTimeline
            nativeBusy={setNativeBusy}
            rows={rows}
            task={task}
            room={room}
            team={team}
            delivery={delivery}
            pending={pending}
            terminal={terminal}
            snapshot={snapshot}
            assign={assign}
            view={(member) => {
              selectSeat(member);
              viewTerminal(true);
            }}
            handoff={(from, to, text) => {
              transfer({ from, to });
              reply(text);
            }}
            quote={(text, name) => {
              const next = quotedDraft(body, text, name, team);
              if (next.length > 8000) {
                report(t("tooLong"));
                return;
              }
              edit(next);
              show(false);
              requestAnimationFrame(() => input.current?.focus());
            }}
          />
          {outgoing && (
            <div className="at-stack">
              <div className="at-mine">
                <p className="at-text">{outgoing}</p>
              </div>
              <small role="status">{t("sending")}</small>
            </div>
          )}
        </ChatStream>
        <div className="at-compose">
          {pending && task && <small role="status">{t("sending")}</small>}
          {invalidProvider && <small role="alert">{t("changed")}</small>}
          {snapshot?.live === false && (
            <small role="status">{t("disconnected")}</small>
          )}
          {changed && <p role="alert">{t("changed")}</p>}
          {error && <p role="alert">{error}</p>}
          {preview && request ? (
            <ContextPreview
              input={request}
              options={options}
              toggle={toggle}
              close={() => show(false)}
              send={() => void send()}
            />
          ) : (
            <>
              {handoff && (
                <div className="at-line">
                  <Pick
                    label={t("roomTarget")}
                    value={handoff.to}
                    onChange={(to) => transfer({ ...handoff, to })}
                    options={team
                      .filter((p) => p.id !== handoff.from)
                      .map((p) => [p.id, p.name])}
                  />
                  <button
                    className="at-link"
                    onClick={() => {
                      transfer(undefined);
                      edit("");
                    }}
                  >
                    {t("cancel")}
                  </button>
                </div>
              )}
              <MessageInput
                input={input}
                body={body}
                edit={edit}
                team={room && !handoff ? team : undefined}
                prepare={prepare}
                task={task}
              />
              <ChatTools
                modelPicker={{
                  people: book.people,
                  openMember,
                  choice,
                  change: changeModel,
                  disabled: pending || invalidProvider,
                }}
                native={native}
                mode={
                  canChoose &&
                  (room || primary.tool !== "custom_acp") &&
                  !pending
                    ? changeMode
                    : undefined
                }
                task={task}
                project={project}
                availableProjects={availableProjects}
                changeProject={changeProject}
                room={handoff ? undefined : room}
                team={team}
                recipients={recipients}
                invalid={!addressed}
                incompatible={incompatible}
                confirm={confirm}
                canSend={canSend}
                preview={() => show(true)}
                prepare={prepare}
                settings={room ? undefined : settings}
              />
            </>
          )}
        </div>
        {!task && !terminal && (
          <ChatEnvironment project={project} recipients={recipients} />
        )}
      </SegmentedTabPanel>
    </section>
  );
}
