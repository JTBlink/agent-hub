import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useMachineIdentity } from "./useMachineIdentity";
import type { Machine, MachineIdentity } from "./api";

type Field = readonly [string, ReactNode];

// Match an IPv6 literal to the canonical IP returned by the probe, without DNS.
function addressKey(address: string) {
  if (!address.includes(":")) return address;
  const literal = address.startsWith("[") ? address : `[${address}]`;
  try {
    return new URL(`http://${literal}`).hostname.slice(1, -1);
  } catch {
    return address;
  }
}

function AddressGroups({
  ips,
  identity,
}: {
  ips: string[];
  identity?: MachineIdentity | null;
}) {
  const { t } = useTranslation();
  const groups = new Map<string, string[]>();
  for (const ip of ips) {
    const kind = identity?.ip_kinds?.[addressKey(ip)] ?? "unknown";
    const group = groups.get(kind) ?? [];
    group.push(ip);
    groups.set(kind, group);
  }
  return (
    <span className="grid gap-y-1.5">
      {Array.from(groups, ([kind, addresses]) => (
        <span
          key={kind}
          className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1"
        >
          <span className="rounded bg-surface px-1.5 font-sans text-xs text-secondary">
            {t(`herdr.remote.networkKind.${kind}`)}
          </span>
          {addresses.map((ip) => (
            <span className="min-w-0" key={ip}>
              {ip}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}

export function MachineFacts({
  source,
  machine,
  revision,
  sshAddress,
  fields,
}: {
  source: string;
  machine?: Machine;
  revision: number;
  sshAddress?: string;
  fields: readonly Field[];
}) {
  const { t } = useTranslation();
  const identity = useMachineIdentity(source, revision, machine);
  const loading = identity === undefined;
  const failed =
    identity === null && (!machine || machine.state === "connected");
  const ips = identity?.ip_addresses ?? [];
  const sshIp = sshAddress && addressKey(sshAddress);
  const addresses = ips.filter((ip) => ip !== sshIp);
  const rows: Field[] = [
    [
      t("herdr.remote.hostname"),
      failed ? (
        <span role="alert">{t("herdr.remote.identityFailed")}</span>
      ) : (
        identity?.hostname || (loading ? t("common.loading") : "—")
      ),
    ],
    [
      t("herdr.remote.hostAddress"),
      sshAddress && sshIp && identity?.ip_kinds?.[sshIp] ? (
        <AddressGroups ips={[sshAddress]} identity={identity} />
      ) : (
        sshAddress
      ),
    ],
    [
      t("agentSidebar.system"),
      [identity?.os, identity?.arch].filter(Boolean).join(" · ") || "—",
    ],
    ...fields,
    [
      t(
        sshAddress ? "herdr.remote.otherAddresses" : "herdr.remote.ipAddresses",
      ),
      addresses.length ? (
        <>
          <AddressGroups ips={addresses} identity={identity} />
          {sshAddress && (
            <span className="mt-1 block break-words font-sans text-xs text-muted">
              {t("herdr.remote.addressHint")}
            </span>
          )}
        </>
      ) : null,
    ],
  ];
  return (
    <dl
      aria-busy={loading}
      className="grid min-h-24 flex-1 grid-cols-[auto_minmax(0,1fr)] content-start gap-x-4 gap-y-2 overflow-y-auto rounded-lg border border-border-subtle bg-bg-secondary p-4 [scrollbar-gutter:stable] md:gap-x-6 md:gap-y-2.5"
    >
      {rows
        .filter(([, value]) => value != null && value !== "")
        .map(([label, value]) => (
          <div className="contents" key={label}>
            <dt className="text-muted">{label}</dt>
            <dd className="min-w-0 select-text break-all font-mono">{value}</dd>
          </div>
        ))}
    </dl>
  );
}
