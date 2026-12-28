import { selectReleaseVersion } from "./select-release-version.mjs";

export function planRelease({ current, tags, latestPublished, changed }) {
  const plan = selectReleaseVersion({ current, tags });
  if (!plan.latestTag) throw new Error("Missing stable release baseline");
  if (!latestPublished) {
    if (plan.latestTag !== "v" + current)
      throw new Error("Resolve unpublished tag before bumping");
    return { ...plan, tag: plan.latestTag, version: current, action: "retry" };
  }
  if (plan.reason === "prepared") return { ...plan, action: "resume" };
  if (plan.latestTag !== "v" + current)
    throw new Error("VERSION trails latest release");
  return { ...plan, action: changed ? "prepare" : "skip" };
}

export function updateChangelog({ source, version, date, subjects }) {
  const heading = "## [" + version + "]";
  if (source.includes(heading)) throw new Error("Duplicate release section");
  const sections = [...source.matchAll(/^## \[Unreleased\][ \t]*$/gm)];
  if (sections.length !== 1) throw new Error("Expected one Unreleased section");
  const start = sections[0].index + sections[0][0].length;
  const tail = source.slice(start);
  const next = tail.search(/^## /m);
  const notes = (next < 0 ? tail : tail.slice(0, next)).trim();
  const history = next < 0 ? "" : tail.slice(next);
  const fallback = [...new Set(subjects.map((s) => s.trim()).filter(Boolean))]
    .map((s) => "- " + s.replace(/[<>]/g, (c) => (c === "<" ? "&lt;" : "&gt;")))
    .join("\n");
  if (!notes && !fallback) throw new Error("Missing release notes");
  return (
    source.slice(0, start) +
    "\n\n" +
    heading +
    " - " +
    date +
    "\n\n" +
    (notes || fallback) +
    "\n\n" +
    history
  );
}
