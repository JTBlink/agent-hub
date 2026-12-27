import { diskCapacity } from "../../lib/systemLoad";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  fleetMonitorHardware,
  type FleetHardware,
  type FleetMachine,
} from "./api";

export function FleetHardwareDetails({
  source,
  machine,
}: {
  source: string;
  machine: Pick<FleetMachine, "id" | "os" | "sample">;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<FleetHardware>();
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const { id, os } = machine;
  useEffect(() => {
    let active = true;
    fleetMonitorHardware(source, { id, os })
      .then(
        (value) => {
          if (active) setData(value);
        },
        () => {
          if (active) setFailed(true);
        },
      )
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [source, id, os, reload]);
  return (
    <div className="min-h-0 overflow-y-auto text-sm text-secondary">
      {loading && (
        <span role="status">{t("fleetMonitor.hardware.loading")}</span>
      )}
      {failed && (
        <span role="alert" className="text-warning">
          {t("fleetMonitor.hardware.failed")}
        </span>
      )}
      {data && (
        <Inventory
          data={data}
          total={diskCapacity(machine.sample?.memory_total_bytes)}
        />
      )}
      {!loading && (
        <button
          type="button"
          className="mt-2 underline"
          onClick={() => {
            setLoading(true);
            setFailed(false);
            setReload((n) => n + 1);
          }}
        >
          {t("fleetMonitor.hardware.refresh")}
        </button>
      )}
    </div>
  );
}

function Inventory({
  data,
  total,
}: {
  data: FleetHardware;
  total: string | null;
}) {
  const { t } = useTranslation();
  const unknown = t("fleetMonitor.hardware.unknown");
  return (
    <div className="select-text break-words leading-5">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        {(["system", "os", "cpu", "gpu", "disk"] as const).map((key) => (
          <div className="contents" key={key}>
            <dt className="text-muted">{t(`fleetMonitor.hardware.${key}`)}</dt>
            <dd>
              {data[key].length
                ? data[key].map((v, i) => <div key={i}>{v}</div>)
                : unknown}
            </dd>
          </div>
        ))}
      </dl>
      <h4 className="mt-2 font-medium">
        {t("fleetMonitor.hardware.memory")} {total && " · " + total}
      </h4>
      <p className="text-muted">
        {data.slots
          ? t("fleetMonitor.hardware.slots", {
              count: data.slots,
              installed: data.modules.filter(
                (m) => !m.empty && /^\d/.test(m.size),
              ).length,
            })
          : t("fleetMonitor.hardware.noSlots")}
      </p>
      {data.modules.map((m, i) => (
        <div key={i} className="mt-1 border-t border-border-subtle pt-1">
          <div className="font-medium">
            {[
              m.locator || t("fleetMonitor.memory"),
              m.empty ? t("fleetMonitor.hardware.empty") : m.size || unknown,
              !m.empty && m.kind,
              !m.empty && m.speed,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
          {!m.empty && (
            <div>
              {t("fleetMonitor.hardware.part", {
                brand: m.manufacturer || unknown,
                model: m.part || unknown,
              })}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
