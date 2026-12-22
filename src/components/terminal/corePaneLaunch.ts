import { getHerdrSnapshot, lookupHerdrPane } from "@app/herdr";
import {
  herdrTarget,
  sameHerdrPane,
  type HerdrTarget,
} from "../../integrations/herdr/contracts";
import type { TerminalSession } from "../../lib/terminalApi";
import { confirmedPaneClosed } from "../../lib/herdrPaneStatus";
import type { PaneLaunch } from "../../lib/terminalLayout";

interface LaunchState {
  viewer?: symbol;
  identity?: Promise<TerminalSession["core_terminal"]>;
  restoring?: Promise<void>;
  failure?: { error: unknown };
}

const launches = new WeakMap<PaneLaunch, LaunchState>();

async function verifiedTarget(
  identity: NonNullable<TerminalSession["core_terminal"]>,
  stale: () => Error,
) {
  const { core, pane } = await lookupHerdrPane(identity);
  if (
    !core ||
    !sameHerdrPane(identity, pane) ||
    (identity.workspace_id && identity.workspace_id !== pane.workspace_id)
  )
    throw stale();
  return herdrTarget(identity.session, pane);
}

export async function restoreForClose(key: PaneLaunch, stale: () => Error) {
  const state = launches.get(key);
  if (!state?.viewer) return;
  const viewer = state.viewer;
  if (state.restoring) {
    await state.restoring;
    if (state.viewer !== viewer) throw stale();
    if (state.failure) throw state.failure.error;
  } else if (state.failure) {
    // A separate, explicit retry must recheck ownership before closing.
    const identity = await state.identity;
    if (!identity) return;
    const target = await verifiedTarget(identity, stale).catch(
      async (error) => {
        if (await confirmedPaneClosed(identity, getHerdrSnapshot)) return null;
        throw error;
      },
    );
    if (state.viewer !== viewer) throw stale();
    return target;
  }
}

export function claimPaneViewer(key: PaneLaunch) {
  const state = launches.get(key) ?? {};
  const viewer = Symbol(key.paneId);
  state.viewer = viewer;
  delete state.failure;
  // Explicit close needs the verified target from the new viewer. A first
  // launch still handles early disposal in its own terminal_create response.
  let resolveRestore: (() => void) | undefined;
  if (state.identity) {
    state.restoring = new Promise<void>((resolve) => {
      resolveRestore = resolve;
    });
  }
  function settled() {
    if (state.viewer === viewer) delete state.restoring;
    resolveRestore?.();
  }
  launches.set(key, state);
  return {
    state,
    viewer,
    settled,
    failed(error: unknown) {
      if (state.viewer === viewer && state.restoring) state.failure = { error };
    },
    release() {
      settled();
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
      const target = await verifiedTarget(identity, stale);
      if (launch.viewer !== viewer) return;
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
