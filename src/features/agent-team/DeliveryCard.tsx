import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CopyTextButton } from "../../components/CopyTextButton";
import {
  Bookmark,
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
  latest = false,
  handoff,
}: {
  row: Delivery;
  chat?: boolean;
  group?: boolean;
  viewTerminal?: () => void;
  latest?: boolean;
  handoff?: (msg: string) => void;
}) {
  const t = useText(),
    navigate = useNavigate(),
    terminal = useOpenAgentTerminal();
  const [error, report] = useState("");
  const [result, set] = useState<{
    status: string | null;
    output: string;
    structured?: boolean;
  }>();
  const [busy, wait] = useState(false);
  const [excerpt, edit] = useState<string>();
  const target = row.target;
  const [watch, setWatch] = useState(true);
  useEffect(() => {
    if (!latest || !target || !watch || row.answer || row.state !== "sent")
      return;
    let stopped = false;
    let attempts = 0;
    let timer = window.setTimeout(read, 450);
    async function read() {
      if (stopped || ++attempts > 15) return;
      if (document.visibilityState === "hidden") {
        timer = window.setTimeout(read, 4000);
        return;
      }
      try {
        const value = await readOutput(row, t);
        if (stopped) return;
        set(value);
        if (
          value.status === "working" ||
          (!value.output && attempts < 4) ||
          (value.status === "idle" && attempts < 3) ||
          (row.turn && !value.structured && attempts < 4)
        )
          timer = window.setTimeout(read, 4000);
      } catch (e) {
        if (stopped) return;
        const message = getErrorMessage(e, t("changed"));
        if (message === t("notReady") && attempts < 6)
          timer = window.setTimeout(read, 2500);
        else report(message);
      }
    }
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [latest, target, row, t, watch]);
  async function refresh() {
    setWatch(false);
    wait(true);
    report("");
    set(undefined);
    try {
      set(await readOutput(row, t));
    } catch (e) {
      report(getErrorMessage(e, t("changed")));
    } finally {
      wait(false);
    }
  }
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
  const compact =
    chat && row.state === "sent" && !!answer && result?.status !== "working";
  return (
    <div className={chat ? "at-result at-chat-result" : "at-result"}>
      {(!compact || group) && (
        <div className="at-line">
          <strong>{row.name}</strong>
          <small className="at-fill">
            {row.machine?.name ?? t("local")} · {row.tool}
          </small>
          {!compact && (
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
      {row.warning && <p className="at-warn">{row.warning}</p>}
      {row.answer && <p className="at-text">{row.answer}</p>}
      {result?.structured && !row.answer && (
        <p className="at-text" aria-live="polite">
          {result.output}
        </p>
      )}
      {target && (
        <div className={chat ? "at-line at-turn-actions" : "at-line"}>
          {chat && answer && (
            <CopyTextButton
              text={answer}
              label={t("copyReply")}
              copiedMessage={t("copiedReply")}
            />
          )}
          <button
            title={t("read")}
            className="at-link"
            disabled={busy}
            onClick={() => void refresh()}
          >
            <RotateCw size={14} />
            {!chat && t("read")}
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
              <button
                title={t("collapse")}
                className="at-link"
                onClick={() => {
                  setWatch(false);
                  set(undefined);
                }}
              >
                {chat ? <ChevronUp size={15} /> : t("collapse")}
              </button>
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
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          {!result.structured && (
            <>
              <small>
                {t("screen")} · {result.status ?? "—"}
              </small>
              <pre>{result.output || t("noResult")}</pre>
            </>
          )}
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
