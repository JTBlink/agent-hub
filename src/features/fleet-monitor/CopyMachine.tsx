import { useEffect, useRef, useState } from "react";
import { Check, Copy, LoaderCircle, TriangleAlert } from "lucide-react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { useTranslation } from "react-i18next";
import { resolveMachineConnection } from "@app/herdr";
import type { FleetMachine } from "./api";
import { machineIps } from "./format";

type State = "ready" | "busy" | "copied" | "missing" | "failed";

// All cards share one clipboard. A slow SSH lookup must not replace a later choice.
let latest: symbol;
let pendingWrite = Promise.resolve();

function useFleetCopy(getText: () => Promise<string | null>) {
  const [state, setState] = useState<State>("ready");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    if (state === "ready" || state === "busy") return;
    const timer = setTimeout(
      () => setState("ready"),
      state === "copied" ? 2000 : 5000,
    );
    return () => clearTimeout(timer);
  }, [state]);

  async function copy() {
    if (state === "busy") return;
    const ticket = Symbol();
    latest = ticket;
    setState("busy");
    try {
      const text = await getText();
      if (!active.current || latest !== ticket) return;
      if (text === null) {
        setState("missing");
        return;
      }
      const write = pendingWrite.then(() => {
        if (active.current && latest === ticket) return writeText(text);
      });
      pendingWrite = write.catch(() => undefined);
      await write;
      if (active.current) setState("copied");
    } catch {
      if (active.current) setState("failed");
    } finally {
      if (active.current && latest !== ticket) setState("ready");
    }
  }
  return { state, copy };
}

export function CopyIp({ ip }: { ip: string }) {
  const { t } = useTranslation();
  const { state, copy } = useFleetCopy(async () => ip);
  const label = t("fleetMonitor.copyIp", { ip });
  return (
    <span className="relative">
      <button
        type="button"
        dir="ltr"
        className="max-w-full rounded cursor-pointer hover:underline focus-visible:underline [overflow-wrap:anywhere]"
        title={label}
        aria-label={label}
        disabled={state === "busy"}
        onClick={() => void copy()}
      >
        {ip}
      </button>
      {(state === "copied" || state === "failed") && (
        <span
          className="fleet-copy-result"
          role={state === "failed" ? "alert" : "status"}
        >
          {state === "failed"
            ? t("fleetMonitor.copyConnectionError")
            : t("fleetMonitor.ipCopied")}
        </span>
      )}
    </span>
  );
}

export function CopyMachine({
  machine,
  source,
}: {
  machine: FleetMachine;
  source: string;
}) {
  const { t } = useTranslation();
  const { state, copy } = useFleetCopy(async () => {
    const target = machine.local
      ? {
          source,
          machine_id: machine.id,
          name: t("fleetMonitor.local"),
          state: machine.connection,
          ssh: null,
        }
      : await resolveMachineConnection(source, machine.id);
    if (!target) return null;
    const ips = machineIps(machine);
    return JSON.stringify(
      {
        ...target,
        local: machine.local,
        hostname: machine.hostname || undefined,
        ...(ips && {
          [ips.current && (machine.local || target.state === "connected")
            ? "ip_addresses"
            : "last_known_ip_addresses"]: ips.addresses,
        }),
        os: machine.os,
        arch: machine.arch,
      },
      null,
      2,
    );
  });
  const error = state === "missing" || state === "failed";
  const message =
    state === "missing"
      ? t("fleetMonitor.connectionMissing")
      : state === "failed"
        ? t("fleetMonitor.copyConnectionError")
        : state === "copied"
          ? t("fleetMonitor.connectionCopied")
          : t("fleetMonitor.copyConnection");
  const Icon =
    state === "busy"
      ? LoaderCircle
      : state === "copied"
        ? Check
        : error
          ? TriangleAlert
          : Copy;
  return (
    <div className="relative">
      <button
        type="button"
        className="app-button-ghost"
        disabled={state === "busy"}
        aria-label={message}
        title={message}
        onClick={() => void copy()}
      >
        <Icon
          size={16}
          aria-hidden="true"
          className={
            state === "busy"
              ? "motion-safe:animate-spin"
              : state === "copied"
                ? "text-success"
                : error
                  ? "text-warning"
                  : ""
          }
        />
      </button>
      {error || state === "copied" ? (
        <span className="fleet-copy-result" role={error ? "alert" : "status"}>
          {message}
        </span>
      ) : null}
    </div>
  );
}
