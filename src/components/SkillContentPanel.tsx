import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw } from "lucide-react";
import {
  type useSkillContent,
  type SkillContentTab,
} from "../hooks/useSkillContent";
import type { ManagedSkill } from "../lib/tauri";
import { cn } from "../utils";
import { SkillComparisonSummary } from "./SkillComparisonSummary";
import { SkillFileBrowser } from "./SkillFileBrowser";
import { SkillMarkdown } from "./SkillMarkdown";
import { SkillSourceDiffViewer } from "./SkillSourceDiffViewer";

export function SkillContentPanel({
  skill,
  content,
  onRefreshSourceStatus,
}: {
  skill: ManagedSkill;
  content: ReturnType<typeof useSkillContent>;
  onRefreshSourceStatus?: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const id = useId();
  const buttons = useRef(new Map<SkillContentTab, HTMLButtonElement>());
  const tabs: SkillContentTab[] = ["central", "source", "diff"];
  const label = (tab: SkillContentTab) =>
    t(
      tab === "source" && content.local
        ? "mySkills.docTabs.local"
        : `mySkills.docTabs.${tab}`,
    );
  const active =
    content.tab === "central"
      ? content.central
      : content.tab === "source"
        ? content.source
        : content.diff;
  const activeTitle = t(
    content.tab === "diff"
      ? "mySkills.contentComparison.diffTitle"
      : content.tab === "central"
        ? "mySkills.contentComparison.centralVersion"
        : content.local
          ? "mySkills.contentComparison.localVersion"
          : "mySkills.contentComparison.sourceVersion",
  );
  const busy =
    content.central.loading || content.source.loading || content.diff.loading;
  const refresh = () => {
    if (content.sourceMissing) void onRefreshSourceStatus?.();
    content.refresh();
  };

  return (
    <section className="min-w-0 space-y-2">
      <div
        className={cn(
          content.comparable &&
            "overflow-hidden rounded-lg border border-border-subtle",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-bg-secondary px-3 py-1">
          {content.comparable ? (
            <div
              role="tablist"
              aria-label={t("mySkills.contentComparison.tabs")}
              className="flex flex-wrap gap-1"
            >
              {tabs.map((tab, index) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  id={`${id}-${tab}`}
                  aria-selected={content.tab === tab}
                  aria-controls={`${id}-panel`}
                  tabIndex={content.tab === tab ? 0 : -1}
                  ref={(node) => {
                    if (node) buttons.current.set(tab, node);
                    else buttons.current.delete(tab);
                  }}
                  onClick={() => content.select(tab)}
                  onKeyDown={(event) => {
                    const next =
                      event.key === "ArrowRight"
                        ? (index + 1) % tabs.length
                        : event.key === "ArrowLeft"
                          ? (index + tabs.length - 1) % tabs.length
                          : event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? tabs.length - 1
                              : -1;
                    if (next < 0) return;
                    event.preventDefault();
                    content.select(tabs[next]);
                    buttons.current.get(tabs[next])?.focus();
                  }}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
                    content.tab === tab
                      ? "bg-surface-active text-primary"
                      : "text-muted hover:bg-surface-hover hover:text-secondary",
                  )}
                >
                  {label(tab)}
                </button>
              ))}
            </div>
          ) : (
            <h3 className="text-xs font-medium text-secondary">
              {activeTitle}
            </h3>
          )}
          <button
            type="button"
            onClick={refresh}
            disabled={busy}
            className="app-button-ghost ml-auto gap-1.5 px-2 py-1 text-xs"
          >
            <RefreshCw className={cn("h-3.5 w-3.5", busy && "animate-spin")} />
            {t("mySkills.contentComparison.refresh")}
          </button>
        </div>
        {content.comparable && (
          <SkillComparisonSummary
            skill={skill}
            local={content.local}
            diff={content.diff}
          />
        )}
      </div>
      <div
        role={content.comparable ? "tabpanel" : undefined}
        id={`${id}-panel`}
        aria-labelledby={
          content.comparable ? `${id}-${content.tab}` : undefined
        }
        aria-busy={active.loading}
        className="space-y-3"
      >
        {content.comparable && (
          <h3 className="text-xs font-medium text-muted">{activeTitle}</h3>
        )}
        {active.loading ? (
          <p className="py-8 text-center text-sm text-muted">
            {t("common.loading")}
          </p>
        ) : active.error ? (
          <div role="alert" className="space-y-2 text-sm text-muted">
            <p>
              {content.tab === "central"
                ? t("common.documentMissing")
                : t("mySkills.sourceDiffUnavailable")}
            </p>
            <p>{active.error}</p>
            <button
              type="button"
              onClick={refresh}
              className="text-accent-light"
            >
              {t("mySkills.contentComparison.retry")}
            </button>
          </div>
        ) : content.tab === "diff" && content.diff.data ? (
          <SkillSourceDiffViewer
            entries={content.diff.data.entries}
            comparison={content.diff.data}
            local={content.local}
          />
        ) : content.tab === "source" && content.source.data ? (
          <SkillMarkdown content={content.source.data.content} />
        ) : content.tab === "central" && content.central.data ? (
          <SkillFileBrowser
            key={JSON.stringify([skill.id, content.central.data.filename])}
            skillId={skill.id}
            initialDoc={content.central.data}
          />
        ) : null}
      </div>
    </section>
  );
}
