// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openUrl } from "@tauri-apps/plugin-opener";
import en from "../../../i18n/en.json";
import { CONTENT_REPOSITORY } from "../../../lib/distribution";
import {
  cancelGitPreview,
  previewGitInstall,
  type GitPreviewResult,
} from "../../../lib/tauri";

vi.mock("../../../lib/tauri", () => ({
  previewGitInstall: vi.fn(),
  cancelGitPreview: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));

const i18n = createInstance();
await i18n.init({ lng: "en", resources: { en: { translation: en } } });

const treeUrl = `https://github.com/${CONTENT_REPOSITORY}/tree/main`;
const onInstall = vi.fn();
const publishedCatalog: GitPreviewResult = {
  temp_dir: "<temp>/skills",
  skills: [
    {
      repo_path: "skills/productivity/agent-hub-cli",
      rel_path: "productivity/agent-hub-cli",
      name: "agent-hub-cli",
      description: "Manage the shared skill library.",
    },
    {
      repo_path: "skills/engineering/code-review",
      rel_path: "engineering/code-review",
      name: "code-review",
      description: "Review changes.",
    },
    {
      repo_path: "skills/engineering/nested/new-skill",
      rel_path: "engineering/nested/new-skill",
      name: "New Skill",
      description: "A newly published skill.",
    },
  ],
};
let host: HTMLDivElement;
let root: Root;
let RecommendedSkillsPanel: typeof import("../RecommendedSkillsPanel").RecommendedSkillsPanel;

beforeEach(async () => {
  vi.resetAllMocks();
  vi.resetModules();
  ({ RecommendedSkillsPanel } = await import("../RecommendedSkillsPanel"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const renderPanel = () =>
  act(async () => {
    root.render(
      <StrictMode>
        <I18nextProvider i18n={i18n}>
          <RecommendedSkillsPanel
            isInstalled={(skill) => skill.skill_id === "code-review"}
            installing={null}
            onInstall={onInstall}
          />
        </I18nextProvider>
      </StrictMode>,
    );
  });

it("shows bundled cards while the remote catalog is pending and reuses it when reopened", async () => {
  const now = vi.spyOn(Date, "now").mockReturnValue(0);
  let finish: (catalog: GitPreviewResult) => void = () => {};
  const pending = new Promise<GitPreviewResult>((resolve) => {
    finish = resolve;
  });
  vi.mocked(previewGitInstall)
    .mockReturnValueOnce(pending)
    .mockResolvedValue(publishedCatalog);

  await renderPanel();
  expect(host.textContent).toContain("code-review");
  expect(host.textContent).not.toContain("New Skill");
  expect(host.textContent).not.toContain(i18n.t("common.loading"));

  await act(async () => root.render(null));
  await renderPanel();
  expect(previewGitInstall).toHaveBeenCalledTimes(1);

  await act(async () => finish(publishedCatalog));
  expect(host.textContent).toContain("New Skill");

  await act(async () => root.render(null));
  await renderPanel();
  expect(host.textContent).toContain("New Skill");
  expect(previewGitInstall).toHaveBeenCalledTimes(1);

  now.mockReturnValue(5 * 60_000);
  await act(async () => root.render(null));
  await renderPanel();
  expect(previewGitInstall).toHaveBeenCalledTimes(2);
});

it("lists discovered skills except the CLI skill shipped with the app and uses repository locations for card actions", async () => {
  vi.mocked(previewGitInstall).mockResolvedValue(publishedCatalog);
  await renderPanel();

  expect(previewGitInstall).toHaveBeenCalledExactlyOnceWith(
    `${treeUrl}/skills`,
  );
  expect(cancelGitPreview).toHaveBeenCalledExactlyOnceWith("<temp>/skills");
  expect(
    [...host.querySelectorAll("h3")].map((heading) => heading.textContent),
  ).toEqual(["code-review", "New Skill"]);
  expect(host.textContent).toContain("A newly published skill.");

  const installButtons = host.querySelectorAll<HTMLButtonElement>(
    `button[title="${i18n.t("install.oneClickInstall")}"]`,
  );
  expect(installButtons).toHaveLength(1);
  await act(async () => installButtons[0].click());
  expect(onInstall).toHaveBeenCalledWith(
    expect.objectContaining({
      skill_id: "new-skill",
      source: CONTENT_REPOSITORY,
    }),
  );

  const sourceButtons = host.querySelectorAll<HTMLButtonElement>(
    `button[title="${i18n.t("install.viewOnGithub")}"]`,
  );
  await act(async () => sourceButtons[1].click());
  expect(openUrl).toHaveBeenCalledWith(
    `${treeUrl}/skills/engineering/nested/new-skill`,
  );
});

it("allows retrying a failed scan and distinguishes an empty repository", async () => {
  vi.mocked(previewGitInstall)
    .mockRejectedValueOnce(new Error("Network unavailable"))
    .mockResolvedValueOnce({ temp_dir: "<temp>/empty", skills: [] });

  await renderPanel();
  expect(host.textContent).toContain("Network unavailable");
  expect(host.textContent).toContain("code-review");

  await act(async () => root.render(null));
  await renderPanel();
  expect(previewGitInstall).toHaveBeenCalledTimes(1);

  const retry = host.querySelector("button");
  expect(retry?.textContent).toBe(i18n.t("common.retry"));
  await act(async () => retry?.click());

  expect(host.textContent).toContain(i18n.t("install.gitPreview.empty"));
  expect(cancelGitPreview).toHaveBeenCalledExactlyOnceWith("<temp>/empty");
});
