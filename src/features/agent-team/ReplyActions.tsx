import { ArrowUp, GitFork, Reply } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CopyTextButton } from "../../components/CopyTextButton";
import { useText } from "./text";

export type ReplyLinks = {
  top: () => void;
  fork?: (answer: string) => void;
};

export function ReplyTime({ at }: { at: number }) {
  const t = useText();
  const { i18n } = useTranslation();
  const date = new Date(at);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const prefix =
    date.toDateString() === today.toDateString()
      ? ""
      : date.toDateString() === yesterday.toDateString()
        ? t("yesterday") + " "
        : date.toLocaleDateString(i18n.language, {
            month: "short",
            day: "numeric",
            year:
              date.getFullYear() === today.getFullYear()
                ? undefined
                : "numeric",
          }) + " ";
  return (
    <time
      dateTime={date.toISOString()}
      title={date.toLocaleString(i18n.language)}
    >
      {prefix}
      {date.toLocaleTimeString(i18n.language, {
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })}
    </time>
  );
}

export function ReplyActions({
  answer,
  quote,
  links,
  at,
}: {
  answer: string;
  quote?: (text: string) => void;
  links?: ReplyLinks;
  at?: number;
}) {
  const t = useText();
  return (
    <>
      <CopyTextButton
        text={answer}
        label={t("copyReply")}
        copiedMessage={t("copiedReply")}
      />
      {quote && (
        <button
          type="button"
          className="at-link"
          title={t("replyQuote")}
          aria-label={t("replyQuote")}
          onClick={() => quote(answer)}
        >
          <Reply size={14} />
        </button>
      )}
      {links?.fork && (
        <button
          type="button"
          className="at-link"
          title={t("forkReply")}
          aria-label={t("forkReply")}
          onClick={() => links.fork?.(answer)}
        >
          <GitFork size={14} />
        </button>
      )}
      {links && (
        <button
          type="button"
          className="at-link"
          title={t("promptTop")}
          aria-label={t("promptTop")}
          onClick={links.top}
        >
          <ArrowUp size={14} />
        </button>
      )}
      {at !== undefined && <ReplyTime at={at} />}
    </>
  );
}
