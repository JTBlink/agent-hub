import type { WorktreeFileEntry } from "../../lib/worktreeApi";

const roots = new Map<
  string,
  { files: WorktreeFileEntry[]; expires: number }
>();
const keyFor = (id: string, root: string) => JSON.stringify([id, root]);

// Only the first paint uses this snapshot. Every mount revalidates on disk.
export function peekRootListing(id: string, root: string) {
  const snapshot = roots.get(keyFor(id, root));
  return snapshot && snapshot.expires > Date.now() ? snapshot.files : undefined;
}

export function rememberRootListing(
  id: string,
  root: string,
  files?: WorktreeFileEntry[],
) {
  const key = keyFor(id, root);
  roots.delete(key);
  if (!files || files.length > 512) return;
  if (roots.size >= 16) roots.delete(roots.keys().next().value!);
  roots.set(key, { files, expires: Date.now() + 60_000 });
}
