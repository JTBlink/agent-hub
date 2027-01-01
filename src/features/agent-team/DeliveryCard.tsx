import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { CopyTextButton } from "../../components/CopyTextButton";
import {
  Bookmark,
  Reply,
  ChevronUp,
  ArrowUpRight,
  RotateCw,
  TerminalSquare,
} from "lucide-react";
import { useOpenAgentTerminal } from "../../hooks/useNavigateWorkspace";
import { getErrorMessage } from "../../lib/error";
import { remoteUrl } from "@app/herdr";
import { DEFAULT_HERDR_SESSION } from "@app/herdr";
import { type Delivery, type Book } from "./model";
import { ChatAnswer } from "./ChatAnswer";
import { TurnStatus } from "./TurnStatus";
import { useDeliveryOutput } from "./useDeliveryOutput";
import { type SessionTurn } from "./sessionTimeline";
import { readOutput } from "./runtime";
import { workspace } from "./store";
import { useText } from "./text";

function note(book: Book, row: Delivery, answer: string): Book {
  return {
    ...book,
    threads: book.threads.map((thread) => ({
      ...thread,
      messages: thread.messages.map((m) => ({
        ...m,
        deliveries: m.deliveries.map((d) =>
          d.id === row.id ? { ...d, answer } : d,
        ),
      })),
    })),
  };
}
export function DeliveryCard({
  row,
  viewTerminal,
  chat,
  group,
  sentAt,
  turn,
  sending = false,
  quote,
  coreStatus,
  latest = false,
  restore = false,
  handoff,
}: {
  row: Delivery;
  chat?: boolean;
  group?: boolean;
  sentAt?: number;
  turn?: SessionTurn;
  sending?: boolean;
  quote?: (text: string) => void;
  coreStatus?: string;
  viewTerminal?: () => void;
  latest?: boolean;
  restore?: boolean;
  handoff?: (msg: string) => void;
}) {
  const t = useText(),
    navigate = useNavigate(),
    terminal = useOpenAgentTerminal();
  const [excerpt, edit] = useState<string>();
  const target = row.target;
  const {
    element,
    result: read,
    error,
    report,
    busy,
    wait,
    refresh,
    collapse,
    watch,
    paused,
    live,
  } = useDeliveryOutput(row, latest && !turn, !!chat, sentAt, restore);
  const result = turn
    ? {
        structured: true,
        output: turn.answer || (read?.structured ? read.output : ""),
        status:
          turn.status === "working" ? (coreStatus ?? turn.status) : turn.status,
        receivedAt: turn.finishedAt ?? undefined,
      }
    : read;
  async function open() {
    if (!target) return;
    wait(true);
    report("");
    try {
      await readOutput(row, t);
      if ("local" in target) terminal(target.local);
      else
        navigate(
          remoteUrl({
            session: DEFAULT_HERDR_SESSION,
            machine: target.machine,
            ...target.pane,
            pane: target.pane.address,
          }),
        );
    } catch (e) {
      report(getErrorMessage(e, t("changed")));
    } finally {
      wait(false);
    }
  }
  const answer = row.answer || (result?.structured ? result.output : "");
  return (
    <div
      ref={element}
      className={chat ? "at-result at-chat-result" : "at-result"}
    >
      {(!chat || group) && (
        <div className="at-line">
          <strong>{row.name}</strong>
          <small className="at-fill">
            {row.machine?.name ?? t("local")} · {row.tool}
          </small>
          {!chat && (
            <span className={row.state === "sent" ? "at-good" : "at-warn"}>
              {t(
                result?.status === "working"
                  ? "working"
                  : row.state === "sending"
                    ? "unknown"
                    : row.state,
              )}
            </span>
          )}
        </div>
      )}
      {chat && (
        <TurnStatus
          row={row}
          result={result}
          sentAt={turn?.at ?? sentAt}
          live={live || !!turn}
          watching={latest && !error && (watch || !!turn)}
          paused={paused}
          sending={sending && row.state === "sending"}
          terminal={viewTerminal}
          progress={turn?.progress}
        />
      )}
      {row.warning && <p className="at-warn">{row.warning}</p>}
      {answer &&
        (chat ? (
          <ChatAnswer text={answer} />
        ) : (
          <p className="at-text">{answer}</p>
        ))}
      {target && (
        <div className={chat ? "at-line at-turn-actions" : "at-line"}>
          {chat && answer && (
            <CopyTextButton
              text={answer}
              label={t("copyReply")}
              copiedMessage={t("copiedReply")}
            />
          )}
          {chat && answer && quote && (
            <button
              className="at-link"
              title={t("replyQuote")}
              onClick={() => quote(answer)}
            >
              <Reply size={14} />
            </button>
          )}
          <button
            title={t("read")}
            className="at-link"
            disabled={busy}
            onClick={() => void refresh()}
          >
            <RotateCw size={14} />
            {(!chat || (row.machine && !answer)) && t("read")}
          </button>
          <button
            className="at-link"
            disabled={busy}
            title={t("terminal")}
            onClick={viewTerminal ?? (() => void open())}
          >
            <TerminalSquare size={14} />
            {!chat && t("terminal")}
            {!viewTerminal && <ArrowUpRight size={13} />}
          </button>
          {result && (
            <>
              {!turn && (
                <button
                  title={t("collapse")}
                  className="at-link"
                  onClick={collapse}
                >
                  {chat ? <ChevronUp size={15} /> : t("collapse")}
                </button>
              )}
              <button
                className="at-link"
                title={t("saveExcerpt")}
                onClick={() =>
                  edit(
                    row.answer ??
                      (result.structured ? result.output.slice(0, 4000) : ""),
                  )
                }
              >
                {chat ? <Bookmark size={15} /> : t("saveExcerpt")}
              </button>
            </>
          )}
          {row.answer && handoff && (
            <button className="at-link" onClick={() => handoff(row.answer!)}>
              {t("handoff")}
            </button>
          )}
          {chat && sentAt !== undefined && (
            <time
              dateTime={new Date(sentAt).toISOString()}
              title={new Date(sentAt).toLocaleString()}
            >
              {new Date(sentAt).toLocaleTimeString(undefined, {
                hour: "2-digit",
                minute: "2-digit",
                hour12: false,
              })}
            </time>
          )}
        </div>
      )}
      {chat && row.machine && !answer && paused && !read?.manual && (
        <small>{t("remoteReplyHint")}</small>
      )}
      {error && <p role="alert">{error}</p>}
      {result && !result.structured && (!chat || read?.manual) && (
        <>
          <small>
            {t("screen")} · {result.status ?? "—"}
          </small>
          <pre>{result.output || t("noResult")}</pre>
        </>
      )}
      {excerpt !== undefined && (
        <>
          <label>
            {t("excerptHint")}
            <textarea
              rows={3}
              maxLength={4000}
              value={excerpt}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <div className="at-actions">
            <button
              className="app-button-secondary"
              onClick={() => edit(undefined)}
            >
              {t("cancel")}
            </button>
            <button
              className="app-button-primary"
              onClick={() =>
                void workspace
                  .change((b) => note(b, row, excerpt.trim()))
                  .then(() => edit(undefined))
                  .catch(() => {})
              }
            >
              {t("save")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
