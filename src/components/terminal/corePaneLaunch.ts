import { lookupHerdrPane } from "@app/herdr";
import {
  herdrTarget,
  sameHerdrPane,
  type HerdrTarget,
} from "../../integrations/herdr/contracts";
import type { TerminalSession } from "../../lib/terminalApi";
import type { PaneLaunch } from "../../lib/terminalLayout";

interface LaunchState {
  viewer?: symbol;
  identity?: Promise<TerminalSession["core_terminal"]>;
}

const launches = new WeakMap<PaneLaunch, LaunchState>();

export function claimPaneViewer(key: PaneLaunch) {
  const state = launches.get(key) ?? {};
  const viewer = Symbol(key.paneId);
  state.viewer = viewer;
  launches.set(key, state);
  return {
    state,
    viewer,
    release() {
      if (state.viewer === viewer) delete state.viewer;
    },
  };
}

// The HC process outlives its viewer. Share only the launch result, never the
// viewer's PTY or event channel, across mounts of the same desktop pane.
export async function resumeOrLaunchPane(
  { state: launch, viewer }: ReturnType<typeof claimPaneViewer>,
  create: (target?: HerdrTarget) => Promise<TerminalSession>,
  stale: () => Error,
) {
  if (launch.identity) {
    const identity = await launch.identity;
    if (launch.viewer !== viewer) return;
    if (identity) {
      const { core, pane } = await lookupHerdrPane(identity);
      if (launch.viewer !== viewer) return;
      if (
        !core ||
        !sameHerdrPane(identity, pane) ||
        (identity.workspace_id && identity.workspace_id !== pane.workspace_id)
      )
        throw stale();
      const target = herdrTarget(identity.session, pane);
      const attached = await create(target);
      return { ...attached, core_terminal: identity };
    }
  }
  const session = create();
  const pending = session.then((value) => value.core_terminal);
  launch.identity = pending;
  try {
    if (!(await pending) && launch.identity === pending) delete launch.identity;
    return session;
  } catch (error) {
    if (launch.identity === pending) delete launch.identity;
    throw error;
  }
}
