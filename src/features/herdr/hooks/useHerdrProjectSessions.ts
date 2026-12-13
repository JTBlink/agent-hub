import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { HerdrProjectMembership } from "../../../integrations/herdr/contracts";
import { useCurrentHerdrSession } from "../lib/currentHerdrSession";
import {
  herdrProjectMembership,
  type HerdrProjectSession,
} from "../lib/herdrProjectSessions";

/** Read on menu open; membership is relative to the session the Herdr side panel shows. */
export function useHerdrProjectSessions(projectPaths: readonly string[]): {
  sessions?: HerdrProjectMembership;
  refresh?: () => void;
} {
  const [rows, setRows] = useState<HerdrProjectSession[]>();
  const current = useCurrentHerdrSession();
  const revision = useRef(0);
  useEffect(
    () => () => {
      ++revision.current;
    },
    [],
  );

  const refresh = () => {
    const request = ++revision.current;
    // Keep the last confirmed rows while reading instead of flashing the unfiltered list.
    void invoke<HerdrProjectSession[]>("herdr_project_sessions")
      .then((next) => {
        if (revision.current === request) setRows(next);
      })
      .catch(() => {
        // Missing evidence must not create a misleading session label or hide projects.
        if (revision.current === request) setRows(undefined);
      });
  };
  return {
    sessions: rows && herdrProjectMembership(rows, projectPaths, current),
    refresh,
  };
}
