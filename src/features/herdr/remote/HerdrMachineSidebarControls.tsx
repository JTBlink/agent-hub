import { useContext, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import type { HerdrMachineSidebarControlsProps } from "../../../integrations/herdr/contracts";
import { getHerdrInventory } from "../lib/herdrControlApi";
import { MachineControls } from "./MachineControls";
import { useMachines } from "./useMachines";

export function HerdrMachineSidebarControls({
  session,
  selectedId,
  onSelect,
  onMachinesChanged,
}: HerdrMachineSidebarControlsProps) {
  const { t } = useTranslation();
  const controls = useContext(SidebarVisibilityContext);
  const [installed, setInstalled] = useState(false);
  const canOpenPanel = !!controls?.openSidebarPanel;
  const available = installed && canOpenPanel;
  const { machines } = useMachines(available, session);

  useEffect(() => {
    if (!canOpenPanel) return;
    let closed = false;
    void getHerdrInventory()
      .then((inventory) => {
        if (!closed)
          setInstalled(inventory.core_installed ?? inventory.core ?? false);
      })
      .catch(() => {});
    return () => {
      closed = true;
    };
  }, [canOpenPanel]);

  if (!available) return null;
  const open = (view: string) =>
    controls?.openSidebarPanel?.("herdr", view, {
      source: session,
      onChange: onMachinesChanged,
    });
  return (
    <MachineControls
      machines={machines}
      selected={machines.find(({ id }) => `remote:${id}` === selectedId)}
      overview={{
        active: selectedId === null,
        label: t("applications.all"),
        onSelect: () => onSelect(null),
      }}
      onSelect={(machine) =>
        onSelect(machine ? `remote:${machine.id}` : "local")
      }
      onAdd={() => open("add-machine")}
      onManage={() => open("manage-machines")}
    />
  );
}
