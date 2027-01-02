import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import {
  getAutomationHistory,
  getAutomationOutput,
  type AutomationRun,
} from "../../lib/tauri";
import { getErrorMessage } from "../../lib/error";
import type { Book, Run, RunState } from "./model";
import { Page } from "./parts";
import { useText } from "./text";
import { workspace } from "./store";
import { updateRun } from "./dispatch";
import { NativeTurn } from "./NativeTurn";
import { DeliveryCard } from "./DeliveryCard";

export function ExecutionEvidence({
  book,
  run,
  taskId,
  title,
  open,
}: {
  book: Book;
  run?: Run;
  taskId: string;
  title: string;
  open?: (id: string) => void;
}) {
  const t = useText();
  const [revision, refresh] = useState(0);
  const [list, set] = useState<AutomationRun[]>([]);
  const [log, read] = useState("");
  const [error, report] = useState("");
  const [checking, wait] = useState(false);
  const [checked, mark] = useState(false);
  const existing = (id: string) =>
    book.runs.find((r) => r.taskId === taskId && r.runId === id);
  useEffect(() => {
    let live = true;
    getAutomationHistory(taskId)
      .then((history) => {
        if (!live) return;
        mark(true);
        set(
          history.runs.filter((r) =>
            run?.runId
              ? run.runId === r.id
              : !run?.previousRuns?.includes(r.id),
          ),
        );
      })
      .catch((e) => {
        if (live) report(getErrorMessage(e, t("failed")));
      })
      .finally(() => {
        if (live) wait(false);
      });
    return () => {
      live = false;
    };
  }, [revision, run?.runId, run?.previousRuns, taskId, t]);
  async function bind(item: AutomationRun) {
    const id = run?.id ?? crypto.randomUUID();
    const state: RunState =
      item.status === "completed" && !item.exit_code
        ? "review"
        : item.status === "error" || item.exit_code
          ? "failed"
          : "unknown";
    try {
      await workspace.change((b) => {
        if (
          b.runs.some((r) => r.taskId === taskId && r.runId === item.id) ||
          (run && (!b.runs.includes(run) || run.state === "archived"))
        )
          throw new Error(t("changed"));
        if (run) return updateRun(b, id, { runId: item.id, state });
        const at = Date.parse(item.started_at ?? "");
        return {
          ...b,
          runs: [
            {
              id,
              title,
              taskId,
              projectId: "",
              runId: item.id,
              state,
              at: Number.isFinite(at) ? at : Date.now(),
              notes: [],
            },
            ...b.runs,
          ],
        };
      });
      open?.(id);
    } catch (e) {
      report(getErrorMessage(e, t("failed")));
    }
  }
  return (
    <div className="at-stack">
      <div className="at-line">
        <small className="at-fill">
          {run ? (run.runId ?? t("matchRun")) : t("importHint")}
        </small>
        <button
          className="at-link"
          disabled={checking}
          onClick={() => {
            wait(true);
            report("");
            read("");
            refresh((n) => n + 1);
          }}
        >
          <RefreshCw size={15} />
          {t("checkRuns")}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {checked && !list.length && <small>{t("noEvidence")}</small>}
      {list.map((item) => (
        <div className="at-row" key={item.id}>
          <div className="at-fill">
            <strong>
              {item.started_at} · {t(item.status)}
            </strong>
            <small>
              {item.id} · {item.exit_code ?? "—"} · {item.agent_activity ?? ""}
            </small>
          </div>
          {item.has_output && (
            <button
              className="at-link"
              onClick={() =>
                void getAutomationOutput(taskId, item.id)
                  .then((o) => read(item.id + "\n" + o.content))
                  .catch((e) => report(getErrorMessage(e, t("failed"))))
              }
            >
              {t("logs")}
            </button>
          )}
          {!run?.runId &&
            run?.state !== "archived" &&
            item.finished_at &&
            (existing(item.id) ? (
              open && (
                <button
                  className="at-link"
                  onClick={() => open(existing(item.id)!.id)}
                >
                  {t("progress")}
                </button>
              )
            ) : (
              <button
                className="app-button-secondary"
                onClick={() => void bind(item)}
              >
                {t(run ? "bind" : "importRun")}
              </button>
            ))}
        </div>
      ))}
      {log && <pre>{log}</pre>}
    </div>
  );
}

export function RunPage({
  book,
  run,
  back,
  follow,
}: {
  book: Book;
  run: Run;
  back: () => void;
  follow: (thread: string, body: string) => void;
}) {
  const t = useText(),
    nav = useNavigate();
  const [note, edit] = useState("");
  const msg = book.threads
    .find((th) => th.id === run.thread)
    ?.messages.find((m) => m.id === run.message);
  async function finish(state: RunState) {
    await workspace.change((b) =>
      updateRun(b, run.id, { state, notes: [...run.notes, note.trim()] }),
    );
    edit("");
  }
  return (
    <Page title={t("progress")} back={back}>
      <h2>{run.title}</h2>
      {run.source && (
        <small>
          {t("targetGroup")} · {run.source.roomName}
        </small>
      )}
      <div className="at-line">
        <strong>{t(run.state === "pending" ? "unknown" : run.state)}</strong>
        <small>{new Date(run.at).toLocaleString()}</small>
      </div>
      {run.taskId && (
        <>
          <button
            className="at-link"
            onClick={() =>
              nav("/automation?task=" + encodeURIComponent(run.taskId!))
            }
          >
            {t("details")}
            <ArrowUpRight size={14} />
          </button>
          <ExecutionEvidence
            book={book}
            run={run}
            taskId={run.taskId}
            title={run.title}
          />
        </>
      )}
      {book.threads
        .find((th) => th.id === run.thread)
        ?.messages.filter((m) => m.id !== run.message)
        .map((m) => (
          <details key={m.id}>
            <summary>{t("prior")}</summary>
            <p>{m.body}</p>
            {m.deliveries.map((d) =>
              d.native ? (
                <NativeTurn
                  key={d.id}
                  row={d}
                  at={m.at}
                  label={d.name}
                  sending={false}
                />
              ) : (
                <p key={d.id}>
                  {d.name} ·{" "}
                  {d.answer || t(d.state === "sending" ? "unknown" : d.state)}
                </p>
              ),
            )}
          </details>
        ))}
      {msg && (
        <>
          <p className="at-text">{msg.body}</p>
          {msg.deliveries.map((d) =>
            d.native ? (
              <NativeTurn
                key={d.id}
                row={d}
                at={msg.at}
                label={d.name}
                sending={false}
              />
            ) : (
              <DeliveryCard
                key={d.id}
                row={d}
                latest={run.state !== "archived"}
              />
            ),
          )}
        </>
      )}
      {run.notes.map((n, i) => (
        <p className="at-text" key={i}>
          {n}
        </p>
      ))}
      {run.state !== "archived" && (
        <>
          <label>
            {t("evidence")}
            <textarea
              value={note}
              onChange={(e) => edit(e.target.value)}
              maxLength={1800}
              rows={3}
            />
          </label>
          <div className="at-actions">
            {run.thread && run.state === "returned" ? (
              <button
                className="app-button-secondary"
                onClick={() => follow(run.thread!, run.notes.at(-1) ?? "")}
              >
                {t("retry")}
              </button>
            ) : (
              run.thread && (
                <button
                  disabled={!note.trim()}
                  className="app-button-secondary"
                  onClick={() =>
                    void finish("returned")
                      .then(() => follow(run.thread!, note))
                      .catch(() => {})
                  }
                >
                  {t("return")}
                </button>
              )
            )}
            <button
              disabled={!note.trim()}
              className="app-button-primary"
              onClick={() => void finish("archived").catch(() => {})}
            >
              {t(
                (run.taskId && !run.runId) ||
                  run.state === "returned" ||
                  run.state === "failed" ||
                  run.state === "unknown" ||
                  run.state === "pending"
                  ? "archiveException"
                  : "archive",
              )}
            </button>
          </div>
        </>
      )}
    </Page>
  );
}
