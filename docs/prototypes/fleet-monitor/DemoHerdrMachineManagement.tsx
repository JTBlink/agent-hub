import { I18nextProvider } from "react-i18next";
import { MachineManagerPanel } from "../../../src/features/herdr/remote/MachineManagerPanel";
import { useMachinePins } from "../../../src/features/herdr/remote/useMachinePins";
import type { Machine } from "../../../src/features/herdr/remote/api";
import {
  demoMachineI18n,
  demoRemoteMachines,
  demoSession,
  supportsDemoManagement,
} from "./machineDemo";

export function DemoHerdrMachineManagement({
  machines,
  addOnly = false,
  update,
  select,
  back,
}: {
  machines: Machine[];
  addOnly?: boolean;
  update: (machines: Machine[]) => void;
  select: (id: string) => void;
  back: () => void;
}) {
  const pins = useMachinePins(demoSession, supportsDemoManagement);
  const manager = (
    <I18nextProvider i18n={demoMachineI18n}>
      <MachineManagerPanel
        session={demoSession}
        machines={machines}
        localRunning
        startAdding={addOnly}
        pins={pins}
        renderTerminal={() => (
          <p className="p-3 text-xs text-muted">
            登录与更新在桌面应用的连接终端中执行。
          </p>
        )}
        onChange={update}
        onUse={({ id }) => select(id)}
        onBack={back}
        refresh={() => update(demoRemoteMachines())}
      />
    </I18nextProvider>
  );

  return addOnly ? (
    manager
  ) : (
    <aside
      className="fleet-machine-sidebar"
      id="herdr-machine-management"
      aria-label="Herdr 机器管理"
    >
      {manager}
    </aside>
  );
}
