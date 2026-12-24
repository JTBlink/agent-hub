import { useEffect, useState } from "react";
import type { MachineRef } from "./api";

const foldKey = "agent-hub:herdr-machine-groups";
function readFolded(): Set<string> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(foldKey) ?? "[]");
    return new Set(
      Array.isArray(value)
        ? value.filter((key): key is string => typeof key === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

type FoldMachine = Pick<MachineRef, "id" | "session">;
const scopeOf = (session: string, machine?: FoldMachine) =>
  JSON.stringify(
    machine ? [session, machine.id, machine.session] : [session, "local"],
  );

/**
 * Which machine groups of the sidebar are folded. Moving to another machine
 * unfolds its group and folds the rest; the user may then unfold any of them.
 * `selected` is the remote machine on screen, absent on the local machine.
 */
export function useMachineFolds(
  session: string,
  machines: FoldMachine[],
  selected?: FoldMachine,
) {
  const current = scopeOf(session, selected);
  const [state, setState] = useState(() => ({
    folded: readFolded(),
    session,
    current,
  }));
  if (state.session !== session || state.current !== current) {
    const scopes = [undefined, ...machines].map((machine) =>
      scopeOf(session, machine),
    );
    setState({
      session,
      current,
      // Another session has its own machines: that is not a move between them.
      folded:
        state.session === session
          ? new Set(
              [...state.folded, ...scopes].filter((scope) => scope !== current),
            )
          : state.folded,
    });
  }
  const { folded } = state;
  useEffect(() => {
    try {
      localStorage.setItem(foldKey, JSON.stringify([...folded]));
    } catch {
      /* storage may be unavailable */
    }
  }, [folded]);

  return {
    isFolded: (machine?: FoldMachine) => folded.has(scopeOf(session, machine)),
    toggle: (machine?: FoldMachine) => {
      const scope = scopeOf(session, machine);
      setState((value) => {
        const next = new Set(value.folded);
        if (!next.delete(scope)) next.add(scope);
        return { ...value, folded: next };
      });
    },
  };
}
