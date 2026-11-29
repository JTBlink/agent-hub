import { invoke } from "@tauri-apps/api/core";

interface Endpoint {
  pid: number;
  protocol: "tcp" | "udp";
  address: string;
  port: number;
}

export interface LocalPort extends Endpoint {
  process: string;
  application?: string | null;
  application_path?: string | null;
  executable?: string | null;
  directory?: string | null;
  uptime_seconds?: number | null;
  cpu_percent?: number | null;
  memory_bytes?: number | null;
  started: number | null;
  connections: number | null;
  can_stop: boolean;
}

export const listLocalPorts = () => invoke<LocalPort[]>("list_local_ports");

export function stopPortProcess({
  pid,
  protocol,
  address,
  port,
  started,
}: LocalPort) {
  return invoke<void>("stop_local_port_process", {
    target: { pid, protocol, address, port, started },
  });
}

export const endpointLabel = ({ address, port }: LocalPort) =>
  address.includes(":") ? `[${address}]:${port}` : `${address}:${port}`;

export function addressScope(address: string) {
  if (["*", "0.0.0.0", "::"].includes(address)) return "allInterfaces";
  if (address === "::1" || address.replace(/^::ffff:/, "").startsWith("127."))
    return "loopback";
  return "specificAddress";
}
