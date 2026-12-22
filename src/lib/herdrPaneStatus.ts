import {
  HERDR_CORE_VERSION,
  sameHerdrPane,
  type HerdrSnapshot,
  type HerdrTarget,
} from "../integrations/herdr/contracts";
import { getErrorKind } from "./error";

/** A failed attach alone cannot establish that the original terminal exited. */
export async function confirmedPaneClosed(
  saved: Pick<HerdrTarget, "session" | "pane_id" | "terminal_id">,
  readSnapshot: (session: string) => Promise<HerdrSnapshot>,
) {
  try {
    const snapshot = await readSnapshot(saved.session);
    return (
      snapshot.version === HERDR_CORE_VERSION &&
      !snapshot.panes.some((pane) => sameHerdrPane(saved, pane))
    );
  } catch (error) {
    // A deleted session is final. A transient RPC failure is inconclusive.
    return getErrorKind(error) === "not_found";
  }
}
