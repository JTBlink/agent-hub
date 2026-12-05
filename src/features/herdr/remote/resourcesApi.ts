import { invoke } from "@tauri-apps/api/core";
import type { RemoteLocation } from "./navigation";

export type ResourceTarget = Pick<RemoteLocation, "machine" | "session"> & {
  space: string;
};

interface RemoteEntry {
  name: string;
  directory: boolean;
}

export type FileAction =
  | { action: "list" | "read" | "download" | "mkdir"; path: string }
  | { action: "save"; path: string; content: string; revision: string }
  | { action: "upload"; path: string; data: string };

interface FileResult {
  list: { entries: RemoteEntry[]; truncated: boolean; root: string };
  read: { content: string | null; revision: string };
  download: { data: string };
  save: { revision: string };
  upload: { revision: string };
  mkdir: null;
}

export const remoteFile = <Action extends FileAction>(
  target: ResourceTarget,
  action: Action,
) =>
  invoke<FileResult[Action["action"]]>("herdr_remote_file", {
    ...target,
    action,
  });

export interface Worktree {
  path: string;
  branch: string | null;
  available: boolean;
}

export interface GitFile {
  path: string;
  staged: boolean;
  unstaged: boolean;
  conflicted: boolean;
  status: string;
}

export interface RemoteGitStatus {
  branch: string;
  files: GitFile[];
  truncated: boolean;
  worktrees: Worktree[];
}

type GitAction =
  | { action: "status" }
  | { action: "diff"; path: string; staged: boolean }
  | { action: "stage" | "unstage"; path: string }
  | { action: "commit"; message: string };

interface GitResult {
  status: RemoteGitStatus;
  diff: string;
  stage: null;
  unstage: null;
  commit: null;
}

export const remoteGit = <Action extends GitAction>(
  target: ResourceTarget,
  action: Action,
) =>
  invoke<GitResult[Action["action"]]>("herdr_remote_git", {
    ...target,
    action,
  });

export const fileLimit = 1024 * 1024;

export function encodeFileBytes(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let value = "";
  for (let start = 0; start < bytes.length; start += 8192) {
    value += String.fromCharCode(...bytes.subarray(start, start + 8192));
  }
  return btoa(value);
}

export function downloadFileBytes(name: string, data: string) {
  const bytes = Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes]));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
