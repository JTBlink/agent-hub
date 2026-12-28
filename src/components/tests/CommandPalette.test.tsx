// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { createInstance } from "i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import zh from "../../i18n/zh.json";
import en from "../../i18n/en.json";
import zhTW from "../../i18n/zh-TW.json";
import { makeProject } from "../../../tests/fixtures/workspace";
import { makeSkillGroup } from "../../../tests/fixtures/skillGroup";
import { makeSkill } from "../../../tests/fixtures/managedSkill";
import {
  WorkspaceFilesContext,
  type ActiveCheckout,
} from "../../hooks/useWorkspaceFiles";
import { CommandPalette } from "../CommandPalette";
import { previewApi, type PreviewDocument } from "../../features/preview/api";
import { queuePreviewDocument } from "../../features/preview/shared/openRequests";

vi.mock("../../features/preview/api", () => ({
  previewApi: {
    openDocument: vi.fn(),
    openProject: vi.fn(),
    closeDocument: vi.fn(),
  },
}));
vi.mock("../../features/preview/shared/openRequests", () => ({
  queuePreviewDocument: vi.fn(),
}));

const app = vi.hoisted(() => ({
  projects: [] as ReturnType<typeof makeProject>[],
  skillGroups: [] as ReturnType<typeof makeSkillGroup>[],
  managedSkills: [] as ReturnType<typeof makeSkill>[],
  viewedSkillGroup: null,
  setViewedSkillGroupId: vi.fn(),
  openSkillDetailById: vi.fn(),
}));
vi.mock("../../context/AppContext", () => ({ useApp: () => app }));
const i18n = createInstance();
await i18n.init({
  lng: "zh",
  resources: {
    zh: { translation: zh },
    en: { translation: en },
    "zh-TW": { translation: zhTW },
  },
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n) }),
}));

const copy = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: copy }));
vi.mock("@tauri-apps/api/menu", () => ({
  Menu: {
    new: async ({ items }: { items: { action: () => void }[] }) => ({
      popup: async () => items[0].action(),
      close: async () => {},
    }),
  },
}));

let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.clearAllMocks();
  localStorage.removeItem("agent-hub:standard:recent-remote-projects");
  localStorage.removeItem("agent-hub:standard:command-palette-history");
  vi.mocked(previewApi.closeDocument).mockResolvedValue();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  await i18n.changeLanguage("zh");
  app.projects = [
    { ...makeProject(), id: "first", name: "Shared Z", sort_order: 0 },
    { ...makeProject(), id: "second", name: "Shared A", sort_order: 1 },
  ];
  app.skillGroups = [makeSkillGroup("group", "Shared group")];
  app.managedSkills = [{ ...makeSkill(1), name: "shared-skill" }];
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Shell() {
  const [open, setOpen] = useState(true);
  return (
    <>
      <CommandPalette open={open} onOpenChange={setOpen} />
      <LocationOutput />
    </>
  );
}
function LocationOutput() {
  const { pathname, hash } = useLocation();
  return (
    <output>
      {pathname}
      {hash}
    </output>
  );
}
async function render(checkout?: ActiveCheckout) {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/tasks"]}>
        <WorkspaceFilesContext.Provider
          value={{
            files: {},
            checkout,
            setCheckout: vi.fn(),
            setFiles: vi.fn(),
          }}
        >
          <Shell />
        </WorkspaceFilesContext.Provider>
      </MemoryRouter>,
    ),
  );
}
function options() {
  return [...container.querySelectorAll<HTMLElement>('[role="option"]')];
}
async function key(key: string) {
  await act(async () =>
    container
      .querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true })),
  );
}
async function query(value: string) {
  const input = container.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it.each(["zh", "en", "zh-TW"])(
  "lists projects first in sidebar order in %s",
  async (language) => {
    await i18n.changeLanguage(language);
    await render();
    const headings = [
      ...container.querySelectorAll('[role="listbox"] > div > div:first-child'),
    ].map((item) => item.textContent);
    expect(headings).toEqual([
      `${i18n.t("commandPalette.projects")} · 2`,
      `${i18n.t("commandPalette.skillGroups")} · 1`,
      `${i18n.t("commandPalette.skills")} · 1`,
      `${i18n.t("commandPalette.actions")} · 9`,
    ]);
    expect(
      options()
        .slice(0, 4)
        .map((item) => item.textContent),
    ).toEqual([
      "Shared Z<workspace>/demo",
      "Shared A<workspace>/demo",
      "Shared group0 skills",
      "shared-skillDescription 1",
    ]);
    expect(options()[0].getAttribute("aria-selected")).toBe("true");
  },
);

it("opens application execution records from the command palette", async () => {
  await render();
  await query(i18n.t("applications.openExecutions"));
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe(
    "/application-executions",
  );
});

it("opens the first project on Enter", async () => {
  await render();
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe("/project/first");
  expect(app.openSkillDetailById).not.toHaveBeenCalled();
});

it("keeps arrow selection and execution aligned across the project/group boundary", async () => {
  await render();
  await key("ArrowDown");
  await key("ArrowDown");
  expect(options()[2].getAttribute("aria-selected")).toBe("true");
  await key("Enter");
  expect(app.setViewedSkillGroupId).toHaveBeenCalledWith("group");
  expect(app.openSkillDetailById).not.toHaveBeenCalled();
  expect(container.querySelector("output")?.textContent).toBe("/my-skills");
});

it("keeps matching projects first and resets search selection to the first result", async () => {
  await render();
  await key("ArrowDown");
  await query("shared");
  expect(options()).toHaveLength(4);
  expect(options()[0].textContent).toContain("Shared Z");
  expect(options()[0].getAttribute("aria-selected")).toBe("true");
  await query("Shared A");
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe(
    "/project/second",
  );
});

it("skips empty project/group sections while keeping skill navigation functional", async () => {
  app.projects = [];
  app.skillGroups = [];
  await render();
  expect(options()[0].textContent).toContain("shared-skill");
  await key("Enter");
  expect(app.openSkillDetailById).toHaveBeenCalledWith("skill-1");
  expect(container.querySelector("output")?.textContent).toBe("/my-skills");
});

const externalDocument: PreviewDocument = {
  id: "external-guide",
  path: "/tmp/external/guide.md",
  title: "guide.md",
  kind: "markdown",
  content: "# External guide",
  revision: "revision",
};

it.each(["/tmp/external/guide.md", "~/notes/guide.md"])(
  "opens the explicitly submitted external path %s on Enter",
  async (path) => {
    vi.mocked(previewApi.openDocument).mockResolvedValue(externalDocument);
    await render();
    await query(path);
    expect(previewApi.openDocument).not.toHaveBeenCalled();
    expect(options()[0].textContent).toContain(path);
    await key("Enter");
    expect(previewApi.openDocument).toHaveBeenCalledWith(path);
    expect(queuePreviewDocument).toHaveBeenCalledWith(externalDocument);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
  },
);

it("opens an explicit hidden relative path in the active checkout", async () => {
  vi.mocked(previewApi.openProject).mockResolvedValue(externalDocument);
  const path = ".agents/skills/example/references/guide.md";
  await render({ projectId: "first", worktreePath: "/workspace/topic" });
  await query(path);
  expect(previewApi.openProject).not.toHaveBeenCalled();
  expect(options()[0].textContent).toContain(path);
  await key("Enter");
  expect(previewApi.openProject).toHaveBeenCalledWith(
    "first",
    "/workspace/topic",
    path,
  );
  expect(previewApi.openDocument).not.toHaveBeenCalled();
  expect(queuePreviewDocument).toHaveBeenCalledWith(externalDocument);
});

it("keeps a failed file path and error visible and allows click to retry", async () => {
  vi.mocked(previewApi.openDocument).mockRejectedValueOnce({
    kind: "io",
    message: "File not found",
  });
  await render();
  await query(externalDocument.path!);
  await key("Enter");
  expect(container.querySelector("input")?.value).toBe(externalDocument.path);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "File not found",
  );
  expect(queuePreviewDocument).not.toHaveBeenCalled();
  vi.mocked(previewApi.openDocument).mockResolvedValueOnce(externalDocument);
  await act(async () => options()[0].click());
  expect(queuePreviewDocument).toHaveBeenCalledWith(externalDocument);
});

it.each(["change path", "close"])(
  "discards a late file response after %s and prevents duplicate submissions",
  async (action) => {
    let resolve!: (value: PreviewDocument) => void;
    vi.mocked(previewApi.openDocument).mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    await render();
    await query(externalDocument.path!);
    await key("Enter");
    await key("Enter");
    expect(previewApi.openDocument).toHaveBeenCalledTimes(1);
    if (action === "close") await key("Escape");
    else await query("shared");
    await act(async () => resolve(externalDocument));
    expect(queuePreviewDocument).not.toHaveBeenCalled();
    expect(previewApi.closeDocument).toHaveBeenCalledWith(externalDocument.id);
  },
);

it("keeps feature configuration out of ordinary command searches", async () => {
  await render();
  expect(options().map((option) => option.textContent)).not.toContain(
    `${zh.featureSettings.title}agent-hub://flags`,
  );
  await query(zh.featureSettings.title);
  expect(options()).toHaveLength(0);
});

it.each(["agent-hub://", "agent-hub://flags"])(
  "opens feature settings from the internal address %s",
  async (address) => {
    await render();
    await query(address);
    expect(options().map((option) => option.textContent)).toEqual([
      `${zh.featureSettings.title}agent-hub://flags`,
    ]);
    await key("Enter");
    expect(container.querySelector("output")?.textContent).toBe("/flags");
  },
);

it("rejects internal flag addresses with extra path or command parameters", async () => {
  await render();
  await query("agent-hub://flags?command=example");
  expect(options()).toHaveLength(0);
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe("/tasks");
});

async function reopenPalette() {
  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", metaKey: true }),
    ),
  );
}
async function openHistory() {
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>("#command-palette-tab-history")!
      .click(),
  );
}

it("filters and reopens recently opened items with the keyboard", async () => {
  await render();
  await key("Enter");
  await reopenPalette();
  await query("shared-skill");
  await key("Enter");
  await reopenPalette();
  await openHistory();
  expect(options().map((item) => item.textContent)).toEqual([
    "shared-skillDescription 1",
    "Shared Z<workspace>/demo",
  ]);
  await query("Shared Z");
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe("/project/first");
  await reopenPalette();
  await openHistory();
  expect(options().map((item) => item.textContent)).toEqual([
    "Shared Z<workspace>/demo",
    "shared-skillDescription 1",
  ]);
});

it("remembers opened files and internal pages and reopens both from history", async () => {
  vi.mocked(previewApi.openDocument).mockResolvedValue(externalDocument);
  await render();
  await query(externalDocument.path!);
  await key("Enter");
  await reopenPalette();
  await query("agent-hub://");
  await key("Enter");
  await reopenPalette();
  await openHistory();
  expect(options().map((item) => item.textContent)).toEqual([
    `${zh.featureSettings.title}agent-hub://flags`,
    `${zh.commandPalette.openFile}${externalDocument.path}`,
  ]);
  await query("agent-hub://flags?command=example");
  expect(options()).toHaveLength(0);
  await query("agent-hub://");
  expect(options()).toHaveLength(1);
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe("/flags");
  await reopenPalette();
  await query(zh.featureSettings.title);
  expect(options()).toHaveLength(0);
  await openHistory();
  await query("guide.md");
  await key("Enter");
  expect(previewApi.openDocument).toHaveBeenCalledTimes(2);
  expect(previewApi.openDocument).toHaveBeenLastCalledWith(
    externalDocument.path,
  );
});

it("copies the remote path without navigating and reopens the machine instead of a local project", async () => {
  const { rememberRemoteProject } =
    await import("../../lib/recentRemoteProjects");
  const url = "/herdr/remote/default/peer?machine=build-mac&space=sp1";
  rememberRemoteProject({
    url,
    name: "Shared Z · build-mac",
    path: "/Users/remote/project with spaces",
  });
  await render();
  await query("build-mac");
  expect(options()).toHaveLength(1);
  const before = container.querySelector("output")?.textContent;
  await act(async () => {
    options()[0].dispatchEvent(
      new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
  });
  expect(copy).toHaveBeenCalledWith("/Users/remote/project with spaces");
  expect(container.querySelector("output")?.textContent).toBe(before);
  await key("Enter");
  expect(container.querySelector("output")?.textContent).toBe(
    "/herdr/remote/default/peer",
  );
});
