import * as api from "../api";

/**
 * Opens a space at the terminal last shown there. That terminal is only a
 * preference and may have closed since the last snapshot, so a current choice
 * falls back to the space's own default.
 */
export async function openHerdrSpace(
  session: string,
  workspaceId: string,
  remembered: string | undefined,
  stillSelected: () => boolean,
) {
  try {
    return await api.openHerdrWorkspace(session, workspaceId, remembered);
  } catch (cause) {
    if (!remembered || !stillSelected()) throw cause;
    return api.openHerdrWorkspace(session, workspaceId);
  }
}
