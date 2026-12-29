import { useEffect, useState } from "react";
import { machineIdentity, type Machine, type MachineIdentity } from "./api";

const probes = new Map<string, Promise<MachineIdentity>>();

export function useMachineIdentity(
  source: string,
  revision: number,
  machine?: Machine,
  enabled = true,
) {
  const { id, name, session, state } = machine ?? {
    id: null,
    name: "",
    session: null,
    state: "connected",
  };
  const connected = enabled && state === "connected";
  const key = JSON.stringify([source, id, session, name, state]);
  const [result, setResult] = useState<{
    key: string;
    revision: number;
    identity: MachineIdentity | null;
  }>();

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    const target = id === null ? null : { id, name, session };
    let probe = probes.get(key);
    if (!probe) {
      probe = machineIdentity(source, target).finally(() => probes.delete(key));
      probes.set(key, probe);
    }
    void probe
      .then((identity) => {
        if (!cancelled) setResult({ key, revision, identity });
      })
      .catch(() => {
        if (!cancelled) setResult({ key, revision, identity: null });
      });
    return () => {
      cancelled = true;
    };
  }, [connected, id, key, name, session, source, revision]);

  if (!connected) return null;
  return result?.key === key && result.revision === revision
    ? result.identity
    : undefined;
}
