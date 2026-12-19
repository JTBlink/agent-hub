import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import {
  containsPeriod,
  daysEndingOn,
  reportPeriod,
  type CustomPeriod,
  type Period,
} from "./report";

const presets = [7, 30, 90] as const;

export function ContributionPeriod({
  anchor,
  value,
  onChange,
}: {
  anchor?: string;
  value: Period;
  onChange: (period: Period) => void;
}) {
  const { t, i18n } = useTranslation();
  const [draft, setDraft] = useState<CustomPeriod>();
  const bounds = anchor && reportPeriod(anchor);
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const custom = typeof value !== "number";
  const dates = custom
    ? (draft ?? value)
    : anchor && daysEndingOn(anchor, value);
  function edit(next: CustomPeriod) {
    if (!bounds || !containsPeriod(bounds, next)) {
      setDraft(next);
      return;
    }
    setDraft(undefined);
    onChange(next);
  }
  return (
    <>
      <SingleChoiceGroup
        label={t("contributions.range")}
        value={custom ? "custom" : String(value)}
        options={[
          ...presets.map((days) => ({
            value: String(days),
            label: t("contributions.days", { count: days }),
          })),
          {
            value: "custom",
            label: t("contributions.customPeriod"),
            disabled: !anchor,
          },
        ]}
        onChange={(id) => {
          setDraft(undefined);
          const preset = presets.find((days) => String(days) === id);
          if (preset) onChange(preset);
          else if (!custom && dates) onChange(dates);
        }}
      />
      {dates && bounds && (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <CalendarDays size={13} aria-hidden="true" />
            {custom ? (
              (["from", "to"] as const).map((field) => (
                <label key={field} className="flex items-center gap-1">
                  {t(
                    field === "from"
                      ? "contributions.startDate"
                      : "contributions.endDate",
                  )}
                  <input
                    className="app-input px-2 py-1 text-xs"
                    type="date"
                    min={bounds.from}
                    max={bounds.to}
                    value={dates[field]}
                    aria-invalid={!!draft}
                    onChange={(event) =>
                      edit({ ...dates, [field]: event.currentTarget.value })
                    }
                  />
                </label>
              ))
            ) : (
              <span>
                {dateFormat.format(Date.parse(dates.from))} –{" "}
                {dateFormat.format(Date.parse(dates.to))}
              </span>
            )}
            <span>UTC+8</span>
          </div>
          {custom && draft && (
            <span role="alert" className="text-danger">
              {t("contributions.invalidPeriod", bounds)}
            </span>
          )}
        </>
      )}
    </>
  );
}
