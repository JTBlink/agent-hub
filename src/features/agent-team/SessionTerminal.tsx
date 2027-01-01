import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useState,
  type ComponentProps,
} from "react";
import { DEFAULT_HERDR_SESSION, remoteViewer } from "@app/herdr";
import { getErrorMessage } from "../../lib/error";
import { verifyViewer } from "./runtime";
import type { Connection, Delivery } from "./model";
import { useText } from "./text";
const TerminalPane = lazy(() =>
  import("../../components/terminal/TerminalPane").then(({ TerminalPane }) => ({
    default: TerminalPane,
  })),
);

function Viewer({ target }: { target: Connection }) {
  const t = useText();
  const [disconnected, exit] = useState(false);
  const local = "local" in target ? target.local : undefined;
  const attach = useCallback<
    NonNullable<ComponentProps<typeof TerminalPane>["createSession"]>
  >(
    (size, event) => {
      if (!("machine" in target)) throw new Error(t("changed"));
      return remoteViewer(
        DEFAULT_HERDR_SESSION,
        target.machine,
        target.pane,
        size,
        event,
      );
    },
    [target, t],
  );
  return (
    <Suspense fallback={<p>{t("loading")}</p>}>
      <TerminalPane
        active
        projectId={local?.project_id ?? ""}
        worktreePath={local?.path}
        herdrTarget={local?.target}
        createSession={local ? undefined : attach}
        onReady={(control) => control?.focus()}
        onExit={() => exit(true)}
      />
      {disconnected && <p role="alert">{t("disconnected")}</p>}
    </Suspense>
  );
}

// Mount a checked viewer only. Closing it detaches the client and leaves the Core process running.
export function SessionTerminal({ row }: { row: Delivery }) {
  const t = useText();
  const [checked, ready] = useState<Connection>();
  const [error, report] = useState("");
  useEffect(() => {
    let live = true;
    verifyViewer(row, t)
      .then((target) => {
        if (live) ready(target);
      })
      .catch((e) => {
        if (live) report(getErrorMessage(e, t("changed")));
      });
    return () => {
      live = false;
    };
  }, [row, t]);
  if (error) return <p role="alert">{error}</p>;
  return checked && checked === row.target ? (
    <Viewer target={checked} />
  ) : (
    <p>{t("loading")}</p>
  );
}
