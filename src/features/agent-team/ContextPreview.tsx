import { provider } from "./providers";
import { plan, type Request } from "./dispatch";
import { type Options } from "./model";
import { Check } from "./parts";
import { useText } from "./text";

export function ContextPreview({
  input,
  options,
  toggle,
  send,
  close,
}: {
  input: Request;
  options: Options;
  toggle: (v: Options) => void;
  send: () => void;
  close: () => void;
}) {
  const t = useText();
  let rows: ReturnType<typeof plan> = [];
  let failed = "";
  try {
    rows = plan(input, t);
  } catch (error) {
    failed = error instanceof Error ? error.message : t("failed");
  }
  return (
    <div className="at-stack">
      <h2>
        {t("context")} · {input.project.name}
      </h2>
      {input.room && input.people.length > 1 && <p>{t("groupCost")}</p>}
      {!!input.people.length && (
        <div className="at-line">
          {(Object.keys(options) as (keyof Options)[]).map((key) => (
            <Check
              key={key}
              value={options[key]}
              onChange={(value) => toggle({ ...options, [key]: value })}
            >
              {t(key === "project" ? "projectMemory" : key)}
            </Check>
          ))}
        </div>
      )}
      {rows.map(({ p, link, prompt, previous }) => (
        <details key={p.id} open={rows.length === 1}>
          <summary>
            {p.name} · {p.machine?.name ?? t("local")} ·{" "}
            {provider(p.tool).label} ·{" "}
            {previous || (input.native && input.thread)
              ? t("continue")
              : t("newChat")}
          </summary>
          <small>{link.path}</small>
          <pre>{prompt}</pre>
        </details>
      ))}
      {!!input.images?.length && input.people.some((p) => p.machine) && (
        <p className="at-warn">
          {t("remoteImageConfirm")
            .replace("{count}", String(input.images.length))
            .replace("{host}", () => input.people[0].machine?.name ?? "")}
        </p>
      )}
      {!input.people.length && <p>{t("noteOnly")}</p>}
      {failed && <p role="alert">{failed}</p>}
      <small>{t("contextHint")}</small>
      <div className="at-actions">
        <button className="app-button-secondary" onClick={close}>
          {t("back")}
        </button>
        <button
          className="app-button-primary"
          disabled={!!failed}
          onClick={send}
        >
          {input.people.length
            ? t("send") + " · " + input.people.length
            : t("save")}
        </button>
      </div>
    </div>
  );
}
