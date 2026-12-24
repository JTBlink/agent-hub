import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const css = readFileSync("src/styles/brand.css", "utf8");

function block(selector: string) {
  const start = css.indexOf(`${selector} {`);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, css.indexOf("\n  }", start));
}

function luminance(hex: string) {
  const [red, green, blue] = [1, 3, 5].map((index) => {
    const value = parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(left: string, right: string) {
  const [dark, light] = [luminance(left), luminance(right)].sort(
    (a, b) => a - b,
  );
  return (light + 0.05) / (dark + 0.05);
}

// PowerShell prints directories as default text on ANSI blue (ESC[44;1m).
it.each([".dark", ':root.dark[data-product-palette="navy"]'])(
  "keeps ANSI blue readable as text and as a background in %s",
  (selector) => {
    const styles = block(selector);
    const color = (token: string) => {
      const value = styles.match(new RegExp(`${token}: (#[\\da-f]{6});`))?.[1];
      expect(value, token).toBeDefined();
      return value!;
    };
    const blue = color("--terminal-blue");
    expect(contrast(blue, color("--color-text-primary"))).toBeGreaterThan(3);
    expect(contrast(blue, color("--color-bg"))).toBeGreaterThan(3);
  },
);
