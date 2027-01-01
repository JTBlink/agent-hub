import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  AtSign,
  History,
  Plus,
  Settings2,
  UserRound,
  Users,
} from "lucide-react";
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
import { Page, Pick, ProjectPick, MemberLine } from "./parts";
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
function HistoryList({
  threads,
  select,
  close,
  remove,
}: {
  threads: Thread[];
  select: (id: string) => void;
  close: () => void;
  remove: (id: string) => void;
}) {
  const t = useText();
  const [deleting, set] = useState("");
  return (
    <Page title={t("history")} back={close}>
      <div className="at-list">
        {threads.map((r) => (
          <div className="at-row" key={r.id}>
            <button className="at-fill" onClick={() => select(r.id)}>
              {r.title}
              <small>
                {new Date(r.created).toLocaleString()} · {r.messages.length}
              </small>
            </button>
            {deleting === r.id ? (
              <>
                <button onClick={() => set("")}>{t("cancel")}</button>
                <button className="at-warn" onClick={() => remove(r.id)}>
                  {t("deleteConfirm")}
                </button>
              </>
            ) : (
              <button onClick={() => set(r.id)}>{t("delete")}</button>
            )}
          </div>
        ))}
      </div>
      {!threads.length && <p>{t("noHistory")}</p>}
      <small>{t("historyHint")}</small>
    </Page>
  );
}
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
  const latest = book.threads.find(
    (r) =>
      r.owner === owner &&
      (!threadId || r.id === threadId) &&
      !book.runs.some((run) => run.thread === r.id),
  );
  const [id, select] = useState(
    revisionOf ? (revisionOf.thread ?? "") : task ? "" : (latest?.id ?? ""),
  );
  const thread = book.threads.find((r) => r.owner === owner && r.id === id);
  const [scope, choose] = useState(
    thread?.projectId ??
      (availableProjects.length === 1 ? availableProjects[0].id : ""),
  );
  const project = availableProjects.find((p) => p.id === scope);
  const [history, browse] = useState(false);
  const [body, edit] = useState(initial ?? "");
  const [options, toggle] = useState<Options>(defaultOptions);
  const [preview, show] = useState(false);
  const [error, report] = useState("");
  const [mentions, mention] = useState(false);
  const stream = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (stream.current) stream.current.scrollTop = stream.current.scrollHeight;
  }, [thread?.messages.length, id, history]);
  const lastDelivery = new Map<string, string>();
  for (const message of thread?.messages ?? [])
    for (const delivery of message.deliveries)
      lastDelivery.set(delivery.member, delivery.id);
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
    choose(
      next?.projectId ??
        (availableProjects.length === 1 ? availableProjects[0].id : ""),
    );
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
  function prepare() {
    if (!request || !body.trim()) return;
    report("");
    show(true);
    mention(false);
  }
  async function send() {
    if (!request) return;
    report("");
    try {
      const result = await dispatch(request, t);
      edit("");
      show(false);
      select(result.thread);
      transfer(undefined);
      if (result.task) openTask(result.task);
    } catch (e) {
      report(getErrorMessage(e, t("unknown")));
    }
  }
  function addMention(name: string) {
    const prefix = body.replace(/[@＠]$/, "").trimEnd();
    edit((prefix ? prefix + " " : "") + "@" + name + " ");
    mention(false);
    input.current?.focus();
  }
  const title = task ? t("assign") : (room?.name ?? person.name);
  const reply = (body: string) => {
    edit(body);
    show(false);
    input.current?.focus();
  };
  return (
    <section className="at-page">
      <header className="at-bar">
        <button className="app-button-ghost" onClick={back}>
          {t("back")}
        </button>
        <h1 className="at-fill">{title}</h1>
        {!task && (
          <>
            <button
              className="app-button-ghost"
              title={t("history")}
              onClick={() => browse(true)}
            >
              <History size={16} />
            </button>
            <button
              className="app-button-ghost"
              title={t("newChat")}
              onClick={() => switchThread()}
            >
              <Plus size={16} />
            </button>
            <button
              className="app-button-ghost"
              title={t("settings")}
              onClick={settings}
            >
              <Settings2 size={16} />
            </button>
          </>
        )}
      </header>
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
                toggle(defaultOptions);
                choose(v);
                select("");
                show(false);
                report("");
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
          {!thread && (
            <div className="at-intro">
              {room ? <Users size={28} /> : <UserRound size={28} />}
              <h2>{title}</h2>
              <p>{room ? t("roomHint") : primary.role}</p>
              <small>
                {team
                  .filter((p) => room || p.id === primary.id)
                  .map((p) => p.name + " · " + (p.machine?.name ?? t("local")))
                  .join(" / ")}
              </small>
            </div>
          )}
          {thread?.messages.map((m) => (
            <article key={m.id} className="at-stack">
              <div className="at-mine">
                <small>{new Date(m.at).toLocaleString()}</small>
                <p className="at-text">{m.body}</p>
              </div>
              {!m.deliveries.length && <small>{t("noteOnly")}</small>}
              {m.deliveries.map((d) => (
                <DeliveryCard
                  key={d.id}
                  row={d}
                  latest={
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
            {room && !handoff && mentions && (
              <div className="at-options">
                {team.map((p) => (
                  <button
                    className="at-row"
                    key={p.id}
                    onClick={() => addMention(p.name)}
                  >
                    <MemberLine person={p} />
                  </button>
                ))}
                <button
                  className="at-row"
                  onClick={() => addMention("everyone")}
                >
                  @everyone
                </button>
              </div>
            )}
            <textarea
              ref={input}
              rows={3}
              value={body}
              maxLength={8000}
              onChange={(e) => {
                edit(e.target.value);
                mention(!!room && /[@＠]$/.test(e.target.value));
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") mention(false);
                if (
                  e.key === "Enter" &&
                  !e.shiftKey &&
                  !e.nativeEvent.isComposing
                ) {
                  e.preventDefault();
                  prepare();
                }
              }}
              placeholder={room ? t("roomPlaceholder") : t("placeholder")}
              aria-label={t("message")}
            />
            <div className="at-line">
              {room && !handoff && (
                <>
                  <button
                    className="app-button-ghost"
                    title={t("mention")}
                    onClick={() => mention(!mentions)}
                  >
                    <AtSign size={16} />
                  </button>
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
              <button
                disabled={!request || !!incompatible.length || !body.trim()}
                className="app-button-primary"
                onClick={prepare}
              >
                {t("preview")}
                <ArrowUp size={15} />
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
