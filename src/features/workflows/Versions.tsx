import { Layers3, Play } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Flow, Plan } from "./engine";

export function Versions({
  current,
  btn,
  restore,
  demo,
  launch,
  pending,
}: {
  current: Flow;
  btn: (
    key: string,
    icon: React.ReactNode,
    fn: () => void,
    disabled?: boolean,
    primary?: boolean,
  ) => React.ReactNode;
  restore: (plan: Plan) => void;
  demo?: boolean;
  launch: (version: number) => void;
  pending: boolean;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  return (
    <div className="wf-scroller">
      <div className="wf-journal">
        <p>{t("versionHint")}</p>
        {current.versions
          .map((v, index) => (
            <div key={index} className="wf-event">
              <Layers3 size={16} />
              <div className="wf-fill">
                <strong>
                  v{index + 1} · {v.plan.name}
                </strong>
                <small>{new Date(v.at).toLocaleString()}</small>
                {v.plan.steps.map((s) => (
                  <p key={s.id}>
                    {s.name}{" "}
                    {s.targets.map((b) => b.host + " · " + b.name).join(", ")}
                  </p>
                ))}
              </div>
              <div className="wf-actions">
                {btn("restore", null, () => restore(v.plan))}
                {btn(
                  demo ? "tryVersion" : "start",
                  <Play size={14} />,
                  () => launch(index + 1),
                  pending,
                  true,
                )}
              </div>
            </div>
          ))
          .reverse()}
      </div>
    </div>
  );
}
