import { createInstance } from "i18next";
import { expect, it } from "vitest";
import zh from "../../i18n/zh.json";
import { createProjectSkill } from "../../../tests/fixtures/projectSkill";
import { groupProjectSkills } from "../projectSkillEntries";
import { projectSkillsRequest } from "../projectSkillsContext";

const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
const t = i18n.t.bind(i18n);
const project = { id: "p", name: "Demo", path: "<workspace>/demo" };
const skills = groupProjectSkills(
  Array.from({ length: 22 }, (_, index) =>
    createProjectSkill({
      name: `skill-${index}`,
      dir_name: `skill-${index}`,
      relative_path: `skill-${index}`,
      path: `<workspace>/.agents/skills/skill-${index}`,
      center_skill_id: `skill-${index}`,
    }),
  ),
  null,
);

it("lists filters, a bounded set of visible skills, the selection and the open skill", () => {
  const request = projectSkillsRequest(
    {
      project,
      total: 30,
      visible: skills,
      filters: ["skill", "已启用"],
      selected: skills.slice(0, 2),
      detail: skills[0],
    },
    t,
  );
  const [page, selected, detail] = request.sections!;
  expect(page.fields).toContainEqual({
    label: "筛选条件",
    value: "skill · 已启用",
  });
  expect(page.fields).toContainEqual({ label: "可见条目", value: "22 / 30" });
  expect(page.items).toHaveLength(21);
  expect(page.items?.at(-1)?.text).toBe("另有 2 项未列出");
  expect(selected).toMatchObject({ title: "已选 2 项" });
  expect(selected.items).toHaveLength(2);
  expect(detail).toMatchObject({
    title: "当前对象",
    fields: [{ label: "目录", value: "<workspace>/.agents/skills/skill-0" }],
    items: [
      { text: "skill-0 · skill-0 · 已启用：Claude Code" },
      { text: "A team skill" },
    ],
  });
});

it("omits filters, selection and detail when none are active", () => {
  const request = projectSkillsRequest(
    { project, total: 0, visible: [], filters: [], selected: [], detail: null },
    t,
  );
  expect(request.sections).toHaveLength(1);
  expect(request.sections?.[0].fields?.map(({ label }) => label)).toEqual([
    "项目",
    "目录",
    "可见条目",
  ]);
});
