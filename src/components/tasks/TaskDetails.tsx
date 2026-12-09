import {
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Maximize2,
  RefreshCw,
} from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { openUrl } from "@tauri-apps/plugin-opener";
import * as api from "../../lib/tauri";
import type {
  Project,
  RepositoryTask,
  RepositoryTaskDetail,
} from "../../lib/tauri";
import type { ReviewAction } from "../../lib/taskReviewActions";
import { taskContext, taskReference } from "../../lib/taskContext";
import { MarkdownContent } from "../MarkdownContent";
import { TaskFacts } from "./TaskFacts";
import { TaskDevelopmentView } from "./TaskDevelopmentView";
import { TaskCodeChanges } from "./TaskCodeChanges";
import { TaskStatusBadge } from "./TaskStatusBadge";
import { TaskIssueStatus } from "./TaskIssueStatus";
import { TaskCommentComposer } from "./TaskCommentComposer";
import { TaskLaunchSidebarButton } from "./TaskLaunchSidebarButton";
import type { TaskAgentRun } from "../../lib/taskAgentRun";
import { taskTime } from "../../lib/taskTime";
import { AgentSidebarContext } from "../../hooks/useAgentSidebar";
import { agentPageRequest } from "../../lib/agentSidebarContext";
import { TaskLaunchSidebar } from "./TaskLaunchSidebar";
import { taskAgentContext } from "./taskPageContext";

export interface TaskLaunchRequest {
  action?: ReviewAction;
}

interface Props {
  task: RepositoryTask;
  agentRun?: TaskAgentRun;
  items: readonly RepositoryTask[];
  full: boolean;
  projects: Project[];
  launchRequest?: TaskLaunchRequest;
  launchBusy: boolean;
  onDefaultLaunch: () => void;
  onClose: () => void;
  onExpand: () => void;
  onUpdated: (task: RepositoryTask) => void;
  onNavigateIssue: (task: RepositoryTask) => void;
}
function safeLink(href: string) {
  return /^https?:\/\//i.test(href);
}
export function TaskDetails({
  task,
  agentRun,
  items,
  full,
  projects,
  launchRequest,
  launchBusy,
  onDefaultLaunch,
  onClose,
  onExpand,
  onUpdated,
  onNavigateIssue,
}: Props) {
  const { t } = useTranslation();
  const sidebar = useContext(AgentSidebarContext);
  const launchContainer = sidebar?.taskLaunchContainer;
  const [detail, setDetail] = useState<RepositoryTaskDetail | null>(null);
  const [detailSource, setDetailSource] = useState<RepositoryTask>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [contextVisible, setContextVisible] = useState(false);
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const first = useRef<HTMLButtonElement>(null);
  const loadedPage = useRef(0);
  const close = useRef({ onClose, launchBusy, sidebar });
  useLayoutEffect(() => {
    close.current = { onClose, launchBusy, sidebar };
  }, [onClose, launchBusy, sidebar]);
  useLayoutEffect(() => first.current?.focus(), []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        (event.target instanceof Element &&
          event.target.closest("dialog[open]"))
      )
        return;
      if (event.key === "Escape") {
        event.preventDefault();
        const current = close.current;
        if (current.launchBusy) return;
        if (
          current.sidebar?.taskLaunchVisible ||
          (current.sidebar?.visible &&
            event.target instanceof Node &&
            document
              .getElementById(current.sidebar.panelId)
              ?.contains(event.target))
        )
          current.sidebar.hide();
        else current.onClose();
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  useEffect(() => {
    const requestId = crypto.randomUUID();
    let disposed = false;
    void api
      .getRepositoryTaskDetail(task, page, requestId)
      .then((next) => {
        if (disposed) return;
        loadedPage.current = page;
        setDetailSource(task);
        setDetail((previous) =>
          page > 1 && previous?.summary.key === next.summary.key
            ? {
                ...next,
                development: previous.development
                  ? {
                      ...previous.development,
                      warnings: [
                        ...new Set([
                          ...previous.development.warnings,
                          ...(next.development?.warnings ?? []),
                        ]),
                      ],
                    }
                  : next.development,
                comments: [
                  ...new Map(
                    [...previous.comments, ...next.comments].map((comment) => [
                      comment.id,
                      comment,
                    ]),
                  ).values(),
                ],
              }
            : next,
        );
      })
      .catch((reason) => {
        if (!disposed) setError(api.taskFailure(reason).message);
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
      void api.cancelTaskQuery(requestId).catch(() => {});
    };
  }, [task, page, retry]);
  const issues =
    task.kind === "issue" ? items.filter((item) => item.kind === "issue") : [];
  const issueIndex = issues.findIndex(
    (item) => item.binding_id === task.binding_id && item.key === task.key,
  );
  const previousIssue = issueIndex > 0 ? issues[issueIndex - 1] : undefined;
  const nextIssue = issueIndex >= 0 ? issues[issueIndex + 1] : undefined;
  const current = detail?.summary ?? task;
  const launchDetail =
    task.kind === "review" && detailSource !== task ? null : detail;
  const reference = taskReference(current);
  const context = taskContext(current, detail?.body || "", detail?.development);
  const copy = async () => {
    try {
      await writeText(context.text);
      setNotice(t("tasks.copied"));
    } catch (reason) {
      setError(api.taskFailure(reason).message);
    }
  };
  const components = {
    a: ({ href, children }: { href?: string; children?: React.ReactNode }) => (
      <a
        href={href && safeLink(href) ? href : undefined}
        className="text-accent-light underline"
        onClick={(event) => {
          event.preventDefault();
          if (href && safeLink(href))
            void openUrl(href).catch((reason) =>
              setError(api.taskFailure(reason).message),
            );
        }}
      >
        {children}
      </a>
    ),
    img: ({ alt }: { alt?: string }) => (
      <span className="text-muted">{alt || t("tasks.image")}</span>
    ),
  };
  return (
    <aside
      aria-label={t("tasks.details")}
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-surface"
    >
      <div className="flex flex-wrap items-center gap-1 border-b border-border-subtle p-2">
        <button
          ref={first}
          type="button"
          className="app-button-ghost"
          aria-label={t("common.back")}
          disabled={launchBusy}
          onClick={onClose}
        >
          <ArrowLeft size={15} />
        </button>
        {task.kind === "issue" && (
          <div className="flex shrink-0 items-center border-l border-border-subtle pl-1">
            {[
              {
                label: t("tasks.previousIssue"),
                issue: previousIssue,
                Icon: ChevronLeft,
              },
              {
                label: t("tasks.nextIssue"),
                issue: nextIssue,
                Icon: ChevronRight,
              },
            ].map(({ label, issue, Icon }) => (
              <button
                key={label}
                type="button"
                className="app-button-ghost h-7 w-7 p-0"
                aria-label={label}
                title={label}
                disabled={launchBusy || !issue}
                onClick={() => issue && onNavigateIssue(issue)}
              >
                <Icon size={15} aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
        <span
          className="min-w-0 flex-1 truncate text-xs"
          title={`${task.host}/${task.repository}`}
        >
          {task.repository} · {reference}
        </span>
        <button
          type="button"
          className="app-button-ghost"
          aria-label={t("tasks.copy")}
          disabled={!detail}
          onClick={() => void copy()}
        >
          <Copy size={14} />
        </button>
        <button
          type="button"
          className="app-button-ghost"
          aria-label={t("settings.refresh")}
          title={t("settings.refresh")}
          disabled={loading}
          onClick={() => {
            setLoading(true);
            setError("");
            setPage(1);
            setRetry((value) => value + 1);
          }}
        >
          <RefreshCw size={14} />
        </button>
        {!full && (
          <button
            type="button"
            className="app-button-ghost"
            aria-label={t("tasks.fullDetails")}
            onClick={onExpand}
          >
            <Maximize2 size={14} />
          </button>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap items-start gap-3 border-b border-border-subtle px-4 py-3">
        <h2 className="min-w-0 flex-1 break-words text-xl font-semibold">
          {current.title}{" "}
          <span className="font-normal text-muted">{reference}</span>
        </h2>
        {sidebar && (
          <TaskLaunchSidebarButton
            task={current}
            agentRun={agentRun?.state}
            controls={
              sidebar.taskLaunchAvailable ? sidebar.taskLaunchId : undefined
            }
            disabled={sidebar.busy}
            showLabel
            onClick={(event) => {
              onDefaultLaunch();
              sidebar.openTaskLaunch(event.currentTarget);
            }}
          />
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="min-w-0 space-y-4 p-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
            {current.kind === "issue" ? (
              <TaskIssueStatus
                task={current}
                onUpdated={(updated) => {
                  setDetail((previous) =>
                    previous ? { ...previous, summary: updated } : previous,
                  );
                  onUpdated(updated);
                }}
              />
            ) : (
              <TaskStatusBadge state={current.state} />
            )}
            {current.metadata?.author && (
              <span className="font-medium text-secondary">
                {current.metadata.author}
              </span>
            )}
            <span>
              {t("tasks.updated")}: {taskTime(current.updated_at)}
            </span>
          </div>
          {detail && (
            <div className="rounded-lg border border-border-subtle bg-background p-4">
              <MarkdownContent
                content={detail.body || t("tasks.noDescription")}
                components={components}
                className="max-w-none [&>:first-child]:mt-0 [&>:last-child]:mb-0"
              />
            </div>
          )}
          <details
            className="rounded border border-border-subtle px-3 py-2"
            open={current.kind === "review" || undefined}
          >
            <summary className="cursor-pointer text-xs text-muted">
              {t("tasks.factsTitle")}
            </summary>
            <div className="pt-3">
              <TaskFacts
                task={current}
                development={detail?.development}
                compact={!full}
              />
            </div>
          </details>
          {loading && (
            <p role="status" className="text-xs text-muted">
              {t("common.loading")}
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
              <button
                type="button"
                className="ml-2 underline"
                onClick={() => {
                  setLoading(true);
                  setError("");
                  setRetry((value) => value + 1);
                }}
              >
                {t("common.retry")}
              </button>
            </p>
          )}
          {detail && (
            <>
              <TaskDevelopmentView
                detail={detail}
                components={components}
                onOpen={(url) => {
                  if (safeLink(url))
                    void openUrl(url).catch((reason) =>
                      setError(api.taskFailure(reason).message),
                    );
                }}
              />
              {current.kind === "review" && (
                <TaskCodeChanges development={detail.development} />
              )}
              <h3 className="text-sm font-medium">
                {t("tasks.discussion")}{" "}
                <span className="text-xs text-muted">
                  {detail.comments.length}
                  {detail.has_more_comments ? "+" : ""}
                </span>
              </h3>
              {detail.comments.map((comment) => (
                <div
                  key={comment.id}
                  className="overflow-hidden rounded-lg border border-border-subtle bg-background"
                >
                  <p className="flex items-center gap-2 border-b border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-muted">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-surface-active font-medium text-secondary">
                      {comment.author.slice(0, 1).toUpperCase()}
                    </span>
                    <span className="font-medium text-secondary">
                      {comment.author}
                    </span>{" "}
                    · {taskTime(comment.updated_at)}
                  </p>
                  <MarkdownContent
                    content={comment.body}
                    components={components}
                    className="max-w-none p-3 [&>:last-child]:mb-0"
                  />
                </div>
              ))}
              {detail.has_more_comments && (
                <button
                  type="button"
                  disabled={loading}
                  className="app-button-secondary"
                  onClick={() => {
                    setLoading(true);
                    setError("");
                    setPage(loadedPage.current + 1);
                    setRetry((value) => value + 1);
                  }}
                >
                  {t("tasks.loadMore")}
                </button>
              )}
              <TaskCommentComposer
                task={current}
                onCreated={(comment) =>
                  setDetail((previous) =>
                    previous
                      ? {
                          ...previous,
                          comments: [
                            ...previous.comments.filter(
                              (item) => item.id !== comment.id,
                            ),
                            comment,
                          ],
                        }
                      : previous,
                  )
                }
              />
            </>
          )}
          {contextVisible && (
            <textarea
              readOnly
              aria-label={t("tasks.context")}
              value={context.text}
              className="app-input min-h-48 w-full font-mono text-xs"
            />
          )}
        </div>
      </div>
      {sidebar?.taskLaunchMounted &&
        launchContainer &&
        createPortal(
          <TaskLaunchSidebar
            id={sidebar.taskLaunchId}
            task={launchDetail?.summary ?? task}
            detail={launchDetail}
            agentRun={agentRun}
            projects={projects}
            action={launchRequest?.action}
            busy={launchBusy}
            visible={sidebar.taskLaunchVisible}
            onClose={sidebar.hide}
            onComposer={() =>
              sidebar.open(
                sidebar.request ??
                  agentPageRequest(
                    taskAgentContext(
                      t,
                      current,
                      projects.find(({ id }) => id === current.project_id),
                    ),
                  ),
              )
            }
            onBusyChange={sidebar.setBusy}
          />,
          launchContainer,
        )}
      <div className="flex flex-wrap items-center gap-2 border-t border-border-subtle p-2">
        <button
          type="button"
          className="app-button-ghost text-xs"
          onClick={() => setContextVisible((value) => !value)}
        >
          {t("tasks.context")}
        </button>
        <span role="status" className="text-xs text-muted">
          {notice}
        </span>
      </div>
    </aside>
  );
}
