import { useTranslation } from "react-i18next";
import type { ReviewAction } from "../../lib/taskReviewActions";
import { ThemedSelect } from "../ThemedSelect";

export function TaskReviewOperationSelect({
  value,
  options,
  standaloneCi,
  disabled,
  onChange,
}: {
  value: ReviewAction;
  options: ReviewAction[];
  standaloneCi: boolean;
  disabled: boolean;
  onChange: (action: ReviewAction) => void;
}) {
  const { t } = useTranslation();
  const label = t("tasks.reviewActions.operation");
  const translate = (action: ReviewAction) =>
    t(`tasks.reviewActions.${action}`);
  if (standaloneCi) {
    return (
      <dl className="space-y-1">
        <dt>{label}</dt>
        <dd>{translate(value)}</dd>
      </dl>
    );
  }
  return (
    <label className="block space-y-1">
      <span>{label}</span>
      <ThemedSelect
        aria-label={label}
        value={value}
        disabled={disabled}
        className="w-full"
        onChange={(event) => {
          const selected = options.find(
            (action) => action === event.target.value,
          );
          if (selected) onChange(selected);
        }}
      >
        {options.map((action) => (
          <option key={action} value={action}>
            {translate(action)}
          </option>
        ))}
      </ThemedSelect>
    </label>
  );
}
