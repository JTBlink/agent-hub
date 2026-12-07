import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { useContentResource } from "../hooks/useSkillContent";
import {
  getSkillFiles,
  readSkillFile,
  type SkillDocument,
  type SkillFileContent,
} from "../lib/tauri";
import { FileReaderLayout } from "./file-reader";
import { FileContent } from "./file-reader/FileContent";
import { SkillMarkdown } from "./SkillMarkdown";

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function SkillFileBrowser({
  skillId,
  initialDoc,
}: {
  skillId: string;
  initialDoc: SkillDocument;
}) {
  const [cache] = useState(() => new Map<string, Promise<SkillFileContent>>());
  const listFiles = useCallback(() => getSkillFiles(skillId), [skillId]);
  const { data } = useContentResource(skillId, true, listFiles);
  const files: { path: string; size?: number }[] = (data ?? []).map(
    ({ relative_path, size }) => ({ path: relative_path, size }),
  );
  if (!files.some((file) => file.path === initialDoc.filename)) {
    files.push({ path: initialDoc.filename });
  }

  const loadFile = useCallback(
    (path: string) => {
      const cached = cache.get(path);
      if (cached) return cached;
      const request = readSkillFile(skillId, path).catch((error) => {
        cache.delete(path);
        throw error;
      });
      cache.set(path, request);
      return request;
    },
    [cache, skillId],
  );

  return (
    <div className="flex h-[clamp(22rem,calc(68vh/var(--app-scale,1)),50rem)] min-w-0 overflow-hidden rounded-lg border border-border-subtle">
      <FileReaderLayout
        files={files}
        initialPath={initialDoc.filename}
        renderFile={({ path, size }) => (
          <SkillFilePreview
            key={path}
            path={path}
            size={size}
            initialContent={
              path === initialDoc.filename ? initialDoc.content : undefined
            }
            loadFile={loadFile}
          />
        )}
      />
    </div>
  );
}

function SkillFilePreview({
  path,
  size,
  initialContent,
  loadFile,
}: {
  path: string;
  size?: number;
  initialContent?: string;
  loadFile: (path: string) => Promise<SkillFileContent>;
}) {
  const { t } = useTranslation();
  const load = useCallback(() => loadFile(path), [loadFile, path]);
  const { data, loading } = useContentResource(
    path,
    initialContent === undefined,
    load,
  );
  const content = initialContent ?? data?.content;
  if (content != null) {
    return (
      <FileContent
        file={{ path, content }}
        showOpenInVscode={false}
        renderMarkdown={(markdown) => (
          <SkillMarkdown
            content={markdown}
            className="ml-0 max-w-[85ch] break-words"
            collapseMetadata
          />
        )}
      />
    );
  }
  const message = loading
    ? t("common.loading")
    : data?.content_kind === "binary"
      ? t("mySkills.fileBrowser.binary")
      : data?.content_kind === "too_large"
        ? t("mySkills.fileBrowser.tooLarge", { size: formatSize(size ?? 0) })
        : t("mySkills.fileBrowser.loadFailed");
  return (
    <div
      role="status"
      className="flex min-h-0 flex-1 items-center justify-center p-4 text-center text-sm text-muted"
    >
      {message}
    </div>
  );
}
