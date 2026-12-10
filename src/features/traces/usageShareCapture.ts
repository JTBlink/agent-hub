import { previewApi } from "../preview/api";
import { copyScreenshot } from "../preview/shared/copyScreenshot";

export const usageShareDays = 30;

export function snapshotUsagePage(page: HTMLElement) {
  const document = page.ownerDocument;
  const bounds = page.getBoundingClientRect();
  const clone = page.cloneNode(true) as HTMLElement;
  clone
    .querySelectorAll("[data-usage-hour-details]")
    .forEach((details) => details.remove());
  const root = document.documentElement.cloneNode(false) as HTMLElement;
  const body = document.body.cloneNode(false) as HTMLElement;

  const css = (rules: CSSRuleList): string =>
    Array.from(rules, (rule) => {
      // The usage page uses system fonts. Bundled faces include multi-MiB terminal assets.
      if (rule.type === CSSRule.FONT_FACE_RULE) return "";
      // Resolve window media queries against the live window before cropping it.
      if (rule instanceof CSSMediaRule)
        return matchMedia(rule.conditionText).matches ? css(rule.cssRules) : "";
      return rule.cssText;
    }).join("\n");
  const styles = Array.from(document.styleSheets, (sheet) =>
    css(sheet.cssRules),
  );
  const head = document.createElement("head");
  const encoding = document.createElement("meta");
  encoding.setAttribute("charset", "utf-8");
  const meta = document.createElement("meta");
  meta.httpEquiv = "Content-Security-Policy";
  meta.content =
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";
  const style = document.createElement("style");
  style.textContent = `${styles.join("\n")}
    html, body { width: 100%; height: auto; overflow: visible; }
    body { margin: 0; }
    [data-usage-share-expand] { max-height: none !important; }
  `;
  head.append(encoding, meta, style);
  body.append(clone);
  root.append(head, body);

  return {
    html: `<!doctype html>${root.outerHTML}`,
    width: Math.min(3840, Math.max(240, Math.ceil(bounds.width))),
    height: Math.min(2160, Math.max(200, Math.ceil(bounds.height))),
  };
}

export async function copyUsagePage({
  html,
  width,
  height,
}: ReturnType<typeof snapshotUsagePage>) {
  // The static snapshot needs no persistent browser profile or login state.
  const image = await previewApi.captureRendered(
    html,
    width,
    height,
    "guest",
    true,
  );
  await copyScreenshot(image);
}
