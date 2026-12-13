// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  getGlobalLocalSkills,
  getGlobalSkillMentions,
  getProjectSkillMentions,
  getProjectSkills,
} from "../../lib/tauri";
import { useAgentSidebarSkills } from "../useAgentSidebarSkills";

vi.mock("../../lib/tauri", () => ({
  getGlobalLocalSkills: vi.fn(),
  getGlobalSkillMentions: vi.fn(),
  getProjectSkillMentions: vi.fn(),
  getProjectSkills: vi.fn(),
}));

let root: Root;
let host: HTMLDivElement;
const result = () => JSON.parse(host.textContent ?? "null") as unknown;

function Probe(props: {
  lookup?: number;
  agent?: string;
  projectId?: string;
  worktreePath?: string;
}) {
  const state = useAgentSidebarSkills(
    props.lookup,
    props.agent,
    props.projectId,
    props.worktreePath,
  );
  return <>{JSON.stringify(state)}</>;
}

const mention = (name: string) => ({
  name,
  dir_name: name,
  description: null,
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getGlobalSkillMentions).mockReset();
  vi.mocked(getProjectSkillMentions).mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("reads frontmatter mentions once per picker instead of the full skill scans", async () => {
  vi.mocked(getProjectSkillMentions).mockResolvedValue([mention("project")]);
  vi.mocked(getGlobalSkillMentions).mockResolvedValue([mention("global")]);

  await act(async () => root.render(<Probe agent="codex" />));
  expect(getGlobalSkillMentions).not.toHaveBeenCalled();

  const props = { agent: "codex", projectId: "p1", worktreePath: "/wt" };
  await act(async () => root.render(<Probe lookup={1} {...props} />));
  expect(result()).toEqual({
    skills: [mention("project"), mention("global")],
    failed: false,
    loading: false,
  });
  expect(getProjectSkillMentions).toHaveBeenCalledWith("p1", "codex", "/wt");
  expect(getGlobalSkillMentions).toHaveBeenCalledWith("codex");

  await act(async () => root.render(<Probe lookup={1} {...props} />));
  expect(getGlobalSkillMentions).toHaveBeenCalledTimes(1);
  expect(getProjectSkills).not.toHaveBeenCalled();
  expect(getGlobalLocalSkills).not.toHaveBeenCalled();
});

it("keeps the global skills when the workspace lookup fails", async () => {
  vi.mocked(getProjectSkillMentions).mockRejectedValue(new Error("gone"));
  vi.mocked(getGlobalSkillMentions).mockResolvedValue([mention("global")]);

  await act(async () =>
    root.render(<Probe lookup={1} agent="codex" projectId="p1" />),
  );
  expect(result()).toEqual({
    skills: [mention("global")],
    failed: true,
    loading: false,
  });
});
