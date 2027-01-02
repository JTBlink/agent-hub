import { useState } from "react";
import { ClipboardList, FileText, PlusCircle, Sparkles } from "lucide-react";
import { AppDialog } from "../../components/AppDialog";
import type { Book, ProjectRef, Room, Thread, Run } from "./model";
import { GroupDraft, type DraftIntent } from "./GroupDraft";
import { sameDiscussion, sourceOf, type Requirement } from "./groupWork";
import { RoomDialog } from "./RoomDialog";
import { useText } from "./text";
import "./groupWork.css";

interface Props {
  room?: Room;
  thread?: Thread;
  book: Book;
  projects: ProjectRef[];
  openTask: (id: string) => void;
  removed: () => void;
  settings: () => void;
}
export function useGroupWork({
  book,
  room,
  thread,
  projects,
  openTask,
  removed,
  settings,
}: Props) {
  const t = useText();
  const [answers] = useState(() => new Map<string, string>());
  const [draft, compose] = useState<DraftIntent>();
  const [note, view] = useState<Requirement>();
  const [expanded, toggle] = useState(false);
  const [editing, edit] = useState(false);
  const source = room && sourceOf(room, thread);
  const tasks = room
    ? book.runs.filter((r) => r.source?.roomId === room.id)
    : [];
  const notes = room
    ? (book.requirements ?? []).filter((r) => r.source.roomId === room.id)
    : [];
  const existing =
    source && tasks.find((r) => sameDiscussion(r.source, source));
  const brief = source && notes.find((n) => sameDiscussion(n.source, source));
  const linked =
    note &&
    tasks.find(
      (r) =>
        r.source?.requirementId === note.id ||
        sameDiscussion(r.source, note.source),
    );
  const taskCard = (run: Run) => (
    <button
      key={run.id}
      className="bot-receipt"
      onClick={() => openTask(run.id)}
    >
      <ClipboardList size={15} />
      <span className="at-fill">
        {run.title}
        <small className="block text-muted">
          {run.source?.roomName} ·{" "}
          {projects.find((p) => p.id === run.projectId)?.name ?? t("missing")}
        </small>
      </span>
      <strong>{t(run.state === "pending" ? "unknown" : run.state)}</strong>
    </button>
  );
  const noteCard = (item: Requirement) => (
    <button key={item.id} className="bot-receipt" onClick={() => view(item)}>
      <FileText size={15} />
      <span className="at-fill">
        {item.title}
        <small className="block text-muted">
          {projects.find((p) => p.id === item.projectId)?.name ?? t("missing")}
        </small>
      </span>
      <strong>{t("requirement")}</strong>
    </button>
  );
  return {
    answers,
    settings: room ? () => edit(true) : settings,
    assign: (prefill: string) => compose({ kind: "task", room, prefill }),
    bar: room && (
      <>
        <div className="bot-group-bar">
          <button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
            <ClipboardList />
            {t("groupTasks")} · {tasks.length}
          </button>
          <button
            onClick={() =>
              compose({ kind: "task", room, manualTopic: thread?.id })
            }
          >
            <PlusCircle />
            {t("assign")}
          </button>
          <div className="at-fill" />
          <button
            className="convert"
            disabled={!source?.messageId}
            onClick={() =>
              brief
                ? view(brief)
                : compose({ kind: "requirement", room, thread })
            }
          >
            {brief ? <FileText /> : <Sparkles />}
            {t(brief ? "viewRequirement" : "convertRequirement")}
          </button>
          <button
            className="convert"
            disabled={!source?.messageId}
            onClick={() =>
              existing
                ? openTask(existing.id)
                : compose({ kind: "task", room, thread })
            }
          >
            {existing ? <ClipboardList /> : <Sparkles />}
            {t(existing ? "viewTask" : "convertTask")}
          </button>
        </div>
        {expanded && (
          <div className="bot-receipts">
            {!tasks.length && !notes.length && <small>{t("noRuns")}</small>}
            {tasks.map(taskCard)}
            {notes.map(noteCard)}
          </div>
        )}
      </>
    ),
    cards: room && (
      <>
        {notes.filter((n) => n.source.threadId === thread?.id).map(noteCard)}
        {tasks
          .filter(
            (r) => !r.source?.threadId || r.source.threadId === thread?.id,
          )
          .map(taskCard)}
      </>
    ),
    dialogs: (
      <>
        {room && editing && (
          <RoomDialog
            room={room}
            book={book}
            close={() => edit(false)}
            removed={removed}
          />
        )}
        {draft && (
          <GroupDraft
            book={book}
            projects={projects}
            answers={answers}
            intent={draft}
            close={() => compose(undefined)}
            created={(id) => {
              compose(undefined);
              if (!room && id) openTask(id);
            }}
          />
        )}
        {note && (
          <AppDialog title={t("requirement")} onClose={() => view(undefined)}>
            <div className="at-stack bot-form">
              <small>
                {note.source.roomName} ·{" "}
                {projects.find((p) => p.id === note.projectId)?.name ??
                  t("missing")}
              </small>
              <h3 className="text-base font-semibold">{note.title}</h3>
              <p className="at-text">{note.body}</p>
              <strong>{t("acceptance")}</strong>
              <p className="at-text">{note.criteria || t("confirmCriteria")}</p>
              {note.pending && (
                <p>
                  {t("questions")} · {note.pending}
                </p>
              )}
              <div className="at-actions">
                <button
                  className="app-button-primary"
                  onClick={() => {
                    view(undefined);
                    if (linked) openTask(linked.id);
                    else
                      compose({
                        kind: "task",
                        room: book.rooms.find(
                          (r) => r.id === note.source.roomId,
                        ),
                        requirement: note,
                      });
                  }}
                >
                  {t(linked ? "viewTask" : "convertTask")}
                </button>
              </div>
            </div>
          </AppDialog>
        )}
      </>
    ),
  };
}
