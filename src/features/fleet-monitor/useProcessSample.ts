import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../lib/error";
import {
  fleetMonitorProcesses,
  type FleetMachine,
  type FleetProcess,
} from "./api";

const refreshInterval = 10_000;

export function useProcessSample(machine: FleetMachine, source: string) {
  const { t } = useTranslation();
  const [sample, setSample] = useState<{ rows: FleetProcess[]; at: number }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const retry = useRef<() => void>(() => {});
  const fallback = t("fleetMonitor.processError");
  const online = machine.connection === "online";
  useEffect(() => {
    if (!online) return;
    let current = true;
    let reading = false;
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      if (!current || reading) return;
      clearTimeout(timer);
      reading = true;
      setBusy(true);
      try {
        const rows = await fleetMonitorProcesses(source, machine.id);
        if (current) {
          setSample({ rows, at: Date.now() });
          setError(undefined);
        }
      } catch (cause) {
        if (current) setError(getErrorMessage(cause, fallback));
      } finally {
        reading = false;
        if (current) {
          setBusy(false);
          timer = setTimeout(read, refreshInterval);
        }
      }
    }
    retry.current = () => void read();
    void read();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [online, source, machine.id, fallback]);
  return { sample, error, online, busy, retry: () => retry.current() };
}
