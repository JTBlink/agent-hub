import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MachineManager } from "./MachineManager";
import type { HerdrMachineSidebarControlsProps } from "../../../integrations/herdr/contracts";
import { getHerdrInventory } from "../lib/herdrControlApi";
import { MachineControls } from "./MachineControls";
import { remoteMachineId } from "./navigation";
import { useMachineUpdateNotification } from "./useMachineUpdates";
import { useMachines } from "./useMachines";

export function HerdrMachineSidebarControls({
  session,
  selectedId,
  onSelect,
  onMachinesChanged,
}: HerdrMachineSidebarControlsProps) {
  const { t } = useTranslation();
  const [inventory, setInventory] =
    useState<Awaited<ReturnType<typeof getHerdrInventory>>>();
  const [dialog, setDialog] = useState<"add" | "manage">();
  const available = !!(inventory?.core_installed ?? inventory?.core);
  const data = useMachines(available, session);
  const { machines } = data;
  useMachineUpdateNotification(session, onMachinesChanged);
  useEffect(() => {
    let closed = false;
    void getHerdrInventory()
      .then((inventory) => {
        if (!closed) setInventory(inventory);
      })
      .catch(() => {});
    return () => {
      closed = true;
    };
  }, []);

  if (!available) return null;
  const selected = machines.find(
    ({ id }) => remoteMachineId(id) === selectedId,
  );
  return (
    <>
      <MachineControls
        localHostname={inventory?.local_hostname}
        machines={machines}
        selected={selected}
        overview={{
          active: selectedId === null,
          label: t("applications.all"),
          onSelect: () => onSelect(null),
        }}
        onSelect={(machine) =>
          onSelect(machine ? remoteMachineId(machine.id) : "local")
        }
        onAdd={() => setDialog("add")}
        onManage={() => setDialog("manage")}
      />
      {dialog && (
        <MachineManager
          key={session}
          session={session}
          machines={machines}
          pins={data.pins}
          error={data.error}
          localRunning={
            !!inventory?.sessions.some(
              (item) => item.name === session && item.running,
            )
          }
          initialMachine={selected}
          startAdding={dialog === "add"}
          refresh={data.refresh}
          onBack={() => setDialog(undefined)}
          onUse={(machine) => onSelect(remoteMachineId(machine.id))}
          onChange={(values) => {
            data.accept(values);
            data.refresh();
            onMachinesChanged?.();
          }}
        />
      )}
    </>
  );
}
