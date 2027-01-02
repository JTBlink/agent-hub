import { provider } from "./providers";
import "./chat.css";
import { ChatHeader, ChatDetails } from "./ChatHeader";
import { HistoryList } from "./HistoryList";
import { SegmentedTabPanel } from "../../components/SegmentedTabs";
import { TerminalPanel } from "./TerminalPanel";
import { ChatTabs } from "./ChatTabs";
import { useChatDraft } from "./useChatDraft";
import { fitsImageBudget, keepDraft, recallDraft } from "./messages";
import { useRef, useState } from "react";
import { ChatStream } from "./ChatStream";
import { ChatIntro } from "./ChatIntro";
import { ChatEnvironment } from "./ChatEnvironment";
import { getErrorMessage } from "../../lib/error";
import {
  rejectedRemote,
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
import { imageRestriction } from "./dispatch";
import { useChatDispatch } from "./useChatDispatch";
import { useDraftImages } from "../../hooks/useDraftImages";
import { ChatComposer } from "./ChatComposer";
import { transferToTerminal } from "./nativeChat";
import { workspace } from "./store";
import { AssignmentFields, Pick, ProjectPick } from "./parts";
import { useText } from "./text";
import { ChatTimeline } from "./ChatTimeline";
import { useChatSession } from "./useChatSession";
import { forkDraft, quotedDraft, timeline } from "./sessionTimeline";

type Props = {
  embedded?: boolean;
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
  embedded = false,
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
  const draft = useChatDraft({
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
  const {
    id,
    thread,
    threads,
    canChoose,
    native,
    scope,
    choose,
    body,
    setBody,
    images,
    setImages,
    editImages,
    edit,
    options,
    choice,
    changeMode: setMode,
    restore,
    resetProject,
    handoff,
    transfer,
  } = draft;
  const input = useRef<HTMLTextAreaElement>(null);
  const actions = useChatDispatch(draft, input, openTask);
  const { turn, outgoing, pending, submitting, show, error, report, start } =
    actions;
  const attachments = useDraftImages(
    images,
    (next) => {
      if (
        !task &&
        !handoff &&
        next.length > images.length &&
        !fitsImageBudget(owner, id, next)
      )
        return t("imageDraftLimit");
      editImages(next);
    },
    pending,
    JSON.stringify([owner, id, scope, handoff?.from]),
  );
  const project = availableProjects.find((p) => p.id === scope);
  const [history, browse] = useState(false);
  const [showTerminal, viewTerminal] = useState(false);
  const manual =
    !native &&
    !task &&
    !room &&
    !provider(thread?.messages[0]?.deliveries[0]?.tool ?? person.tool).history;
  const terminal = showTerminal || manual;
  const [seat, selectSeat] = useState("");
  function changeMode(value: boolean) {
    report("");
    viewTerminal(false);
    setMode(value);
  }
  const [details, panel] = useState(false);
  const terminalMembers = room ? team : [person];
  const selected =
    terminalMembers.find((m) => m.id === seat) ?? terminalMembers[0];
  const directRemote = !task && !room && !native && !!person.machine;
  const delivery = thread?.messages
    .flatMap((m) =>
      !room || m.seats?.includes(room.seats[selected.id]) ? m.deliveries : [],
    )
    .reverse()
    .find(
      (d) => d.member === selected.id && !(directRemote && rejectedRemote(d)),
    );
  const [usage, setUsage] = useState<import("./ContextMeter").UsageReport>();
  const [ended, setEnded] = useState("");
  const snapshot = useChatSession(
    !room && !task ? delivery : undefined,
    !terminal && !history,
  );
  const closed =
    (directRemote && delivery?.id === ended) || snapshot?.live === false;
  const rows = timeline(thread, snapshot);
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
  const imageWarning =
    images.length && addressed
      ? imageRestriction(recipients, t, native && !room && !task)
      : "";
  const request =
    project && addressed && !changed
      ? {
          people: recipients,
          native,
          choice: native ? choice : undefined,
          turn: task ? undefined : turn,
          images,
          body:
            body.trim() ||
            (images.length
              ? t("imageMessage").replace("{count}", String(images.length))
              : ""),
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
            .then(() => {
              keepDraft(owner, undefined, key);
              switchThread();
            })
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
  const canFork =
    !embedded && !task && !room && !pending && project && !invalidProvider;
  const canSend =
    !!request &&
    !!request.body &&
    (!embedded ||
      (delivery?.state === "sent" &&
        !!delivery.target &&
        snapshot?.live === true)) &&
    !attachments.loading &&
    !imageWarning &&
    !incompatible.length &&
    !pending &&
    !manual &&
    !invalidProvider &&
    !closed &&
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
    );
  const title = task ? t("assign") : (room?.name ?? person.name);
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
      {!embedded && (
        <ChatHeader
          group={!!room}
          switchable={
            !manual &&
            !closed &&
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
      )}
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
        start={async () => {
          if (project && !attachments.pending.current)
            await start({
              owner,
              room,
              project,
              thread,
              people: [selected],
              body: t("terminalMode") + " · " + selected.name,
              terminalOnly: true,
              options,
            });
        }}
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
            fork={
              canFork
                ? (question, answer) => {
                    if (recallDraft(owner, book, "")) {
                      report(t("forkConflict"));
                      return;
                    }
                    const text = forkDraft(question, answer, t);
                    keepDraft(owner, {
                      thread: "",
                      body: text,
                      scope,
                      options,
                      choice,
                    });
                    switchThread();
                    requestAnimationFrame(() => input.current?.focus());
                  }
                : undefined
            }
            onUsage={!room && !task ? setUsage : undefined}
            onClosed={directRemote ? setEnded : undefined}
            recompose={
              directRemote && !body && !pending
                ? (text) => {
                    edit(text);
                    input.current?.focus();
                  }
                : undefined
            }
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
              if (embedded) return back();
              selectSeat(member);
              viewTerminal(true);
            }}
            handoff={(from, to, text) => {
              setImages([]);
              transfer({ from, to });
              setBody(text);
              show(false);
              input.current?.focus();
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
          {closed && (
            <div className="at-line">
              <small role="status">
                {t(directRemote ? "remoteEnded" : "disconnected")}
              </small>
              {!embedded && (
                <button
                  className="at-link"
                  type="button"
                  onClick={() => {
                    if (body || images.length) {
                      if (recallDraft(owner, book, "")) {
                        report(t("forkConflict"));
                        return;
                      }
                      keepDraft(owner, {
                        thread: "",
                        body,
                        images,
                        choice,
                        scope,
                        options,
                      });
                      keepDraft(owner, undefined, id);
                    }
                    switchThread();
                    requestAnimationFrame(() => input.current?.focus());
                  }}
                >
                  {t("newAfterClose")}
                </button>
              )}
            </div>
          )}
          {invalidProvider && <small role="alert">{t("changed")}</small>}
          {changed && <p role="alert">{t("changed")}</p>}
          {error && <p role="alert">{error}</p>}
          <ChatComposer
            usage={
              delivery?.native || delivery?.machine
                ? usage?.id === delivery.id
                  ? usage.value
                  : undefined
                : snapshot?.turns?.at(-1)?.contextUsage
            }
            draft={draft}
            actions={actions}
            request={request}
            attachments={attachments}
            imageWarning={imageWarning}
            input={input}
            task={task}
            team={team}
            room={room}
            people={book.people}
            recipients={recipients}
            invalid={!addressed}
            incompatible={incompatible}
            invalidProvider={invalidProvider}
            canSend={canSend}
            project={project}
            availableProjects={availableProjects}
            changeProject={embedded ? undefined : changeProject}
            settings={embedded ? undefined : settings}
            openMember={openMember}
            mode={
              canChoose && (room || primary.tool !== "custom_acp") && !pending
                ? changeMode
                : undefined
            }
          />
        </div>
        {!task && !terminal && (
          <ChatEnvironment project={project} recipients={recipients} />
        )}
      </SegmentedTabPanel>
    </section>
  );
}
