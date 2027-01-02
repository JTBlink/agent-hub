import { useEffect, useState, useRef } from "react";
import { Square } from "lucide-react";
import { ReplyActions, type ReplyLinks } from "./ReplyActions";
import { getErrorMessage } from "../../lib/error";
import { ChatAnswer } from "./ChatAnswer";
import { TurnStatus } from "./TurnStatus";
import type { Delivery } from "./model";
import { nativeControl, nativeRunning, type NativeState } from "./nativeChat";
import { useBook, workspace } from "./store";
import { useText } from "./text";

export function NativeTurn({
  replies,
  row,
  at,
  quote,
  label,
  onBusy,
  onUsage,
  links,
  sending,
}: {
  replies?: Map<string, string>;
  row: Delivery;
  at: number;
  quote?: (text: string) => void;
  sending: boolean;
  label?: string;
  onBusy?: (id: string, busy: boolean) => void;
  links?: ReplyLinks;
  onUsage?: (report: import("./ContextMeter").UsageReport) => void;
}) {
  const t = useText();
  const [state, set] = useState<NativeState>({ status: "waiting" });
  const [error, report] = useState("");
  const [pending, setPending] = useState(false);
  const token = useRef(0);
  const running = nativeRunning(state);
  useEffect(() => {
    if (!replies || !state.answer || state.status !== "done") return;
    const cache = replies;
    cache.set(row.id, state.answer);
    return () => {
      cache.delete(row.id);
    };
  }, [replies, row.id, state.answer, state.status]);
  useEffect(() => {
    onUsage?.({ id: row.id, value: state.contextUsage });
  }, [onUsage, row.id, state.contextUsage]);
  const { busy, error: blocked } = useBook();
  const unconfirmed = state.status === "unknown" || state.status === "error";
  // A desktop can close after the worker accepts a turn but before the journal
  // records its receipt. Only reconcile a verified session, never resubmit.
  useEffect(() => {
    if (
      !onBusy ||
      sending ||
      busy ||
      blocked ||
      row.state === "sent" ||
      !state.session ||
      unconfirmed
    )
      return;
    void workspace
      .change((book) => ({
        ...book,
        threads: book.threads.map((th) =>
          th.native
            ? {
                ...th,
                messages: th.messages.map((m) => ({
                  ...m,
                  deliveries: m.deliveries.map((d) =>
                    d.id === row.id
                      ? { ...d, state: "sent" as const, warning: undefined }
                      : d,
                  ),
                })),
              }
            : th,
        ),
      }))
      .catch((e) => report(getErrorMessage(e, t("unknown"))));
  }, [onBusy, sending, busy, blocked, row, state.session, unconfirmed, t]);
  useEffect(() => {
    onBusy?.(row.id, running || unconfirmed);
  }, [row.id, running, unconfirmed, onBusy]);
  useEffect(() => {
    if (sending || !running || pending) return;
    let after: number | undefined;
    let closed = false;
    let timer: number | undefined;
    let loading = false;
    const request = token.current;
    const read = async () => {
      if (closed || document.hidden || loading) return;
      loading = true;
      window.clearTimeout(timer);
      let next = 800;
      try {
        const value = await nativeControl(row.id, "read", undefined, after);
        if (closed || request !== token.current) return;
        const previous = after;
        after = value.seq;
        if (!previous || previous !== value.seq || !nativeRunning(value))
          set((old) => ({
            ...value,
            events: previous
              ? [...(old.events ?? []), ...(value.events ?? [])].slice(-64)
              : value.events,
          }));
        report("");
        if (!nativeRunning(value)) return;
        next = value.seq ? 80 : 500;
      } catch (e) {
        if (closed || request !== token.current) return;
        report(getErrorMessage(e, t("failed")));
        next = 5000;
      } finally {
        loading = false;
      }
      if (!closed) timer = window.setTimeout(read, next);
    };
    void read();
    document.addEventListener("visibilitychange", read);
    return () => {
      closed = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [row.id, sending, running, pending, t]);
  async function respond(action: "allow" | "deny" | "stop") {
    if (pending) return;
    token.current++;
    setPending(true);
    try {
      set(await nativeControl(row.id, action, state.request));
      report("");
    } catch (e) {
      report(getErrorMessage(e, t("unknown")));
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="at-result at-chat-result">
      {label && <strong>{label}</strong>}
      <TurnStatus
        row={row}
        live={running}
        sending={sending}
        watching={running}
        paused={false}
        sentAt={state.startedAt ?? at}
        result={{
          status: state.status,
          structured: state.status === "done" || state.status === "interrupted",
          output: state.answer ?? "",
          receivedAt: state.finishedAt,
        }}
      />
      {state.events?.some((e) => e.kind === "activity") && (
        <details className="at-native-activities">
          <summary>{state.activity ?? t("turnDetails")}</summary>
          {state.events
            .filter((e) => e.kind === "activity")
            .map((e) => (
              <div key={e.seq}>
                <small>{e.name}</small>
                {e.output && <pre>{e.output}</pre>}
              </div>
            ))}
        </details>
      )}
      {state.answer && <ChatAnswer text={state.answer} />}
      {state.status === "permission" && state.request && !error && (
        <div className="at-turn-info">
          <pre>{state.detail}</pre>
          <div className="at-line">
            <button
              className="app-button-secondary"
              disabled={pending}
              onClick={() => void respond("deny")}
            >
              {t("deny")}
            </button>
            {state.canAllow !== false && (
              <button
                className="app-button-primary"
                disabled={pending}
                onClick={() => void respond("allow")}
              >
                {t("allowOnce")}
              </button>
            )}
          </div>
        </div>
      )}
      <div className="at-line at-turn-actions">
        {state.answer && (
          <ReplyActions
            answer={state.answer}
            quote={quote}
            links={!running ? links : undefined}
            at={state.finishedAt ?? at}
          />
        )}
        {running && state.status !== "waiting" && (
          <button
            className="at-link"
            disabled={pending || state.status === "stopping"}
            onClick={() => void respond("stop")}
          >
            <Square size={12} />
            {t("stop")}
          </button>
        )}
      </div>
      {unconfirmed && <small>{t("nativeUnconfirmed")}</small>}
      {(error || state.error || row.warning) && (
        <p role="alert">{error || state.error || row.warning}</p>
      )}
    </div>
  );
}
