import { provider } from "./providers";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight, CircleAlert, LoaderCircle } from "lucide-react";
import type { Delivery } from "./model";
import { attention, expectsReply, type Reading } from "./replyStatus";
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
    !result?.closed &&
    !result?.structured &&
    (!result || (!result.manual && expectsReply(row)));
  const elapsed =
    sentAt && result?.receivedAt
      ? Math.max(1, Math.ceil((result.receivedAt - sentAt) / 1000))
      : undefined;
  function describe() {
    if (sending && row.state === "sending") return t("sending");
    if (
      status === "unknown" ||
      status === "stopping" ||
      status === "waiting" ||
      status === "interrupted"
    )
      return t(status);
    if (status === "error") return translate("herdr.states.error");
    if (!row.native && row.state !== "sent")
      return t(row.state === "sending" ? "unknown" : row.state);
    if (row.answer && !result?.structured) return t("savedExcerpt");
    if (result?.closed && !result.output) return t("noArchivedReply");
    if (paused) return t("autoPaused");
    if (blocked || working) return translate("herdr.states." + status);
    if (result?.structured && status !== "working")
      return elapsed
        ? t("workedFor").replace("{n}", String(elapsed))
        : translate("herdr.states.done");
    if (waiting) return t("waiting");
    return t(expectsReply(row) ? "noReply" : "sent");
  }
  const label = describe();
  const spinning =
    (sending && row.state === "sending") ||
    (!blocked && !paused && (working || waiting));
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
            {row.name} · {provider(row.tool).label} ·{" "}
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
