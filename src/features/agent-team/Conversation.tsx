import { ChatHeader } from "./ChatHeader";
import { HistoryList } from "./HistoryList";
import { SegmentedTabPanel } from "../../components/SegmentedTabs";
import { SessionTerminal } from "./SessionTerminal";
import { keepDraft, recallDraft } from "./messages";
import { generalChat } from "./model";
import { MessageInput } from "./MessageInput";
import { useEffect, useRef, useState } from "react";
import { ArrowUp, UserRound, Users } from "lucide-react";
import { ThemedSelect } from "../../components/ThemedSelect";
import { getErrorMessage } from "../../lib/error";
import {
  leaderId,
  defaultOptions,
  validBinding,
  type Book,
  type Run,
  type Options,
  type Profile,
  type ProjectRef,
  type Room,
  type Thread,
} from "./model";
import { audience } from "./rooms";
import { dispatch } from "./dispatch";
import { workspace } from "./store";
import { Pick, ProjectPick } from "./parts";
import { useText } from "./text";
import { DeliveryCard } from "./DeliveryCard";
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
  back: () => void;
  settings: () => void;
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
  back,
  settings,
  openTask,
  assign,
}: Props) {
  const t = useText();
  const owner = room?.id ?? person.id;
  const team = room
    ? book.people.filter((p) => room.ids.includes(p.id))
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
  const defaultProject =
    availableProjects[0]?.id === generalChat
      ? generalChat
      : availableProjects.length === 1
        ? availableProjects[0].id
        : "";
  const draft = task ? undefined : recallDraft(owner, book, threadId);
  const latest = book.threads.find(
    (r) =>
      r.owner === owner &&
      (!threadId || r.id === threadId) &&
      !book.runs.some((run) => run.thread === r.id),
  );
  const [id, select] = useState(
    revisionOf
      ? (revisionOf.thread ?? "")
      : task
        ? ""
        : (draft?.thread ?? latest?.id ?? ""),
  );
  const thread = book.threads.find((r) => r.owner === owner && r.id === id);
  const [scope, choose] = useState(
    thread?.projectId ?? draft?.scope ?? defaultProject,
  );
  const project = availableProjects.find((p) => p.id === scope);
  const [history, browse] = useState(false);
  const [body, setBody] = useState(initial ?? draft?.body ?? "");
  const [turn, rotate] = useState(() => crypto.randomUUID());
  const [terminal, viewTerminal] = useState(false);
  const [seat, selectSeat] = useState("");
  const [pending, submitting] = useState(false);
  function edit(value: string) {
    setBody(value);
    if (!task && !handoff)
      keepDraft(owner, { body: value, scope, thread: id, options });
  }
  const [options, toggle] = useState<Options>(draft?.options ?? defaultOptions);
  const [preview, show] = useState(false);
  const [error, report] = useState("");
  const stream = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [thread?.messages.length, id, history, terminal]);
  const lastDelivery = new Map<string, string>();
  for (const message of thread?.messages ?? [])
    for (const delivery of message.deliveries)
      lastDelivery.set(delivery.member, delivery.id);
  const terminalMembers = room ? team : [person];
  const selected =
    terminalMembers.find((m) => m.id === seat) ?? terminalMembers[0];
  const delivery = thread?.messages
    .flatMap((m) =>
      !room || m.seats?.includes(room.seats[selected.id]) ? m.deliveries : [],
    )
    .reverse()
    .find((d) => d.member === selected.id);
  const [handoff, transfer] = useState<{ from: string; to: string }>();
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
  const threads = book.threads.filter(
    (r) => r.owner === owner && !book.runs.some((j) => j.thread === r.id),
  );
  function switchThread(next?: Thread) {
    select(next?.id ?? "");
    choose(next?.projectId ?? defaultProject);
    viewTerminal(false);
    browse(false);
    transfer(undefined);
    show(false);
    edit("");
    report("");
    toggle(defaultOptions);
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
  const canSend =
    !!request && !!body.trim() && !incompatible.length && !pending;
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
      if (!handoff)
        keepDraft(owner, { thread: result.thread, scope, body, options });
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
      const result = await dispatch(request, t);
      rotate(crypto.randomUUID());
      if (!task) keepDraft(owner);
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
  return (
    <section className="at-page">
      <ChatHeader
        title={title}
        task={task}
        terminal={terminal}
        back={back}
        settings={settings}
        viewTerminal={(on) => {
          viewTerminal(on);
          report("");
          if (!on) requestAnimationFrame(() => input.current?.focus());
        }}
        browse={browse}
        switchThread={switchThread}
      />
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
            choose={(v) => {
              if (handoff) {
                transfer(undefined);
                edit("");
              }
              if (!task && !handoff) {
                if (scope) {
                  keepDraft(owner);
                  setBody("");
                } else
                  keepDraft(owner, {
                    body,
                    scope: v,
                    thread: "",
                    options: defaultOptions,
                  });
              }
              toggle(defaultOptions);
              choose(v);
              select("");
              show(false);
              report("");
            }}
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
      <SegmentedTabPanel
        id="at-chat"
        tab="terminal"
        active={terminal}
        className={terminal ? "at-terminal" : "hidden"}
      >
        {terminal &&
          (delivery?.target && delivery.state === "sent" ? (
            <SessionTerminal key={delivery.id} row={delivery} />
          ) : (
            <div className="at-intro">
              <h2>
                {selected.name} · {selected.machine?.name ?? t("local")} ·{" "}
                {selected.tool}
              </h2>
              {error && <p role="alert">{error}</p>}
              {delivery?.warning && <p role="alert">{delivery.warning}</p>}
              {!project || !validBinding(selected, project) ? (
                <p>
                  {t("notLinked")}{" "}
                  <button className="at-link" onClick={settings}>
                    {t("settings")}
                  </button>
                </p>
              ) : delivery &&
                (delivery.state === "unknown" ||
                  delivery.state === "sending") ? (
                <p>{t("previousContext")}</p>
              ) : (
                <>
                  <p>{t("startHint")}</p>
                  <button
                    className="app-button-primary"
                    disabled={pending}
                    onClick={() => void start()}
                  >
                    {t("startTerminal")}
                  </button>
                </>
              )}
            </div>
          ))}
      </SegmentedTabPanel>
      <SegmentedTabPanel
        id="at-chat"
        tab="chat"
        active={!terminal}
        className={terminal ? "hidden" : "at-chat"}
      >
        <div className="at-scroll" ref={stream}>
          <div className="at-body">
            {task && !revisionOf && (
              <div className="at-pair">
                <Pick
                  label={t("executor")}
                  value={executor}
                  options={team.map((m) => [m.id, m.name])}
                  onChange={(v) => {
                    pick(v);
                    check("");
                    choose("");
                    show(false);
                  }}
                />
                <Pick
                  label={t("reviewer")}
                  value={review}
                  options={[
                    ["", t("none")],
                    ...team
                      .filter((p) => p.id !== executor)
                      .map((m): [string, string] => [m.id, m.name]),
                  ]}
                  onChange={(v) => {
                    check(v);
                    show(false);
                  }}
                />
              </div>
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
            {!thread && (
              <div className="at-intro">
                {room ? <Users size={28} /> : <UserRound size={28} />}
                <h2>{title}</h2>
                <p>{room ? t("roomHint") : primary.role}</p>
                <small>
                  {team
                    .filter((p) => room || p.id === primary.id)
                    .map(
                      (p) => p.name + " · " + (p.machine?.name ?? t("local")),
                    )
                    .join(" / ")}
                </small>
              </div>
            )}
            {thread?.messages.map((m) => (
              <article key={m.id} className="at-stack">
                <div className={m.terminalOnly ? "at-event" : "at-mine"}>
                  <small>{new Date(m.at).toLocaleString()}</small>
                  <p className="at-text">{m.body}</p>
                </div>
                {!m.deliveries.length && <small>{t("noteOnly")}</small>}
                {m.deliveries.map((d) => (
                  <DeliveryCard
                    key={d.id}
                    row={d}
                    chat={!task}
                    viewTerminal={
                      !task &&
                      lastDelivery.get(d.member) === d.id &&
                      (!room || m.seats?.includes(room.seats[d.member]))
                        ? () => {
                            selectSeat(d.member);
                            viewTerminal(true);
                          }
                        : undefined
                    }
                    latest={
                      !terminal &&
                      lastDelivery.get(d.member) === d.id &&
                      (!room || !!m.seats?.includes(room.seats[d.member]))
                    }
                    handoff={
                      room &&
                      m.seats?.includes(room.seats[d.member]) &&
                      team.some((p) => p.id !== d.member)
                        ? (text) => {
                            transfer({
                              from: d.member,
                              to: team.find((p) => p.id !== d.member)!.id,
                            });
                            reply(text);
                          }
                        : undefined
                    }
                  />
                ))}
                {room && assign && (
                  <button className="at-link" onClick={() => assign(m.body)}>
                    {t("toTask")}
                  </button>
                )}
              </article>
            ))}
          </div>
        </div>
        <div className="at-compose">
          {pending && <small role="status">{t("sending")}</small>}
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
              <div className="at-line">
                {room && !handoff && (
                  <>
                    <ThemedSelect
                      aria-label={t("replyMode")}
                      value={room.replyTo}
                      onChange={(e) => {
                        const replyTo = e.target.value;
                        void workspace
                          .change((b) => ({
                            ...b,
                            rooms: b.rooms.map((r) =>
                              r.id === room.id ? { ...r, replyTo } : r,
                            ),
                          }))
                          .catch(() => {});
                      }}
                    >
                      <option value="mentions">{t("mentions")}</option>
                      {team.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                      <option value="all">{t("all")}</option>
                    </ThemedSelect>
                  </>
                )}
                <small className="at-fill">
                  {!addressed
                    ? t("badMention")
                    : incompatible.length
                      ? incompatible.map((p) => p.name).join(", ") +
                        " · " +
                        t("notLinked")
                      : !recipients.length
                        ? t("noteOnly")
                        : recipients.map((p) => p.name).join(" · ")}
                </small>
                {!confirm && recipients.length === 1 && (
                  <button
                    className="at-link"
                    disabled={!canSend}
                    onClick={() => show(true)}
                    title={t("reviewContext")}
                  >
                    {t("preview")}
                  </button>
                )}
                <button
                  disabled={!canSend}
                  className="app-button-primary"
                  onClick={prepare}
                >
                  {t(
                    confirm
                      ? "preview"
                      : recipients.length
                        ? "sendNow"
                        : "save",
                  )}
                  <ArrowUp size={15} />
                </button>
              </div>
            </>
          )}
        </div>
      </SegmentedTabPanel>
    </section>
  );
}
