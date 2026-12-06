import { expect, it } from "vitest";
import { formatCompactCount } from "./formatCompactCount";

it("uses K/M/B count units across locales and promotes rounded values", () => {
  for (const locale of ["zh", "zh-TW", "en"]) {
    const integers = new Intl.NumberFormat(locale);
    expect(formatCompactCount(9_999, integers)).toBe("9,999");
    expect(formatCompactCount(10_000, integers)).toBe("10K");
    expect(formatCompactCount(48_213, integers)).toBe("48.2K");
    expect(formatCompactCount(999_950, integers)).toBe("1M");
    expect(formatCompactCount(87_748_889, integers)).toBe("87.7M");
    expect(formatCompactCount(999_950_000, integers)).toBe("1B");
    expect(formatCompactCount(29_235_842_074, integers)).toBe("29.2B");
  }
});
