import { useCallback, type ComponentProps } from "react";
import { TerminalPane } from "../../../components/terminal/TerminalPane";
import { machineTerminal, type Interactive } from "./api";
import { MachineManagerPanel } from "./MachineManagerPanel";

function MachineConnectionTerminal({
  session,
  action,
  refresh,
}: {
  session: string;
  action: Interactive;
  refresh: () => void;
}) {
  const createSession = useCallback<
    NonNullable<ComponentProps<typeof TerminalPane>["createSession"]>
  >(
    (size, onEvent) => machineTerminal(session, action, size, onEvent),
    [session, action],
  );
  return (
    <TerminalPane
      projectId=""
      createSession={createSession}
      active
      onReady={() => {}}
      onExit={refresh}
    />
  );
}

export function MachineManager(
  props: Omit<ComponentProps<typeof MachineManagerPanel>, "renderTerminal">,
) {
  return (
    <MachineManagerPanel
      {...props}
      renderTerminal={(action) => (
        <MachineConnectionTerminal
          session={props.session}
          action={action}
          refresh={props.refresh}
        />
      )}
    />
  );
}
