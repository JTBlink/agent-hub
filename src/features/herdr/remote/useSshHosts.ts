import { useState, useEffect } from "react";
import { getErrorMessage } from "../../../lib/error";
import { sshHosts, type SshHost } from "./api";
export function useSshHosts(enabled = true) {
  const [hosts, setHosts] = useState<SshHost[]>([]);
  const [revision, setRevision] = useState(0);
  const [configError, setConfigError] = useState("");
  if (!enabled && hosts.length) setHosts([]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void sshHosts()
      .then((next) => {
        if (!cancelled) {
          setHosts(next);
          setConfigError("");
        }
      })
      .catch((error) => {
        if (!cancelled) setConfigError(getErrorMessage(error, String(error)));
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, revision]);

  return {
    hosts,
    configError,
    reload: () => setRevision((value) => value + 1),
  };
}

export function machineEndpoint(target: string, hosts: SshHost[]) {
  const raw = target.replace(/^ssh:\/\//i, "");
  const split = raw.lastIndexOf("@");
  const host = raw.slice(split + 1);
  const parts = /^(?:\[([^\]]+)\]|([^:]+))(?::(\d+))?$/.exec(host);
  const alias = parts?.[1] ?? parts?.[2] ?? host;
  const config = hosts.find((item) => item.alias === alias);
  const address = config?.hostname || alias;
  const user = split >= 0 ? raw.slice(0, split) : config?.user;
  const port = parts?.[3] ?? config?.port;
  const description = [
    user && user + "@",
    port && address.includes(":") ? `[${address}]` : address,
    port && ":" + port,
  ]
    .filter(Boolean)
    .join("");
  return { address, user, port, description };
}

function isIpAddress(address: string) {
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(address)) {
    return address.split(".").every((part) => Number(part) <= 255);
  }
  if (!address.includes(":") || !/^[0-9a-f:.]+$/i.test(address)) return false;
  try {
    return new URL(`http://[${address}]`).hostname.startsWith("[");
  } catch {
    return false;
  }
}

export function useMachineTargetIp(target?: string) {
  const direct = target && machineEndpoint(target, []).address;
  const literal = direct && isIpAddress(direct);
  const { hosts, configError } = useSshHosts(!!direct && !literal);
  if (!target || literal) return direct;
  const { address } = machineEndpoint(target, hosts);
  return !configError && isIpAddress(address) ? address : undefined;
}
