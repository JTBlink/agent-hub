import { useState } from "react";
import { useText } from "./text";
import { Page } from "./parts";
import type { Thread } from "./model";
export function HistoryList({
  threads,
  select,
  close,
  remove,
}: {
  threads: Thread[];
  select: (id: string) => void;
  close: () => void;
  remove: (id: string) => void;
}) {
  const t = useText();
  const [deleting, set] = useState("");
  return (
    <Page title={t("history")} back={close}>
      <div className="at-list">
        {threads.map((r) => (
          <div className="at-row" key={r.id}>
            <button className="at-fill" onClick={() => select(r.id)}>
              {r.title}
              <small>
                {new Date(r.created).toLocaleString()} · {r.messages.length}
              </small>
            </button>
            {deleting === r.id ? (
              <>
                <button onClick={() => set("")}>{t("cancel")}</button>
                <button className="at-warn" onClick={() => remove(r.id)}>
                  {t("deleteConfirm")}
                </button>
              </>
            ) : (
              <button onClick={() => set(r.id)}>{t("delete")}</button>
            )}
          </div>
        ))}
      </div>
      {!threads.length && <p>{t("noHistory")}</p>}
      <small>{t("historyHint")}</small>
    </Page>
  );
}
