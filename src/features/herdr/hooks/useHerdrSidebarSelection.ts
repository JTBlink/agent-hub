import { useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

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
export function useHerdrSidebarSelection(session: string) {
  const location = useLocation();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Attaching a terminal replaces the history entry, so compare the destination
  // instead of location.key when checking whether the user has moved on.
  const route = location.pathname + location.search;
  const latest = useRef({ session, route });
  useLayoutEffect(() => {
    latest.current = { session, route };
  }, [session, route]);
  const selection = useRef(0);
  const [opening, setOpening] = useState<{ id: string }>();
  const selectionRoute = useRef(route);
  useLayoutEffect(() => {
    if (selectionRoute.current === route) return;
    selectionRoute.current = route;
    if (!isSidebarSelection(location.state)) selection.current++;
  }, [route, location.state]);
  /** Starts a choice and returns whether it is still the current one. */
  const beginSelection = () => {
    const request = ++selection.current;
    return () =>
      mounted.current &&
      selection.current === request &&
      latest.current.session === session;
  };
  return { mounted, latest, route, beginSelection, opening, setOpening };
}
