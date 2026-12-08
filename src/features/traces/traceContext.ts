import type { TFunction } from "i18next";
import type {
  AgentContextSection,
  AgentSidebarRequest,
} from "../../lib/agentSidebarContext";
import { formatCompactCount } from "../../lib/formatCompactCount";
import type { Agent } from "./api";
import {
  agentNames,
  sessionModelName,
  sessionProviderName,
  traceMetricLabel,
  traceMetrics,
  type summarizeTraces,
  type TraceRow,
} from "./model";

export function traceContext(
  {
    days,
    agent,
    search,
    view,
    summary,
    selected,
    historyNotice,
  }: {
    days: number;
    agent: Agent | "all";
    search: string;
    view: string;
    summary: ReturnType<typeof summarizeTraces>;
    selected: TraceRow | undefined;
    historyNotice: string;
  },
  locale: string,
  t: TFunction,
): AgentSidebarRequest {
  const title = t("traces.title");
  const numbers = new Intl.NumberFormat(locale);
  const fields = [
    {
      label: t("traces.dateRange"),
      value:
        days === 365 ? t("traces.year") : t("traces.days", { count: days }),
    },
    {
      label: t("traces.agentFilter"),
      value: agent === "all" ? t("traces.allAgents") : agentNames[agent],
    },
    ...(search.trim()
      ? [{ label: t("common.search"), value: search.trim() }]
      : []),
    { label: t("traces.usage.views"), value: view },
    ...traceMetrics.map((key) => ({
      label: t(traceMetricLabel(key)),
      value: formatCompactCount(summary.trends[key].total, numbers),
    })),
  ];
  if (historyNotice)
    fields.push({ label: t("traces.historyStatus"), value: historyNotice });
  const sections: AgentContextSection[] = [
    { id: "trace-overview", title, fields },
  ];
  const session = selected?.session;
  if (session) {
    const facts = [
      [t("traces.agent"), agentNames[session.agent]],
      [
        t("traces.provider"),
        sessionProviderName(session, t("traces.sessionLogSource")),
      ],
      [t("traces.model"), sessionModelName(session)],
      [t("traces.folder"), session.folder],
      [t("traces.branch"), session.branch],
      [
        t("traces.updated"),
        new Intl.DateTimeFormat(locale, {
          dateStyle: "short",
          timeStyle: "short",
        }).format(session.updated_at),
      ],
      [
        t("traces.tokenUsage"),
        formatCompactCount(selected.counts.tokens, numbers),
      ],
    ];
    sections.push({
      id: "trace-session",
      title: session.title ?? t("traces.untitled"),
      fields: facts.flatMap(([label, value]) =>
        label && value ? [{ label, value }] : [],
      ),
    });
  }
  return {
    id: session ? `trace-session:${session.id}` : "trace-overview",
    subject: session?.title ?? title,
    sections,
  };
}
