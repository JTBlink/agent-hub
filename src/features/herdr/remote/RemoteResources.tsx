import { lazy, Suspense } from "react";
import { File, GitBranch, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";
import type { ResourceTarget } from "./resourcesApi";

const Files = lazy(() =>
  import("./RemoteFilesPanel").then(({ RemoteFilesPanel }) => ({
    default: RemoteFilesPanel,
  })),
);
const Git = lazy(() =>
  import("./RemoteGitPanel").then(({ RemoteGitPanel }) => ({
    default: RemoteGitPanel,
  })),
);

export type RemoteResource = "files" | "git";

export function RemoteResourceButtons({
  active,
  onChange,
}: {
  active?: RemoteResource;
  onChange: (view?: RemoteResource) => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      {(
        [
          ["files", File],
          ["git", GitBranch],
        ] as const
      ).map(([view, Icon]) => {
        const title = t(
          view === "files" ? "herdr.remote.files" : "herdr.remote.git",
        );
        return (
          <button
            key={view}
            type="button"
            className={cn(
              "app-button-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded",
              active === view && "bg-surface-active text-primary",
            )}
            aria-label={title}
            title={title}
            aria-pressed={active === view}
            onClick={() => onChange(active === view ? undefined : view)}
          >
            <Icon size={14} />
          </button>
        );
      })}
    </>
  );
}

export function RemoteResources({
  target,
  folder,
  view,
  onClose,
  onOpenDirectory,
}: {
  target: ResourceTarget;
  folder: string;
  view: RemoteResource;
  onClose: () => void;
  onOpenDirectory: (directory: string) => void;
}) {
  const { t } = useTranslation();
  const title = t(view === "files" ? "herdr.remote.files" : "herdr.remote.git");
  return (
    <aside
      aria-label={title}
      className="flex min-h-0 w-[min(23rem,48%)] shrink-0 flex-col overflow-hidden border-l border-border bg-bg-secondary"
    >
      <header className="flex h-8 shrink-0 items-center justify-between border-b border-border-subtle px-2 text-xs font-medium">
        {title}
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label={t("common.close")}
          onClick={onClose}
        >
          <X size={13} />
        </button>
      </header>
      <Suspense
        fallback={
          <p role="status" className="p-2 text-xs text-muted">
            {t("common.loading")}
          </p>
        }
      >
        {view === "files" ? (
          <Files
            target={target}
            folder={folder}
            onOpenFolder={onOpenDirectory}
          />
        ) : (
          <Git target={target} onOpenWorktree={onOpenDirectory} />
        )}
      </Suspense>
    </aside>
  );
}
