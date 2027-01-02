import type { useChatDraft } from "./useChatDraft";
import type { Book } from "./model";
import { keepDraft, recallDraft } from "./messages";
import { useText } from "./text";
export function DisconnectedDraft({
  embedded,
  remote,
  book,
  draft,
  owner,
  finish,
  report,
}: {
  embedded: boolean;
  remote: boolean;
  book: Book;
  draft: ReturnType<typeof useChatDraft>;
  owner: string;
  finish: () => void;
  report: (message: string) => void;
}) {
  const t = useText();
  function newChat() {
    const { body, images, choice, scope, options, id } = draft;
    if (body || images.length) {
      if (recallDraft(owner, book, "")) return report(t("forkConflict"));
      keepDraft(owner, { thread: "", body, images, choice, scope, options });
      keepDraft(owner, undefined, id);
    }
    finish();
  }
  return (
    <div className="at-line">
      <small role="status">{t(remote ? "remoteEnded" : "disconnected")}</small>
      {!embedded && (
        <button type="button" className="at-link" onClick={newChat}>
          {t("newAfterClose")}
        </button>
      )}
    </div>
  );
}
