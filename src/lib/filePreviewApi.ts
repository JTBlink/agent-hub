import { invoke } from "@tauri-apps/api/core";

/** Prepare a session-scoped copy for opening unsaved preview text externally. */
export function prepareFilePreview(
  path: string,
  content: string,
): Promise<string> {
  return invoke("prepare_file_preview", { path, content });
}
