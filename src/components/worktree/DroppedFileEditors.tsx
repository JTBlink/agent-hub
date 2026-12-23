import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import fileTypes from "../../../shared/preview-file-types.json";
import {
  useWorkspaceFiles,
  type ActiveCheckout,
} from "../../hooks/useWorkspaceFiles";
import { relativeDirectoryPath } from "../../lib/directoryPath";
import { listenWorkspaceEvent } from "../../lib/workspaceWindow";
import { DROPPED_FILE_PROJECT, EDITOR_PATH } from "../../lib/droppedFiles";
import { worktreeUrl } from "../../lib/worktreeApi";
import { isPreviewableImage } from "../../features/image-preview";
import { previewApi } from "../../features/preview/api";
import {
  PREVIEW_TAB_LIMIT,
  queuePreviewDocument,
} from "../../features/preview/shared/openRequests";
import { previewError } from "../../features/preview/shared/previewError";
import { TabCloseButton } from "../TabCloseButton";
import { WorktreeFileCloseButton } from "./WorktreeFileCloseButton";
import { WorktreeFilePreview } from "./WorktreeFilePreview";

function needsResourceViewer(path: string) {
  if (isPreviewableImage(path)) return false;
  const ext = path.match(/\.([^./\\]+)$/)?.[1].toLowerCase();
  const type = ext && fileTypes.find((entry) => entry.extensions.includes(ext));
  return (
    !!type && /^(audio\/|video\/|image\/|application\/pdf$)/.test(type.mime)
  );
}

function editorTarget(absolute: string, roots: ActiveCheckout[]) {
  for (const root of roots) {
    const relative = relativeDirectoryPath(root.worktreePath, absolute);
    if (relative && !/^(?:\.\.?)(?:[\\/]|$)/.test(relative)) {
      // A backslash is a literal filename character on Unix.
      const path = /^\/(?!\/)/.test(absolute)
        ? relative
        : relative.replaceAll("\\", "/");
      return { ...root, path, absolute };
    }
  }
  return {
    projectId: DROPPED_FILE_PROJECT,
    worktreePath: "",
    path: absolute,
    absolute,
  };
}

type Editor = ReturnType<typeof editorTarget>;

/** Keep dropped tabs and their drafts available when navigating between modules. */
export function DroppedFileEditors({
  projects,
}: {
  projects: readonly { id: string; path: string }[];
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { checkout, setFiles } = useWorkspaceFiles();
  const [tabs, setTabs] = useState<Editor[]>([]);
  const [selected, select] = useState("");
  const active = tabs.find((tab) => tab.absolute === selected) ?? tabs.at(-1);

  const receive = useEffectEvent(
    async (paths: string[], disposed: () => boolean) => {
      const roots = projects.map(({ id, path }) => ({
        projectId: id,
        worktreePath: path,
      }));
      if (checkout) roots.unshift(checkout);
      roots.sort((a, b) => b.worktreePath.length - a.worktreePath.length);
      const editors: Editor[] = [];
      let resources = 0;
      for (const path of new Set(paths)) {
        if (!needsResourceViewer(path)) {
          editors.push(editorTarget(path, roots));
          continue;
        }
        if (resources >= PREVIEW_TAB_LIMIT) {
          if (resources++ === PREVIEW_TAB_LIMIT)
            toast.error(t("preview.tabLimit"));
          continue;
        }
        try {
          const document = await previewApi.openDocument(path);
          if (disposed()) {
            await previewApi.closeDocument(document.id);
            return;
          }
          queuePreviewDocument(document);
          resources++;
        } catch (error) {
          if (disposed()) return;
          toast.error(previewError(error, t));
        }
      }
      const last = editors.at(-1);
      if (!last || disposed()) return;
      if (
        editors.length === 1 &&
        last.projectId !== DROPPED_FILE_PROJECT &&
        !tabs.some((tab) => tab.absolute === last.absolute)
      ) {
        const scope = JSON.stringify([last.projectId, last.worktreePath]);
        setFiles((previous) => ({
          ...previous,
          [scope]: { path: last.path, shown: true },
        }));
        void navigate(worktreeUrl(last.projectId, last.worktreePath));
        return;
      }
      setTabs((previous) => [
        ...previous,
        ...editors.filter(
          (item) => !previous.some((tab) => tab.absolute === item.absolute),
        ),
      ]);
      select(last.absolute);
      void navigate(EDITOR_PATH);
    },
  );

  useEffect(() => {
    let disposed = false;
    let pending = Promise.resolve();
    const subscription = listenWorkspaceEvent<string[]>(
      "editor-file-drop",
      ({ payload }) => {
        pending = pending
          .then(() => {
            if (!disposed) return receive(payload, () => disposed);
          })
          .catch(report);
      },
    );
    const report = (error: unknown) => {
      if (!disposed) toast.error(previewError(error, t));
    };
    void subscription.catch(report);
    return () => {
      disposed = true;
      void subscription.then((stop) => stop()).catch(report);
    };
  }, [t]);

  if (pathname !== EDITOR_PATH) return null;
  if (!active)
    return (
      <p className="p-3 text-sm text-muted">{t("fileReader.openFiles")}</p>
    );
  return (
    <>
      <div className="flex shrink-0 overflow-x-auto border-b border-border-subtle">
        {tabs.map((tab) => {
          const close = () => {
            setTabs((previous) =>
              previous.filter((item) => item.absolute !== tab.absolute),
            );
            if (tabs.length === 1) void navigate("/", { replace: true });
          };
          return (
            <div
              key={tab.absolute}
              className="flex shrink-0 items-center gap-1 px-2"
            >
              <button
                type="button"
                title={tab.absolute}
                aria-pressed={tab === active}
                className="py-2 text-sm text-secondary aria-pressed:text-accent-light"
                onClick={() => select(tab.absolute)}
              >
                {tab.path.split(/[\\/]/).at(-1)}
              </button>
              {isPreviewableImage(tab.path) ? (
                <TabCloseButton
                  aria-label={t("fileReader.closeFile", { path: tab.path })}
                  onClick={close}
                />
              ) : (
                <WorktreeFileCloseButton {...tab} onClose={close} />
              )}
            </div>
          );
        })}
      </div>
      <WorktreeFilePreview key={active.absolute} {...active} />
    </>
  );
}
