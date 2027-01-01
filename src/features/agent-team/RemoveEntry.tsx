import { useState } from "react";
import { type Book } from "./model";
import { removalBlock, removeEntry } from "./removal";
import { workspace } from "./store";
import { useText } from "./text";

export function RemoveEntry({
  book,
  id,
  done,
}: {
  book: Book;
  id: string;
  done: () => void;
}) {
  const t = useText();
  const [confirm, ask] = useState(false);
  const room = book.rooms.some((r) => r.id === id);
  const blocked = removalBlock(book, id);
  if (!confirm)
    return (
      <div>
        <button
          type="button"
          className="at-link at-warn"
          onClick={() => ask(true)}
        >
          {t(room ? "deleteRoom" : "deleteAgent")}
        </button>
      </div>
    );
  return (
    <div className="at-stack">
      <p>{t(blocked ?? (room ? "removeRoomHint" : "removeAgentHint"))}</p>
      <div className="at-actions">
        <button
          type="button"
          className="app-button-secondary"
          onClick={() => ask(false)}
        >
          {t("cancel")}
        </button>
        {!blocked && (
          <button
            type="button"
            className="app-button-secondary at-warn"
            onClick={() =>
              void workspace
                .change((b) => removeEntry(b, id))
                .then(done)
                .catch(() => {})
            }
          >
            {t("confirmRemoval")}
          </button>
        )}
      </div>
    </div>
  );
}
