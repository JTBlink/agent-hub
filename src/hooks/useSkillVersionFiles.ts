import { useEffect, useState } from "react";
import * as api from "../lib/tauri";
import type { SkillContentVersion } from "../lib/projectSkillUpload";

/** File contents keyed by version key, then by filename. */
export type FilesByVersion = Record<string, Record<string, string>>;

export type SkillVersionFiles =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; files: FilesByVersion };

/**
 * Read one representative copy per version: copies in a version are equal.
 * A failed read is an error, not an empty version, so the caller never shows
 * a whole file as "to be overwritten" because it could not be read.
 */
export function useSkillVersionFiles(
  projectId: string,
  versions: SkillContentVersion[],
): SkillVersionFiles {
  const requestKey = [projectId, ...versions.map((v) => v.key)].join("\u0000");
  const [state, setState] = useState<{
    key: string;
    result: SkillVersionFiles;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      versions.map(async (version) => {
        const variant = version.variants[0];
        const files = await api.getProjectSkillFiles(
          projectId,
          variant.relative_path,
          variant.agent,
        );
        return [
          version.key,
          Object.fromEntries(files.map((f) => [f.filename, f.content])),
        ] as const;
      }),
    ).then(
      (entries) => {
        if (cancelled) return;
        setState({
          key: requestKey,
          result: { status: "ready", files: Object.fromEntries(entries) },
        });
      },
      () => {
        if (!cancelled)
          setState({ key: requestKey, result: { status: "error" } });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [projectId, requestKey, versions]);

  return state?.key === requestKey ? state.result : { status: "loading" };
}
