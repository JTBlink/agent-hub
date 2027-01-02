import { useState, type RefObject } from "react";
import { getErrorMessage } from "../../lib/error";
import { dispatch, type Request } from "./dispatch";
import { keepDraft } from "./messages";
import type { useChatDraft } from "./useChatDraft";
import { useText } from "./text";

export function useChatDispatch(
  draft: ReturnType<typeof useChatDraft>,
  input: RefObject<HTMLTextAreaElement | null>,
  openTask: (id: string) => void,
) {
  const t = useText();
  const [outgoing, echo] = useState("");
  const [turn, rotate] = useState(() => crypto.randomUUID());
  const [pending, submitting] = useState(false);
  const [preview, show] = useState(false);
  const [error, report] = useState("");
  const {
    body,
    images,
    id,
    options,
    scope,
    select,
    setBody,
    setImages,
    transfer,
    handoff,
  } = draft;

  async function start(request: Request) {
    if (pending) return;
    submitting(true);
    report("");
    try {
      const result = await dispatch(request, t);
      select(result.thread);
      if (!handoff) {
        keepDraft(request.owner, undefined, id);
        keepDraft(request.owner, {
          thread: result.thread,
          scope,
          body,
          images,
          options,
        });
      }
    } catch (e) {
      report(getErrorMessage(e, t("failed")));
    } finally {
      submitting(false);
    }
  }

  async function send(request: Request) {
    if (pending) return;
    const { task, owner } = request;
    submitting(true);
    report("");
    let recorded = false;
    try {
      if (!task) {
        echo(request.body);
        show(false);
        setBody("");
      }
      const result = await dispatch(request, t, (key) => {
        recorded = true;
        setImages([]);
        if (!task) {
          echo("");
          select(key);
          if (!handoff) keepDraft(owner, undefined, id);
        }
      });
      rotate(crypto.randomUUID());
      setBody("");
      show(false);
      select(result.thread);
      transfer(undefined);
      if (result.task) openTask(result.task);
    } catch (e) {
      if (!task && !recorded) setBody(body);
      echo("");
      report(getErrorMessage(e, t("unknown")));
    } finally {
      submitting(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }
  return {
    turn,
    outgoing,
    pending,
    submitting,
    preview,
    show,
    error,
    report,
    start,
    send,
  };
}
