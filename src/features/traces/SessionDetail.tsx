import { Image as ImageIcon, X } from "lucide-react";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "../../utils";
import { readTrace, type Detail, type TraceEvent } from "./api";
import { agentColors } from "./chartColors";
import {
  agentNames,
  recordedProvider,
  sessionProviderName,
  sessionModelName,
  type TraceRow,
} from "./model";

const views = ["all", "conversation", "tools"] as const;
type View = (typeof views)[number];

function isConversation(event: TraceEvent) {
  return event.kind === "user" || event.kind === "assistant";
}

export function SessionDetail({
  row: { session, counts, usage },
  close,
}: {
  row: TraceRow;
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [data, setData] = useState<Detail>();
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>("all");
  const title = useId();
  const closeButton = useRef<HTMLButtonElement>(null);
  const dates = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const { id } = session;
  useLayoutEffect(() => {
    closeButton.current?.focus();
  }, [id]);
  useEffect(() => {
    let current = true;
    void readTrace(id).then(
      (detail) => {
        if (current) setData(detail);
      },
      () => {
        if (current) setFailed(true);
      },
    );
    return () => {
      current = false;
    };
  }, [id]);

  const numbers = new Intl.NumberFormat(i18n.language);
  const facts = [
    [t("traces.agent"), agentNames[session.agent]],
    [t("traces.computer"), t("traces.thisComputer")],
    [
      t("traces.provider"),
      sessionProviderName(session, t("traces.sessionLogSource")),
      recordedProvider(session) ? undefined : t("traces.providerUnknown"),
    ],
    [t("traces.model"), sessionModelName(session)],
    [t("traces.folder"), session.folder],
    [t("traces.branch"), session.branch],
    [
      t("traces.started"),
      session.started_at == null ? null : dates.format(session.started_at),
    ],
    [t("traces.updated"), dates.format(session.updated_at)],
    ...(
      [
        [t("traces.tokenUsage"), counts.tokens],
        [t("traces.tokenInput"), usage?.input],
        [t("traces.tokenOutput"), usage?.output],
        [t("traces.tokenCacheInput"), usage?.cached_input],
      ] as const
    ).map(([label, count]) => [
      label,
      count == null ? null : formatCompactCount(count, numbers),
      count == null ? undefined : formatCompactCount(count, numbers),
    ]),
  ];
  const visible = data?.events
    .map((event, index) => ({ event, index }))
    .filter(({ event }) => {
      if (view === "conversation") return isConversation(event);
      if (view === "tools")
        return !isConversation(event) && event.kind !== "reasoning";
      return true;
    });

  return (
    <aside
      aria-labelledby={title}
      className="order-first flex min-w-0 flex-col rounded-xl border border-accent-border bg-surface xl:order-last"
    >
      <header className="border-b border-border px-4 pb-3 pt-4">
        <div className="flex items-start gap-2.5">
          <span
            aria-hidden="true"
            className="mt-1.5 size-2 shrink-0 rounded-sm"
            style={{ backgroundColor: agentColors[session.agent] }}
          />
          <h2
            id={title}
            className="min-w-0 flex-1 break-words text-sm font-semibold"
          >
            {session.title ?? t("traces.untitled")}
          </h2>
          <button
            type="button"
            ref={closeButton}
            onClick={close}
            aria-label={t("common.close")}
            title={t("common.close")}
            className="app-button-ghost -mr-1 -mt-1 shrink-0 p-1.5"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </div>
        <dl className="mt-3 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-xs">
          {facts
            .filter(([, value]) => value)
            .map(([label, value, exact]) => (
              <div key={label} className="contents">
                <dt className="text-muted">{label}</dt>
                <dd
                  title={exact ?? undefined}
                  className="min-w-0 break-words text-secondary"
                >
                  {value}
                </dd>
              </div>
            ))}
        </dl>
      </header>
      <div
        role="group"
        aria-label={t("traces.events")}
        className="flex flex-wrap gap-1 border-b border-border px-3 py-2"
      >
        {views.map((choice) => (
          <button
            key={choice}
            type="button"
            aria-pressed={view === choice}
            className={cn(
              "app-button-ghost px-2 py-1.5 text-xs",
              view === choice && "bg-surface-active text-primary",
            )}
            onClick={() => setView(choice)}
          >
            {t(`traces.views.${choice}`)}
          </button>
        ))}
      </div>
      <div className="max-h-[min(42rem,calc(64vh/var(--app-scale)))] overflow-y-auto px-4">
        {failed && (
          <p role="alert" className="py-4 text-sm text-danger">
            {t("traces.detailError")}
          </p>
        )}
        {!data && !failed && (
          <p role="status" className="py-4 text-sm text-muted">
            {t("traces.detailLoading")}
          </p>
        )}
        {data && data.skipped > 0 && (
          <p
            className="pt-3 text-xs text-warning"
            title={numbers.format(data.skipped)}
          >
            {t("traces.skippedEvents", {
              count: data.skipped,
              value: formatCompactCount(data.skipped, numbers),
            })}
          </p>
        )}
        {data && data.omitted > 0 && (
          <p
            className="pt-3 text-xs text-muted"
            title={numbers.format(data.omitted)}
          >
            {t("traces.olderEvents", {
              count: data.omitted,
              value: formatCompactCount(data.omitted, numbers),
            })}
          </p>
        )}
        {visible?.length === 0 && (
          <p role="status" className="py-4 text-sm text-muted">
            {t("traces.noEvents")}
          </p>
        )}
        {Boolean(visible?.length) && (
          <ol className="divide-y divide-border-subtle">
            {visible?.map(({ event, index }) => (
              <EventRow key={index} event={event} dates={dates} />
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}

function EventRow({
  event,
  dates,
}: {
  event: TraceEvent;
  dates: Intl.DateTimeFormat;
}) {
  const { t } = useTranslation();
  const conversation = isConversation(event);
  const label = (
    <span
      className={cn(
        "min-w-0 break-words font-medium",
        event.kind === "user" && "text-accent-light",
        event.kind === "assistant" && "text-success",
        event.kind === "error" && "text-danger",
      )}
    >
      {t(`traces.event.${event.kind}`)}
      {event.tool && (
        <span className="ml-1.5 font-mono text-muted">{event.tool}</span>
      )}
    </span>
  );
  const time = (
    <time
      dateTime={new Date(event.at).toISOString()}
      className="shrink-0 tabular-nums text-muted"
    >
      {dates.format(event.at)}
    </time>
  );

  return (
    <li className="py-3">
      {!conversation && event.text ? (
        <details open={event.kind === "error" || undefined}>
          <summary className="cursor-pointer rounded-sm text-xs text-secondary focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
            <span className="inline-flex max-w-full flex-wrap items-baseline gap-x-2 gap-y-1 align-baseline">
              {label}
              {time}
            </span>
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words rounded-md bg-background p-2 font-mono text-xs leading-relaxed text-primary">
            {event.text}
          </pre>
        </details>
      ) : (
        <>
          <div className="flex flex-wrap items-baseline justify-between gap-1 text-xs text-secondary">
            {label}
            {time}
          </div>
          {event.has_image && (
            <div className="mt-2 inline-flex items-center gap-1.5 rounded border border-border px-2 py-1 text-xs text-muted">
              <ImageIcon aria-hidden="true" className="h-3.5 w-3.5" />
              {t("traces.imageAttachment")}
            </div>
          )}
          {event.text && (
            <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed">
              {event.text}
            </p>
          )}
        </>
      )}
    </li>
  );
}
