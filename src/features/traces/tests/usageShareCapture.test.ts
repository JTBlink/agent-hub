// @vitest-environment jsdom
import { expect, it } from "vitest";
import { snapshotUsagePage } from "../usageShareCapture";

it("keeps a shareable usage snapshot when the app embeds large terminal fonts", () => {
  const rendererLimit = 4 * 1024 * 1024;
  const style = document.createElement("style");
  const data = "A".repeat(rendererLimit);
  const face = `@font-face { font-family: "AgentHub Terminal"; src: url(data:font/woff2;base64,${data}); }`;
  style.textContent = `${face} main { color: rebeccapurple; }`;
  const page = document.createElement("main");
  page.innerHTML =
    "<h1>Usage statistics</h1><div data-usage-hour-details>Expanded hourly sessions</div><footer>Highest-token sessions</footer>";
  document.head.append(style);
  document.body.append(page);

  try {
    // jsdom discards the src descriptor, which the desktop CSSOM serializes.
    Object.defineProperty(style.sheet!.cssRules[0], "cssText", { value: face });
    const snapshot = snapshotUsagePage(page);
    expect(new TextEncoder().encode(snapshot.html).byteLength).toBeLessThan(
      rendererLimit,
    );
    const captured = new DOMParser().parseFromString(
      snapshot.html,
      "text/html",
    );
    expect(captured.querySelector("style")?.textContent).toContain(
      "rebeccapurple",
    );
    expect(captured.querySelector("h1")?.textContent).toBe("Usage statistics");
    expect(captured.querySelector("[data-usage-hour-details]")).toBeNull();
    expect(page.querySelector("[data-usage-hour-details]")).not.toBeNull();
    expect(captured.querySelector("footer")?.textContent).toBe(
      "Highest-token sessions",
    );
  } finally {
    style.remove();
    page.remove();
  }
});
