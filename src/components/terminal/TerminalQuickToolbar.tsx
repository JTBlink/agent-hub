import { useTerminalQuickToolbar } from "./useTerminalQuickToolbar";

export function TerminalQuickToolbar(
  props: Parameters<typeof useTerminalQuickToolbar>[0],
) {
  const toolbar = useTerminalQuickToolbar(props);
  return (
    <>
      {toolbar.render()}
      {toolbar.editor}
    </>
  );
}
