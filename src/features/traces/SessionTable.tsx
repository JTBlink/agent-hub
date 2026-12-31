import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import { formatCompactCount } from "../../lib/formatCompactCount";
import { cn } from "../../utils";
import { useTranslation } from "react-i18next";
import type { Session } from "./api";
import { agentColors } from "./chartColors";
import {
  agentNames,
  recordedProvider,
  sessionProviderName,
  sessionModelName,
  type TraceRow,
} from "./model";
import { tokenCacheHitRate } from "./usageModel";

const sortIcons = {
  none: ArrowUpDown,
  descending: ArrowDown,
  ascending: ArrowUp,
};
export type TokenSort = keyof typeof sortIcons;

const pageSize = 20;

export function SessionTable({
  rows,
  tokenSort,
  onSort,
  page,
  onPage,
  open,
  selectedId,
}: {
  tokenSort: TokenSort;
  onSort: () => void;
  rows: readonly TraceRow[];
  page: number;
  onPage: (page: number) => void;
  open: (session: Session, button: HTMLButtonElement) => void;
  selectedId?: string;
}) {
  const { t, i18n } = useTranslation();
  const SortIcon = sortIcons[tokenSort];
  const numbers = new Intl.NumberFormat(i18n.language);
  const percent = new Intl.NumberFormat(i18n.language, {
    style: "percent",
    maximumFractionDigits: 1,
  });
  const clock = new Intl.DateTimeFormat(i18n.language, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const dates = new Intl.DateTimeFormat(i18n.language, {
    dateStyle: "medium",
    timeStyle: "medium",
    hourCycle: "h23",
  });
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
        <table className="w-full min-w-[48rem] table-fixed text-left text-sm">
          <thead className="border-b border-border text-xs text-secondary">
            <tr>
              <th scope="col" className="w-[12%] px-4 py-3 font-medium">
                {t("traces.updated")}
              </th>
              <th scope="col" className="px-2 py-3 font-medium">
                {t("traces.session")}
              </th>
              <th scope="col" className="w-[11%] px-2 font-medium">
                {t("traces.provider")}
              </th>
              <th scope="col" className="w-[20%] px-2 font-medium">
                {t("traces.model")}
              </th>
              <th scope="col" className="w-[8%] px-2 text-right font-medium">
                {t("traces.messages")}
              </th>
              <th scope="col" className="w-[7%] px-2 text-right font-medium">
                {t("traces.toolsShort")}
              </th>
              <th
                scope="col"
                aria-sort={tokenSort}
                className="w-[10%] px-1 text-right font-medium"
              >
                <button
                  type="button"
                  onClick={onSort}
                  className="inline-flex items-center gap-1 rounded py-2 pr-1 hover:text-primary focus-visible:ring-2 focus-visible:ring-accent"
                >
                  {t("traces.tokens")}
                  <SortIcon className="size-3.5" aria-hidden="true" />
                </button>
              </th>
              <th
                scope="col"
                className="w-[13%] pl-2 pr-4 text-right font-medium"
                title={t("traces.charts.cacheRatioBasis")}
              >
                {t("traces.usage.cacheRatio")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border-subtle">
            {visible.map(({ session, counts, usage }) => {
              const title = session.title ?? t("traces.untitled");
              const selected = session.id === selectedId;
              const provider = sessionProviderName(
                session,
                t("traces.sessionLogSource"),
              );
              const model = sessionModelName(session);
              const cacheRate =
                usage?.cached_input != null
                  ? tokenCacheHitRate({
                      cacheRead: usage.cached_input,
                      cacheInput: usage.input,
                    })
                  : null;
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
                      {clock.format(session.updated_at)}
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
                        className="mt-1.5 size-2 shrink-0 rounded-sm"
                        style={{ backgroundColor: agentColors[session.agent] }}
                      />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {title}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td
                    title={
                      recordedProvider(session) ??
                      `${provider} — ${t("traces.providerUnknown")}`
                    }
                    className="truncate px-2 text-xs text-secondary"
                  >
                    {provider}
                  </td>
                  <td
                    title={model ?? undefined}
                    className="truncate px-2 text-xs text-secondary"
                  >
                    {model ?? "—"}
                  </td>
                  <td
                    title={numbers.format(counts.messages)}
                    className="px-2 text-right tabular-nums"
                  >
                    {formatCompactCount(counts.messages, numbers)}
                  </td>
                  <td
                    title={numbers.format(counts.tools)}
                    className="px-2 text-right tabular-nums"
                  >
                    {formatCompactCount(counts.tools, numbers)}
                  </td>
                  <td
                    title={formatCompactCount(counts.tokens, numbers)}
                    className="truncate px-2 text-right text-xs tabular-nums"
                  >
                    {formatCompactCount(counts.tokens, numbers)}
                  </td>
                  <td
                    className={cn(
                      "whitespace-nowrap pl-2 pr-4 text-right text-xs tabular-nums",
                      cacheRate === null && "text-muted",
                    )}
                    title={
                      cacheRate === null
                        ? t("traces.usage.checks.cacheMissing")
                        : undefined
                    }
                  >
                    {cacheRate === null ? "—" : percent.format(cacheRate)}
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
