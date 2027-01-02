import { useState } from "react";
import { AppDialog } from "../../components/AppDialog";
import { getErrorMessage } from "../../lib/error";
import { dispatch } from "./dispatch";
import { useText } from "./text";
import { workspace, useBook } from "./store";
import {
  defaultOptions,
  type Room,
  type Thread,
  type Book,
  type ProjectRef,
} from "./model";
import { AssignmentFields, Pick, ProjectPick } from "./parts";
import {
  discussionLines,
  eligibleMembers,
  saveRequirement,
  sourceOf,
  summarize,
  type Brief,
  type Requirement,
} from "./groupWork";
import { provider } from "./providers";

export type DraftIntent = {
  kind: "task" | "requirement";
  room?: Room;
  thread?: Thread;
  requirement?: Requirement;
  prefill?: string;
  manualTopic?: string;
};
export function GroupDraft({
  book,
  projects,
  intent,
  answers,
  close,
  created,
}: {
  book: Book;
  projects: ProjectRef[];
  intent: DraftIntent;
  answers: Map<string, string>;
  close: () => void;
  created: (id?: string) => void;
}) {
  const t = useText();
  const { busy } = useBook();
  const { thread, requirement, prefill } = intent;
  const task = intent.kind === "task";
  const [roomId, selectRoom] = useState(intent.room?.id ?? "");
  const room = book.rooms.find((r) => r.id === roomId);
  const [summary] = useState(() =>
    thread && room ? summarize(thread, room, answers, t) : undefined,
  );
  // A public reply can arrive without changing the parent message id.
  const readDiscussion = () =>
    thread && room
      ? JSON.stringify(discussionLines(thread, room, answers))
      : undefined;
  const [original] = useState(readDiscussion);
  const currentDiscussion = () => readDiscussion() === original;
  const [draft, set] = useState<Brief>(
    () =>
      requirement ??
      summary ?? {
        title: prefill?.split("\n")[0].slice(0, 100) ?? "",
        body: prefill?.slice(0, 5600) ?? "",
        criteria: "",
        pending: "",
        projectId: "",
      },
  );
  const [picked, choose] = useState("");
  const [review, check] = useState("");
  const [submitting, wait] = useState(false);
  const [error, report] = useState("");
  const project = projects.find((p) => p.id === draft.projectId);
  const candidates = room ? eligibleMembers(book, room, project) : [];
  const suggested = candidates.find((m) =>
    (summary?.suggestion ?? requirement?.body)?.includes(m.name),
  );
  const owner = picked
    ? candidates.find((m) => m.id === picked)
    : (suggested ??
      candidates.find((m) => m.id === room?.replyTo) ??
      candidates[0]);
  const reviewer = candidates.find((m) => m.id === review && m !== owner);
  const ready =
    room &&
    project &&
    draft.title.trim() &&
    draft.body.trim() &&
    (!task || (owner && (!review || reviewer)));
  const edit = (patch: Partial<Brief>) => {
    set((old) => ({ ...old, ...patch }));
    report("");
  };
  function resetPeople() {
    choose("");
    check("");
  }
  async function submit() {
    if (!ready || !room || !project || submitting || busy) return;
    if (!currentDiscussion()) return report(t("discussionChanged"));
    if (intent.room && intent.room !== room) return report(t("changed"));
    wait(true);
    report("");
    try {
      const source = requirement
        ? { ...requirement.source, requirementId: requirement.id }
        : thread
          ? sourceOf(room, thread)
          : { ...sourceOf(room), threadId: intent.manualTopic };
      const title = draft.title.trim();
      if (!task) {
        const item: Requirement = {
          criteria: draft.criteria.trim(),
          pending: draft.pending.trim(),
          projectId: project.id,
          title,
          body: draft.body.trim(),
          source,
          id: crypto.randomUUID(),
          at: Date.now(),
        };
        await workspace.change((b) => saveRequirement(b, item, t));
      } else {
        if (!owner) throw new Error(t("changed"));
        const people = reviewer ? [owner, reviewer] : [owner];
        const body = [
          title,
          draft.body.trim(),
          draft.criteria.trim() &&
            t("acceptance") + " · " + draft.criteria.trim(),
          draft.pending.trim() && t("questions") + " · " + draft.pending.trim(),
        ]
          .filter(Boolean)
          .join("\n\n");
        const native =
          !/^Win/.test(navigator.platform) &&
          people.every((p) => provider(p.tool, !!p.machine).native);
        const result = await dispatch(
          {
            owner: owner.id,
            people,
            project,
            body,
            options: defaultOptions,
            task: true,
            native,
            groupSource: {
              ...source,
              seats: people.map((p) => room.seats[p.id]),
            },
            taskTitle: title,
            currentDiscussion,
          },
          t,
        );
        return created(result.task);
      }
      created();
    } catch (e) {
      report(getErrorMessage(e, t("failed")));
    } finally {
      wait(false);
    }
  }
  return (
    <AppDialog
      title={t(
        !task
          ? "convertRequirement"
          : thread || requirement || prefill
            ? "convertTask"
            : "assign",
      )}
      busy={submitting}
      onClose={close}
      className="max-w-2xl"
    >
      <div className="at-stack bot-form">
        {summary && (
          <div className="bot-summary">
            <strong>{t("discussionSummary")}</strong>
            <small>
              {room?.name} · {thread?.title}
            </small>
            {summary.pending && (
              <p>
                {t("questions")} · {summary.pending}
              </p>
            )}
          </div>
        )}
        {requirement && (
          <p>
            {room?.name} · {requirement.title}
          </p>
        )}
        {!intent.room && (
          <Pick
            label={t("targetGroup")}
            value={roomId}
            onChange={(id) => {
              selectRoom(id);
              resetPeople();
            }}
            options={[
              ["", t("selectGroup")],
              ...book.rooms.map((r): [string, string] => [r.id, r.name]),
            ]}
          />
        )}
        <label>
          {t(task ? "taskTitle" : "requirementTitle")}
          <input
            data-initial-focus
            className="app-input"
            maxLength={100}
            value={draft.title}
            onChange={(e) => edit({ title: e.target.value })}
          />
        </label>
        <label>
          {t(task ? "taskBody" : "requirementBody")}
          <textarea
            className="app-input"
            rows={4}
            maxLength={5600}
            value={draft.body}
            onChange={(e) => edit({ body: e.target.value })}
          />
        </label>
        <label>
          {t("acceptance")}
          <textarea
            className="app-input"
            rows={2}
            maxLength={1500}
            placeholder={t("confirmCriteria")}
            value={draft.criteria}
            onChange={(e) => edit({ criteria: e.target.value })}
          />
        </label>
        {(summary || requirement) && (
          <label>
            {t("questions")}
            <input
              className="app-input"
              maxLength={500}
              value={draft.pending}
              onChange={(e) => edit({ pending: e.target.value })}
            />
          </label>
        )}
        <ProjectPick
          projects={projects}
          value={project?.id ?? ""}
          choose={(projectId) => {
            edit({ projectId });
            resetPeople();
          }}
        />
        {task && !!candidates.length && owner && (
          <AssignmentFields
            team={candidates}
            executor={owner.id}
            review={review}
            onChange={(id, reviewer) => {
              choose(id);
              check(reviewer);
            }}
          />
        )}
        {task && room && project && !candidates.length && (
          <p role="status" className="text-warning">
            {t("noCandidate")}
          </p>
        )}
        {task && !room && !book.rooms.length && (
          <p role="status">{t("createGroupFirst")}</p>
        )}
        {error && (
          <p role="alert" className="text-danger">
            {error}
          </p>
        )}
        <div className="at-actions">
          <small className="at-fill">
            {t(task ? "dispatchHint" : "requirementHint")}
          </small>
          <button
            className="app-button-secondary"
            disabled={submitting}
            onClick={close}
          >
            {t("cancel")}
          </button>
          <button
            className="app-button-primary"
            disabled={!ready || submitting || busy}
            onClick={() => void submit()}
          >
            {t(
              submitting
                ? "sending"
                : task
                  ? "confirmTask"
                  : "createRequirement",
            )}
          </button>
        </div>
      </div>
    </AppDialog>
  );
}
