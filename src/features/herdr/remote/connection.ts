import type { MachineConnection } from "../../../integrations/herdr/contracts";
import { sshHosts } from "./api";
import { resolveRemoteMachine } from "./navigation";
import { machineEndpoint } from "./useSshHosts";

/** Only emit SSH destinations. Never copy a transport command, key or login diagnostic. */
export async function resolveMachineConnection(
  source: string,
  id: string,
): Promise<MachineConnection | undefined> {
  const machine = await resolveRemoteMachine(source, id);
  if (!machine) return undefined;
  const target = machine.target.replace(/^ssh:\/\//i, "");
  if (
    !/^(?:[A-Za-z0-9_][\w.-]*@)?(?:[A-Za-z0-9_][\w.-]*|\[[\da-fA-F:.]+\])(?::\d{1,5})?$/.test(
      target,
    )
  )
    return undefined;
  const raw = machineEndpoint(target, []);
  const port = raw.port == null ? null : Number(raw.port);
  if (port !== null && (port < 1 || port > 65535)) return undefined;
  const endpoint = machineEndpoint(target, await sshHosts().catch(() => []));
  const destination = raw.user ? raw.user + "@" + raw.address : raw.address;
  return {
    machine_id: machine.id,
    name: machine.name,
    source,
    session: machine.session ?? "default",
    core_version: machine.version || undefined,
    state: machine.state,
    ssh: {
      command:
        port === null
          ? "ssh " + destination
          : "ssh -p " + port + " " + destination,
      host: endpoint.address,
      user: endpoint.user || undefined,
      port: port ?? (endpoint.port == null ? undefined : Number(endpoint.port)),
    },
  };
}
