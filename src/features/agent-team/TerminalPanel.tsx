import { SegmentedTabPanel } from "../../components/SegmentedTabs";
import { SessionTerminal } from "./SessionTerminal";
import {
  validBinding,
  type Delivery,
  type Profile,
  type ProjectRef,
} from "./model";
import { useText } from "./text";
import { provider } from "./providers";
export function TerminalPanel({
  chat,
  terminal,
  delivery,
  selected,
  error,
  project,
  settings,
  pending,
  start,
}: {
  chat?: () => void;
  terminal: boolean;
  delivery?: Delivery;
  selected: Profile;
  error: string;
  project?: ProjectRef;
  settings: () => void;
  pending: boolean;
  start: () => Promise<void>;
}) {
  const t = useText();
  return (
    <SegmentedTabPanel
      id="at-chat"
      tab="terminal"
      active={terminal}
      className={terminal ? "at-terminal" : "hidden"}
    >
      {terminal &&
        (delivery?.target && delivery.state === "sent" ? (
          <SessionTerminal key={delivery.id} row={delivery} />
        ) : (
          <div className="at-intro">
            <h2>
              {selected.name} · {selected.machine?.name ?? t("local")} ·{" "}
              {provider(selected.tool).label}
            </h2>
            {chat && (
              <button type="button" className="at-link" onClick={chat}>
                {t("native")}
              </button>
            )}
            {error && <p role="alert">{error}</p>}
            {delivery?.warning && <p role="alert">{delivery.warning}</p>}
            {!project || !validBinding(selected, project) ? (
              <p>
                {t("notLinked")}{" "}
                <button className="at-link" onClick={settings}>
                  {t("settings")}
                </button>
              </p>
            ) : delivery &&
              (delivery.state === "unknown" || delivery.state === "sending") ? (
              <p>{t("previousContext")}</p>
            ) : (
              <>
                <p>{t("startHint")}</p>
                <button
                  className="app-button-primary"
                  disabled={pending}
                  onClick={() => void start()}
                >
                  {t("startTerminal")}
                </button>
              </>
            )}
          </div>
        ))}
    </SegmentedTabPanel>
  );
}
