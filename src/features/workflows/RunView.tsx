import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Circle,
  ClipboardCheck,
  Clock3,
  ExternalLink,
  LoaderCircle,
  Play,
  RefreshCw,
} from "lucide-react";
import { AppDialog } from "../../components/AppDialog";
import { getErrorMessage } from "../../lib/error";
import { RunHistory } from "./RunHistory";
import { receipts, finished, type Run, type Receipt } from "./engine";
import type { WorkflowPort } from "./ports";

import { targetLabel } from "./definitions";
interface Props {
  run: Run;
  port: WorkflowPort;
  back: () => void;
  visit?: (url: string) => void;
  commit: (action: Receipt["result"] | "refresh", note: string) => void;
  send: (confirmed: Awaited<ReturnType<WorkflowPort["prepare"]>>) => void;
  busy: boolean;
  message: string;
  retry?: () => void;
  retryBlocked: boolean;
}
export function RunView({
  run: r,
  port,
  back,
  visit,
  commit,
  send,
  busy,
  message,
  retry,
  retryBlocked,
}: Props) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const [note, setNote] = useState("");
  const [detail, setDetail] = useState("");
  const [error, setError] = useState("");
  const [loading, load] = useState(false);
  const [confirm, setConfirm] =
    useState<Awaited<ReturnType<WorkflowPort["prepare"]>>>();
  const current = r.plan.steps.find((s) => s.id === r.node)!;
  const target = r.binding;
  const done = finished(r);
  const [verified, setVerified] = useState(false);
  const previous = receipts(r)
    .reverse()
    .find((e) => e.result === "passed" && e.note.trim());
  async function read(prepare: boolean) {
    load(true);
    setError("");
    setDetail("");
    setVerified(false);
    try {
      if (prepare) setConfirm(await port.prepare(r, note));
      else setDetail(await port.evidence(r));
    } catch (e) {
      const code = getErrorMessage(e, t("changed"));
      setError(t(code, { defaultValue: code }));
    } finally {
      load(false);
    }
  }
  function act(action: Receipt["result"] | "refresh") {
    commit(action, note);
  }
  return (
    <section className="wf-detail">
      <header className="wf-bar">
        <button className="app-button-ghost" onClick={back}>
          <ArrowLeft size={16} />
          {t("runs")}
        </button>
        <strong>{r.plan.name}</strong>
        <small>
          {r.live ? "v" + r.version : t(r.singleStep ? "rehearse" : "simulate")}
        </small>
        <span className="wf-fill" />
        <span className="wf-pill" data-state={r.status}>
          {t(r.status)}
        </span>
      </header>
      <div className="wf-scroller">
        <div className="wf-journal">
          <p className="wf-muted">
            {new Date(r.at).toLocaleString()} · {r.id}
          </p>
          {r.singleStep && <p className="wf-muted">{t("rehearseHint")}</p>}
          <RunHistory
            busy={busy}
            error={message}
            run={r}
            retry={retry}
            blocked={retryBlocked}
          />
          {!done && (
            <div className="wf-event wf-current">
              <Circle size={16} />
              <div className="wf-fill">
                <strong>{current.name}</strong>
                {target && <p>{targetLabel(target, t)}</p>}
                <p className="wf-wrap">{current.body}</p>
                <small>
                  {r.sentAt && new Date(r.sentAt).toLocaleString() + " · "}
                  {r.request}
                </small>
                {r.baseline?.last && (
                  <small>
                    {t("baseline")} · {r.baseline.last}
                  </small>
                )}
                {r.status === "waiting" && (
                  <p>
                    {t(
                      r.recovery && !r.events.length
                        ? "retryWaiting"
                        : "waitingHint",
                    )}
                  </p>
                )}
                {r.status === "verify" && (
                  <>
                    <p>{t("verifyHint")}</p>
                    <div className="wf-actions">
                      <button
                        className="app-button-secondary"
                        disabled={loading}
                        onClick={() => void read(false)}
                      >
                        <RefreshCw size={14} />
                        {t("evidence")}
                      </button>
                      {target && visit && (
                        <button
                          className="app-button-ghost"
                          onClick={() =>
                            visit(
                              "member" in target
                                ? "/agents?run=" + encodeURIComponent(r.request)
                                : target.machine === "local"
                                  ? "/automation?task=" +
                                    encodeURIComponent(target.task)
                                  : "/automation?machine=" +
                                    encodeURIComponent(target.machine),
                            )
                          }
                        >
                          {t("openSource")}
                          <ExternalLink size={14} />
                        </button>
                      )}
                    </div>
                    {detail && <pre>{detail}</pre>}
                  </>
                )}
                {error && <p role="alert">{error}</p>}
                {loading && <LoaderCircle size={16} className="animate-spin" />}
                {r.live &&
                  ["verify", "approval", "condition"].includes(r.status) && (
                    <textarea
                      className="app-input"
                      value={note}
                      aria-label={t("note")}
                      onChange={(e) => {
                        setNote(e.target.value);
                        setVerified(false);
                      }}
                      maxLength={1500}
                      placeholder={t("note")}
                    />
                  )}
                {r.live && r.status === "verify" && (
                  <label className="wf-attest">
                    <input
                      type="checkbox"
                      checked={verified}
                      disabled={loading || !note.trim()}
                      onChange={(e) => setVerified(e.target.checked)}
                    />
                    {t("attest")}
                  </label>
                )}
                {r.live &&
                  r.status === "ready" &&
                  target &&
                  "member" in target &&
                  previous && (
                    <button
                      className="app-button-ghost wf-insert"
                      disabled={!!note.trim()}
                      onClick={() => setNote(previous.note)}
                    >
                      {t("insertReceipt")}
                    </button>
                  )}
                <div className="wf-actions">
                  {r.status === "ready" &&
                    (r.live ? (
                      <button
                        className="app-button-primary"
                        disabled={loading}
                        onClick={() => void read(true)}
                      >
                        <Play size={14} />
                        {t("preview")}
                      </button>
                    ) : (
                      <>
                        <button
                          className="app-button-primary"
                          onClick={() => act("passed")}
                        >
                          {t("passSim")}
                        </button>
                        <button
                          className="app-button-secondary"
                          onClick={() => act("failed")}
                        >
                          {t("failSim")}
                        </button>
                      </>
                    ))}
                  {r.status === "verify" && (
                    <>
                      <button
                        className="app-button-primary"
                        disabled={!note.trim() || !verified || loading}
                        onClick={() => act("passed")}
                      >
                        {t("verified")}
                      </button>
                      <button
                        className="app-button-secondary"
                        disabled={!note.trim() || !verified || loading}
                        onClick={() => act("failed")}
                      >
                        {t("verifyFailed")}
                      </button>
                    </>
                  )}
                  {r.status === "condition" && (
                    <>
                      <button
                        className="app-button-primary"
                        onClick={() => act("yes")}
                      >
                        {t("yes")}
                      </button>
                      <button
                        className="app-button-secondary"
                        onClick={() => act("no")}
                      >
                        {t("no")}
                      </button>
                    </>
                  )}
                  {r.status === "approval" && (
                    <>
                      <button
                        className="app-button-primary"
                        onClick={() => act("approved")}
                      >
                        <ClipboardCheck size={14} />
                        {t("approve")}
                      </button>
                      <button
                        className="app-button-secondary"
                        onClick={() => act("rejected")}
                      >
                        {t("reject")}
                      </button>
                    </>
                  )}
                  {r.live &&
                    r.status === "ready" &&
                    target &&
                    "member" in target && (
                      <textarea
                        aria-label={t("handoff")}
                        className="app-input"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        maxLength={2000}
                        placeholder={t("handoff")}
                      />
                    )}
                  {(r.status === "waiting" ||
                    (r.live &&
                      r.status === "ready" &&
                      !!error &&
                      !note.trim())) && (
                    <button
                      className="app-button-primary"
                      onClick={() => act("refresh")}
                    >
                      <Clock3 size={14} />
                      {t("rematch")}
                    </button>
                  )}
                  {r.status !== "verify" && (
                    <button
                      className="app-button-ghost"
                      onClick={() => act("cancelled")}
                    >
                      {t("stop")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
      {confirm && (
        <AppDialog
          title={t("preview")}
          busy={busy}
          onClose={() => setConfirm(undefined)}
        >
          <div className="wf-confirm">
            <strong>{target && targetLabel(target, t)}</strong>
            <p>{t(port.demo ? "demoHint" : "dispatchHint")}</p>
            {confirm.prompt && <pre>{confirm.prompt}</pre>}
            <div className="wf-actions">
              <button
                disabled={busy}
                className="app-button-secondary"
                onClick={() => setConfirm(undefined)}
              >
                {t("cancel")}
              </button>
              <button
                disabled={busy}
                className="app-button-primary"
                onClick={() => {
                  setConfirm(undefined);
                  send(confirm);
                }}
              >
                {t(port.demo ? "demoSend" : "send")}
              </button>
            </div>
          </div>
        </AppDialog>
      )}
    </section>
  );
}
