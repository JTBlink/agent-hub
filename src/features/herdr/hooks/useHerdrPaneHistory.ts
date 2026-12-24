import { useLayoutEffect, useRef } from "react";
import {
  isHerdrCoreTarget,
  sameHerdrPane,
  type HerdrSnapshot,
  type HerdrTarget,
} from "../../../integrations/herdr/contracts";

import { watchActiveHerdrTerminal } from "../../../lib/activeHerdrTerminal";
import { herdrDirectoryKey, isHerdrAppSpace } from "../lib/herdrWorkspaces";

const spaceKey = (session: string, space: string) =>
  JSON.stringify([session, space]);

/** Remember central tab selections as well as explicit sidebar opens. */
export function useHerdrPaneHistory() {
  const history = useRef(
    new Map<string, Pick<HerdrTarget, "pane_id" | "terminal_id">>(),
  );
  const remember = ({
    session,
    workspace_id,
    pane_id,
    terminal_id,
  }: HerdrTarget) => {
    history.current.set(spaceKey(session, workspace_id), {
      pane_id,
      terminal_id,
    });
  };
  // Read at once: a sidebar click may follow a tab switch before the sidebar re-renders.
  useLayoutEffect(
    () =>
      watchActiveHerdrTerminal((active) => {
        if (active && isHerdrCoreTarget(active)) remember(active);
      }),
    [],
  );
  const last = (session: string, space: string) =>
    history.current.get(spaceKey(session, space));
  const forSpace = (
    session: string,
    id: string,
    snapshot: HerdrSnapshot | null,
  ) => {
    const previous = last(session, id);
    if (!previous || !snapshot) return;
    const directory = snapshot.workspaces.find(
      (space) => space.workspace_id === id,
    )?.directory;
    return snapshot.panes.find(
      (pane) =>
        pane.workspace_id === id &&
        sameHerdrPane(pane, previous) &&
        (!isHerdrAppSpace(id) ||
          !directory ||
          herdrDirectoryKey(pane.cwd) === herdrDirectoryKey(directory)),
    )?.pane_id;
  };
  return {
    remember,
    last,
    forSpace,
    forget: (session: string, space: string) =>
      history.current.delete(spaceKey(session, space)),
  };
}
