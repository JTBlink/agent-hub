import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, CircleAlert, LoaderCircle } from "lucide-react";
import { herdrAgentLabel } from "../../lib/terminalAgents";
import type { Delivery } from "./model";
import { attention, type Reading } from "./replyStatus";
import { useText } from "./text";

function Elapsed({ start }: { start: number }) {
  const t = useText();
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => tick(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <span className="at-elapsed">
      {t("seconds").replace(
        "{n}",
        String(Math.max(0, Math.floor((now - start) / 1000))),
      )}
    </span>
  );
}

export function TurnStatus({
  row,
  result,
  sentAt,
  live,
  watching,
  paused,
  sending,
  terminal,
  progress,
}: {
  row: Delivery;
  result?: Reading;
  sentAt?: number;
  live: boolean;
  watching: boolean;
  paused: boolean;
  sending: boolean;
  terminal?: () => void;
  progress?: string;
}) {
  const t = useText();
  const { t: translate } = useTranslation();
  const [details, toggle] = useState(false);
  const status = result?.status;
  const blocked = watching && attention(status);
  const working = watching && status === "working";
  const waiting =
    watching &&
    !result?.structured &&
    (!result || (!result.manual && !!row.turn));
  const elapsed =
    sentAt && result?.receivedAt
      ? Math.max(1, Math.ceil((result.receivedAt - sentAt) / 1000))
      : undefined;
  const label =
    row.state === "sending"
      ? t(sending ? "sending" : "unknown")
      : row.state !== "sent"
        ? t(row.state)
        : status === "interrupted"
          ? t("interrupted")
          : status === "error"
            ? translate("herdr.states.error")
            : row.answer && !result?.structured
              ? t("savedExcerpt")
              : paused
                ? t("autoPaused")
                : blocked || working
                  ? translate("herdr.states." + status)
                  : result?.structured && status !== "working"
                    ? elapsed
                      ? t("workedFor").replace("{n}", String(elapsed))
                      : translate("herdr.states.done")
                    : waiting
                      ? t("waiting")
                      : row.turn
                        ? t("noReply")
                        : t("sent");
  const spinning = sending || (!blocked && !paused && (working || waiting));
  return (
    <div className="at-turn-status">
      <div className="at-line">
        <button
          type="button"
          title={t("turnDetails")}
          aria-expanded={details}
          onClick={() => toggle(!details)}
        >
          {spinning ? (
            <LoaderCircle size={13} className="motion-safe:animate-spin" />
          ) : blocked ? (
            <CircleAlert size={13} />
          ) : null}
          <span role="status">{label}</span>
          {spinning && sentAt && live && <Elapsed start={sentAt} />}
          <ChevronRight size={12} />
        </button>
        {blocked && terminal && (
          <button className="at-link" onClick={terminal}>
            {t("terminalMode")}
          </button>
        )}
      </div>
      {progress && (details || working) && (
        <p className="at-progress">{progress}</p>
      )}
      {details && (
        <div className="at-turn-info">
          <span>
            {row.name} · {herdrAgentLabel(row.tool)} ·{" "}
            {row.machine?.name ?? t("local")}
          </span>
          <span>{row.path}</span>
          {sentAt && (
            <span>
              {t("sentAt")} {new Date(sentAt).toLocaleString()}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
