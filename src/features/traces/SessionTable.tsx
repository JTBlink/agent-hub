import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "../../utils";
import { useTranslation } from "react-i18next";
import type { Session } from "./api";
import { agentColors, agentNames, type TraceRow } from "./model";

const pageSize = 20;

export function SessionTable({
  rows,
  page,
  now,
  onPage,
  open,
  selectedId,
}: {
  rows: readonly TraceRow[];
  page: number;
  now: number;
  onPage: (page: number) => void;
  open: (session: Session, button: HTMLButtonElement) => void;
  selectedId?: string;
}) {
  const { t, i18n } = useTranslation();
  const numbers = new Intl.NumberFormat(i18n.language);
  const compact = new Intl.NumberFormat(i18n.language, { notation: "compact" });
  const dates = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "short",
    timeStyle: "short",
  });
  const relative = new Intl.RelativeTimeFormat(i18n.language, {
    numeric: "always",
  });
  function displayTime(at: number) {
    const minutes = Math.max(0, Math.floor((now - at) / 60_000));
    if (minutes === 0) return t("traces.justNow");
    if (minutes < 60) return relative.format(-minutes, "minute");
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return relative.format(-hours, "hour");
    if (hours < 168) return relative.format(-Math.floor(hours / 24), "day");
    return dates.format(at);
  }
  const lastPage = Math.ceil(rows.length / pageSize) - 1;
  const current = Math.min(page, lastPage);
  const start = current * pageSize;
  const visible = rows.slice(start, start + pageSize);
  return (
    <section
      aria-label={t("traces.sessions")}
      className="min-w-0 rounded-xl border border-border bg-surface"
    >
      <div className="overflow-x-auto">
        <table className="w-full min-w-[34rem] table-fixed text-left text-sm">
          <thead className="border-b border-border text-xs text-secondary">
            <tr>
              <th scope="col" className="w-[18%] px-4 py-3 font-medium">
                {t("traces.updated")}
              </th>
              <th scope="col" className="px-2 py-3 font-medium">
                {t("traces.session")}
              </th>
              <th scope="col" className="w-[18%] px-2 font-medium">
                {t("traces.model")}
              </th>
              <th scope="col" className="w-[12%] px-2 text-right font-medium">
                {t("traces.messages")}
              </th>
              <th scope="col" className="w-[10%] px-2 text-right font-medium">
                {t("traces.toolsShort")}
              </th>
              <th scope="col" className="w-[10%] pr-4 text-right font-medium">
                {t("traces.tokens")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {visible.map(({ session, counts }) => {
              const title = session.title ?? t("traces.untitled");
              const selected = session.id === selectedId;
              return (
                <tr
                  key={session.id}
                  className={cn(
                    selected
                      ? "bg-surface-active"
                      : "hover:bg-surface-hover focus-within:bg-surface-hover",
                  )}
                >
                  <td className="truncate pl-4 pr-2 text-xs tabular-nums text-secondary">
                    <time
                      dateTime={new Date(session.updated_at).toISOString()}
                      title={dates.format(session.updated_at)}
                    >
                      {displayTime(session.updated_at)}
                    </time>
                  </td>
                  <td className="min-w-0 px-0.5 py-0.5">
                    <button
                      type="button"
                      onClick={(event) => open(session, event.currentTarget)}
                      aria-pressed={selected}
                      title={title}
                      className="flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span
                        aria-label={agentNames[session.agent]}
                        role="img"
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-sm ${agentColors[session.agent]}`}
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {title}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td
                    title={session.model ?? undefined}
                    className="truncate px-2 text-xs text-secondary"
                  >
                    {session.model ?? "—"}
                  </td>
                  <td className="px-2 text-right tabular-nums">
                    {numbers.format(counts.messages)}
                  </td>
                  <td className="px-2 text-right tabular-nums">
                    {numbers.format(counts.tools)}
                  </td>
                  <td
                    title={numbers.format(counts.tokens)}
                    className="pr-4 text-right tabular-nums"
                  >
                    {compact.format(counts.tokens)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {lastPage > 0 && (
        <footer className="flex items-center justify-between gap-2 border-t border-border px-4 py-2">
          <p aria-live="polite" className="text-xs text-muted">
            {t("traces.page", {
              start: numbers.format(start + 1),
              end: numbers.format(start + visible.length),
              total: numbers.format(rows.length),
            })}
          </p>
          <div className="flex gap-1">
            <button
              type="button"
              className="app-button-ghost p-1.5"
              aria-label={t("traces.previous")}
              disabled={current === 0}
              onClick={() => onPage(current - 1)}
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="app-button-ghost p-1.5"
              aria-label={t("traces.next")}
              disabled={current === lastPage}
              onClick={() => onPage(current + 1)}
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </footer>
      )}
    </section>
  );
}
