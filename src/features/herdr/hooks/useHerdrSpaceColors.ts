import { useCallback, useEffect, useState } from "react";
import { getSettings, setSettings } from "../../../lib/settingsApi";
import {
  isHerdrSpaceColor,
  type HerdrSpaceColor,
} from "../lib/herdrSpaceColors";

type Colors = ReadonlyMap<string, HerdrSpaceColor>;
type Snapshot = { session: string; colors: Colors };

const changed = "agent-hub:herdr-space-colors-changed";
const settingKey = (session: string) => `herdr_space_colors:${session}`;

function parse(value: string | null | undefined): Map<string, HerdrSpaceColor> {
  if (value == null) return new Map();
  const stored: unknown = JSON.parse(value);
  if (typeof stored !== "object" || stored === null || Array.isArray(stored))
    throw new Error("Invalid Herdr space colors");
  return new Map(
    Object.entries(stored).filter((entry): entry is [string, HerdrSpaceColor] =>
      isHerdrSpaceColor(entry[1]),
    ),
  );
}

// Several lists in this window share one setting, so apply edits in order.
let pending = Promise.resolve();
function update(
  session: string,
  edit?: (colors: Map<string, HerdrSpaceColor>) => boolean,
) {
  const operation = pending.then(async () => {
    const colors = parse(await getSettings(settingKey(session)));
    if (edit?.(colors))
      await setSettings(
        settingKey(session),
        JSON.stringify(Object.fromEntries(colors)),
      );
    window.dispatchEvent(
      new CustomEvent<Snapshot>(changed, { detail: { session, colors } }),
    );
  });
  pending = operation.catch(() => {});
  return operation;
}

/** Omit the color to return a space to its automatic color. */
export function setHerdrSpaceColor(
  session: string,
  space: string,
  color?: HerdrSpaceColor,
) {
  return update(session, (colors) => {
    if (colors.get(space) === color) return false;
    if (color) colors.set(space, color);
    else colors.delete(space);
    return true;
  });
}

export function useHerdrSpaceColors(session: string) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  useEffect(() => {
    const receive = (event: Event) => {
      const { detail } = event as CustomEvent<Snapshot>;
      if (detail.session === session) setSnapshot(detail);
    };
    window.addEventListener(changed, receive);
    void update(session).catch(() => {});
    return () => window.removeEventListener(changed, receive);
  }, [session]);
  return useCallback(
    (space: string) =>
      snapshot?.session === session ? snapshot.colors.get(space) : undefined,
    [session, snapshot],
  );
}
