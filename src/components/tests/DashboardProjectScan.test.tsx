// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { makeProject } from "../../../tests/fixtures/workspace";
import { DashboardResume } from "../DashboardResume";
import { DashboardWorkspaces } from "../DashboardWorkspaces";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("keeps an unscanned project accessible without reporting zero skills", () => {
  const project = { ...makeProject(), skill_count: 0 };
  const render = (deferred: boolean) => {
    const projects = [{ ...project, skills_deferred: deferred }];
    return renderToStaticMarkup(
      <MemoryRouter>
        <DashboardResume projects={projects} agents={[]} loading={false} />
        <DashboardWorkspaces
          projects={projects}
          agents={[]}
          onOpenWorkspace={() => {}}
          openingWorkspace={false}
        />
      </MemoryRouter>,
    );
  };
  const pending = render(true);
  expect(pending).toContain(project.name);
  expect(pending).not.toContain("dashboard.projectSkills");
  expect(render(false).match(/dashboard\.projectSkills/g)).toHaveLength(2);
});
