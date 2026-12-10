import type { Session } from "./api";
import type { TraceDateRange, TraceRow } from "./model";

export const hoursOfDay = Array.from({ length: 24 }, (_, hour) => hour);
const hourMask = (1 << hoursOfDay.length) - 1;

export function summarizeActivityByHour(
  rows: readonly TraceRow[],
  { start, end }: TraceDateRange,
) {
  const sessionsByHour = hoursOfDay.map((): Session[] => []);
  let pending = false;
  for (const { session } of rows) {
    if (!session.hourly_activity) {
      pending = true;
      continue;
    }
    let activeHours = 0;
    for (const [day, mask] of session.hourly_activity) {
      if (day >= start && day <= end) activeHours |= mask;
    }
    // A session contributes once to each clock hour across the selected range.
    for (let bits = activeHours & hourMask; bits !== 0; bits &= bits - 1) {
      const hour = 31 - Math.clz32(bits & -bits);
      sessionsByHour[hour].push(session);
    }
  }
  const peakHour = hoursOfDay.reduce((best, hour) =>
    sessionsByHour[hour].length > sessionsByHour[best].length ? hour : best,
  );
  return { sessionsByHour, peakHour, pending };
}
