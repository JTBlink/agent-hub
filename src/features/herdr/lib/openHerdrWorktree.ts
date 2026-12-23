import * as api from "../api";

const pending = new Map<string, Promise<api.HerdrOpenedWorkspace>>();

/** Opening may create a space, so a repeated request joins the first one. */
export function openHerdrWorktree(
  session: string,
  projectId: string,
  path: string,
  parentWorkspaceId: string,
) {
  const key = JSON.stringify([session, projectId, path]);
  const current = pending.get(key);
  if (current) return current;
  const request = api
    .ensureHerdrWorkspace(session, projectId, path, parentWorkspaceId)
    .finally(() => pending.delete(key));
  pending.set(key, request);
  return request;
}
