import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  FlaskConical,
  Plus,
  Trash2,
  Monitor,
} from "lucide-react";
import { ThemedSelect } from "../../components/ThemedSelect";
import {
  bindingKey,
  blankStep,
  executable,
  kinds,
  type Kind,
  type Step,
  type PlanIssue,
  type Plan,
  type Inventory,
  type Placement,
} from "./engine";
import { discardStep, insertStep, targetLabel } from "./definitions";

import { icons } from "./icons";
import { Graph } from "./Graph";
type Props = {
  membersEnabled?: boolean;
  plan: Plan;
  change: (plan: Plan) => void;
  inventory: Inventory;
  inspect: (id: string) => void;
};
function Locations({
  membersEnabled,
  inventory,
  step,
  patch,
  inspect,
}: Omit<Props, "change"> & {
  step: Step;
  patch: (fields: Partial<Step>) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const [filter, choose] = useState("");
  const targets = inventory.targets.filter(
    (b) =>
      (step.kind === "agent" ? "member" in b : "task" in b) &&
      (!filter || b.machine === filter),
  );
  const selected = step.targets.map(bindingKey);
  const unlisted = step.targets.filter(
    (b) => !targets.some((c) => bindingKey(b) === bindingKey(c)),
  );
  return (
    <>
      <label>
        {t("placement")}
        <ThemedSelect
          value={step.placement}
          aria-label={t("placement")}
          className="app-input"
          onChange={(e) =>
            patch({
              placement: e.target.value as Placement,
              targets:
                e.target.value === "fixed"
                  ? step.targets.slice(0, 1)
                  : step.targets,
            })
          }
        >
          {["fixed", "inherit", "upstream", "auto"].map((id) => (
            <option key={id} value={id}>
              {t(id)}
            </option>
          ))}
        </ThemedSelect>
      </label>
      <p className="wf-muted">{t(step.placement + "Hint")}</p>
      <label>
        {t("machineFilter")}
        <ThemedSelect
          value={filter}
          aria-label={t("machineFilter")}
          className="app-input"
          onChange={(e) => {
            choose(e.target.value);
            if (e.target.value) inspect(e.target.value);
          }}
        >
          <option value="">{t("all")}</option>
          {inventory.machines.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
              {!m.online ? " · " + t("offline") : ""}
            </option>
          ))}
        </ThemedSelect>
      </label>
      <strong>{t(step.kind === "agent" ? "members" : "tasks")}</strong>
      <div className="wf-targets">
        {[...unlisted, ...targets].map((b) => {
          const key = bindingKey(b);
          const enabled = selected.includes(key);
          const label = targetLabel(b, t);
          return (
            <label key={key} className="wf-option" title={label}>
              <input
                type="checkbox"
                checked={enabled}
                onChange={() =>
                  patch({
                    targets: enabled
                      ? step.targets.filter((x) => bindingKey(x) !== key)
                      : step.placement === "fixed"
                        ? [b]
                        : [...step.targets, b],
                  })
                }
              />
              <span>
                <b>{b.name}</b> · {b.host}
                <small>
                  {"member" in b
                    ? [
                        b.projectName,
                        b.tool,
                        b.native ? t("native") : t("terminal"),
                      ].join(" · ")
                    : t("revision") + " " + b.revision}
                </small>
                {!inventory.targets.some((x) => bindingKey(x) === key) && (
                  <small>{t("unavailable")}</small>
                )}
              </span>
            </label>
          );
        })}
        {!targets.length && (
          <p>
            {t(
              step.kind === "agent"
                ? membersEnabled
                  ? "emptyAgents"
                  : "noMembers"
                : "emptyTasks",
            )}
          </p>
        )}
      </div>
      {step.kind === "agent" && (
        <label className="wf-option">
          <input
            type="checkbox"
            checked={!!step.resume}
            disabled={
              !step.resume &&
              step.targets.some((b) => "member" in b && b.native)
            }
            onChange={(e) => patch({ resume: e.target.checked })}
          />
          {t("resume")}
        </label>
      )}
    </>
  );
}
export function Editor({
  plan,
  change,
  inventory,
  inspect,
  membersEnabled,
  selected,
  problem,
  locationRequest,
  rehearse,
  pick,
  scale,
  zoom,
}: Props & {
  selected?: string;
  problem?: string;
  locationRequest: number;
  rehearse: (id: string) => void;
  pick: (id: string) => void;
  scale: number;
  zoom: (scale: number) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const s = plan.steps.find((x) => x.id === selected) ?? plan.steps[0];
  const index = plan.steps.indexOf(s);
  const later = plan.steps.slice(index + 1);
  function patch(fields: Partial<Step>) {
    change({
      ...plan,
      steps: plan.steps.map((n) => (n === s ? { ...s, ...fields } : n)),
    });
  }
  function add(kind: Kind) {
    const node = blankStep(kind, t(kind));
    change(insertStep(plan, index, node, t("negativeExit")));
    pick(node.id);
  }
  function move(by: number) {
    const steps = plan.steps.slice();
    steps.splice(index, 1);
    steps.splice(index + by, 0, s);
    change({ ...plan, steps });
  }
  return (
    <div className="wf-editor">
      <div className="wf-board">
        <div className="wf-palette">
          <Plus size={14} />
          {kinds
            .filter((k) => k !== "agent" || membersEnabled)
            .map((k) => {
              const Icon = icons[k];
              return (
                <button
                  key={k}
                  className="app-button-ghost"
                  title={t("add") + t(k)}
                  disabled={
                    plan.steps.length + (k === "condition" ? 2 : 1) > 100
                  }
                  onClick={() => add(k)}
                >
                  <Icon size={15} />
                  {t(k)}
                </button>
              );
            })}
        </div>
        <Graph
          scale={scale}
          zoom={zoom}
          plan={plan}
          problem={problem}
          locationRequest={locationRequest}
          selected={s?.id}
          pick={pick}
        />
      </div>
      <aside className="wf-inspector">
        <label>
          {t("name")}
          <input
            className="app-input"
            value={plan.name}
            maxLength={120}
            onChange={(e) => change({ ...plan, name: e.target.value })}
          />
        </label>
        <label>
          <span>
            <Monitor size={14} /> {t("defaultHost")}
          </span>
          <ThemedSelect
            className="app-input"
            aria-label={t("defaultHost")}
            value={plan.machine}
            onChange={(e) => change({ ...plan, machine: e.target.value })}
          >
            {!inventory.machines.some((m) => m.id === plan.machine) && (
              <option value={plan.machine}>{t("unavailable")}</option>
            )}
            {inventory.machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </ThemedSelect>
        </label>
        {s && (
          <>
            <div className="wf-actions wf-rule">
              <strong className="wf-fill">
                {t(s.kind)} · {index + 1}
              </strong>
              <button
                className="app-button-ghost"
                title={t("up")}
                disabled={!index}
                onClick={() => move(-1)}
              >
                <ArrowUp size={15} />
              </button>
              <button
                className="app-button-ghost"
                title={t("down")}
                disabled={!later.length}
                onClick={() => move(1)}
              >
                <ArrowDown size={15} />
              </button>
              <button
                className="app-button-ghost"
                title={t("remove")}
                onClick={() => change(discardStep(plan, s.id))}
              >
                <Trash2 size={15} />
              </button>
            </div>
            <button
              className="app-button-secondary wf-rehearse"
              disabled={!s.name.trim()}
              title={t("rehearseHint")}
              onClick={() => rehearse(s.id)}
            >
              <FlaskConical size={14} />
              {t("rehearse")}
            </button>
            <label>
              {t("stepName")}
              <input
                className="app-input"
                value={s.name}
                maxLength={120}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <label>
              {t(s.kind + "Body")}
              <textarea
                className="app-input"
                value={s.body}
                maxLength={16000}
                onChange={(e) => patch({ body: e.target.value })}
              />
            </label>
            {executable(s) && (
              <Locations
                membersEnabled={membersEnabled}
                key={s.id}
                step={s}
                plan={plan}
                inventory={inventory}
                patch={patch}
                inspect={inspect}
              />
            )}
            {s.kind !== "output" &&
              (s.kind === "condition"
                ? (["next", "otherwise"] as const)
                : (["next"] as const)
              ).map((field) => {
                const label = t(
                  s.kind === "condition"
                    ? field === "next"
                      ? "ifYes"
                      : "ifNo"
                    : "then",
                );
                return (
                  <label key={field}>
                    {label}
                    <ThemedSelect
                      className="app-input"
                      aria-label={label}
                      value={s[field] ?? ""}
                      onChange={(e) =>
                        patch({ [field]: e.target.value || undefined })
                      }
                    >
                      <option value="">{t("sequential")}</option>
                      {later.map((n) => (
                        <option key={n.id} value={n.id}>
                          {plan.steps.indexOf(n) + 1} · {n.name}
                        </option>
                      ))}
                    </ThemedSelect>
                  </label>
                );
              })}
          </>
        )}
      </aside>
    </div>
  );
}

export function PlanWarning({
  problem,
  plan,
  pick,
}: {
  problem: PlanIssue;
  plan: Plan;
  pick: (id: string) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const invalid = problem.step;
  return (
    <div className="wf-warning" role="status">
      {invalid && (
        <button
          className="app-button-ghost wf-locate"
          onClick={() => pick(invalid.id)}
        >
          {t("locateStep", { index: plan.steps.indexOf(invalid) + 1 })} ·{" "}
          {invalid.name || t(invalid.kind)}
        </button>
      )}
      {t(problem.reason ?? problem.code)}
    </div>
  );
}
