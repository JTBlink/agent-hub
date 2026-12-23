import { useLayoutEffect, useRef, useState } from "react";
import type { Location } from "react-router-dom";

/** Marks a navigation the sidebar made itself, so it does not cancel a choice. */
export const herdrSidebarSelectionState = { herdrSidebarSelection: true };

function isSidebarSelection(state: unknown) {
  return (
    typeof state === "object" &&
    state !== null &&
    "herdrSidebarSelection" in state
  );
}

/**
 * Tracks which sidebar choice is current. The latest choice wins: its
 * predecessor's own navigation may commit later and must not discard it, while
 * navigation from anywhere else does.
 */
export function useHerdrSidebarSelection(
  session: string,
  { pathname, search, state }: Pick<Location, "pathname" | "search" | "state">,
) {
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Attaching a terminal replaces the history entry, so compare the destination
  // instead of location.key when checking whether the user has moved on.
  const route = pathname + search;
  const latest = useRef({ session, route });
  useLayoutEffect(() => {
    latest.current = { session, route };
  }, [session, route]);
  const choice = useRef(0);
  const [opening, setOpening] = useState<string>();
  const choiceRoute = useRef(route);
  useLayoutEffect(() => {
    if (choiceRoute.current === route) return;
    choiceRoute.current = route;
    if (!isSidebarSelection(state)) choice.current++;
  }, [route, state]);
  const [openingRoute, setOpeningRoute] = useState(route);
  if (openingRoute !== route) {
    setOpeningRoute(route);
    if (!isSidebarSelection(state)) setOpening(undefined);
  }
  return {
    mounted,
    latest,
    /** The workspace row whose open request is still current. */
    opening,
    /** Starts a choice and returns whether it is still the current one. */
    begin: (id?: string, expectedSession = session) => {
      const request = ++choice.current;
      setOpening(id);
      return () =>
        mounted.current &&
        choice.current === request &&
        latest.current.session === expectedSession;
    },
    cancel: () => {
      choice.current++;
      setOpening(undefined);
    },
    clearOpening: () => setOpening(undefined),
  };
}
