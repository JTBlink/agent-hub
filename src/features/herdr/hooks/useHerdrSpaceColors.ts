import { useCallback, useEffect, useState } from "react";
import type { MachineRef } from "../remote/api";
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
  let stored: unknown;
  try {
    stored = JSON.parse(value);
  } catch {
    // Colors are cosmetic; a damaged value must not block choosing new ones.
  }
  if (typeof stored !== "object" || stored === null) return new Map();
  return new Map(
    Object.entries(stored).filter((entry): entry is [string, HerdrSpaceColor] =>
      isHerdrSpaceColor(entry[1]),
    ),
  );
}

// Several lists in this window share one setting, so apply edits in order.
let pending = Promise.resolve();
const loading = new Set<string>();
function update(
  session: string,
  edit?: (colors: Map<string, HerdrSpaceColor>) => boolean,
) {
  const operation = pending.then(async () => {
    let colors: Map<string, HerdrSpaceColor>;
    try {
      colors = parse(await getSettings(settingKey(session)));
    } finally {
      if (!edit) loading.delete(session);
    }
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

const machinePrefix = ({ id, session }: MachineRef) =>
  `remote:${JSON.stringify([id, session])}:`;

/** Color identity of a space on another machine. */
export const remoteSpaceColorKey = (machine: MachineRef, space: string) =>
  machinePrefix(machine) + space;

export function forgetMachineSpaceColors(session: string, machine: MachineRef) {
  const prefix = machinePrefix(machine);
  return update(session, (colors) => {
    const before = colors.size;
    for (const space of colors.keys())
      if (space.startsWith(prefix)) colors.delete(space);
    return colors.size !== before;
  });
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
    // All lists mounted during this read receive the same broadcast.
    if (!loading.has(session)) {
      loading.add(session);
      void update(session).catch(() => {});
    }
    return () => window.removeEventListener(changed, receive);
  }, [session]);
  return useCallback(
    (space: string) =>
      snapshot?.session === session ? snapshot.colors.get(space) : undefined,
    [session, snapshot],
  );
}
