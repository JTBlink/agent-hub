// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import { examples } from "../templates";
import { TaskGroups } from "../TaskGroups";
import { previewTasks } from "../automationPreview";
import zh from "../../../../src/i18n/zh.json";

it("keeps the desktop automation table, including unassigned paused group members and their detail view", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    const rows = previewTasks();
    expect(rows).toHaveLength(15);
    expect(rows.filter((t) => t.status === "active")).toHaveLength(7);
    expect(rows.filter((t) => t.status === "paused")).toHaveLength(8);
    expect(rows.filter((t) => t.needs_assignment)).toHaveLength(7);
    await act(async () =>
      root.render(<TaskGroups flows={examples} open={() => {}} />),
    );
    const toolbar = container.querySelector(".group-nav .machine-tools")!;
    const machines = toolbar.querySelector<HTMLButtonElement>(
      '[aria-label="目标机器"]',
    )!;
    expect(toolbar.querySelector(".machine-name")).toBeNull();
    const name = () =>
      container.querySelector<HTMLHeadingElement>(
        ".group-caption .machine-name",
      )!;
    expect(name().closest("button, [role=button], [tabindex]")).toBeNull();
    expect(name().textContent).toContain("本机");
    expect(container.querySelector(".scope-bar .machine-name")).toBeNull();
    await act(async () => machines.click());
    expect(machines.getAttribute("aria-pressed")).toBe("true");
    const remote = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".machine-panel button"),
    ).find((b) => b.textContent?.includes("build-01"))!;
    await act(async () => remote.click());
    expect(name().textContent).toBe("build-01");
    const tree = () => container.querySelector(".group-tree")!;
    expect(tree().textContent).not.toContain("LoopAgent");
    expect(tree().querySelector(".group-all small")?.textContent).toBe("2");
    const members = () => tree().querySelectorAll<HTMLButtonElement>(".member");
    expect(members()[0].textContent).toContain("检查构建队列");
    expect(members()[1].textContent).toContain("归档构建日志");
    await act(async () => members()[1].click());
    expect(container.querySelector("tbody")?.textContent).toContain(
      "归档构建日志",
    );
    expect(container.querySelector("tbody")?.textContent).not.toContain(
      "检查构建队列",
    );
    expect(name().textContent).toBe("build-01");
    await act(async () =>
      tree().querySelector<HTMLButtonElement>(".group-all")!.click(),
    );
    expect(container.querySelector("tbody")?.textContent).toContain(
      "检查构建队列",
    );
    expect(machines.getAttribute("aria-pressed")).toBe("false");
    await act(async () => name().click());
    expect(machines.getAttribute("aria-pressed")).toBe("false");
    await act(async () => machines.click());
    const pickMachine = async (id: string) =>
      act(async () =>
        Array.from(
          container.querySelectorAll<HTMLButtonElement>(
            ".machine-panel button",
          ),
        )
          .find((b) => b.textContent?.includes(id))!
          .click(),
      );
    await pickMachine("build-02");
    expect(tree().textContent).toContain("检查构建环境");
    expect(tree().textContent).not.toContain("检查构建队列");
    await act(async () => machines.click());
    await pickMachine("demo-api");
    expect(tree().textContent).toContain(zh.automation.empty);
    expect(members()).toHaveLength(0);
    await act(async () => machines.click());
    const local = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".machine-panel button"),
    ).find((b) => b.textContent?.includes("本机"))!;
    await act(async () => local.click());
    expect(name().textContent).toContain("本机");
    const displayed = () => container.querySelectorAll("[data-automation-id]");
    expect(displayed()).toHaveLength(7);
    const project = container.querySelector<HTMLSelectElement>(
      'thead select[aria-label="任务项目"]',
    )!;
    expect(project.value).toBe("all");
    expect(project.options.length).toBeGreaterThan(3);
    const selectProject = async (value: string) =>
      act(async () => {
        project.value = value;
        project.dispatchEvent(new Event("change", { bubbles: true }));
      });
    await selectProject("path:/workspace/agent-hub");
    expect(displayed()).toHaveLength(2);
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          ".production-page header button:nth-of-type(2)",
        )
        ?.click(),
    );
    expect(project.value).toBe("path:/workspace/agent-hub");
    await selectProject("all");
    expect(displayed()).toHaveLength(7);
    const columns = Array.from(
      container.querySelectorAll("col[data-column]"),
      (c) => c.getAttribute("data-column"),
    );
    expect(columns).toEqual([
      "name",
      "schedule",
      "project",
      "host",
      "agent",
      "nextRun",
      "lastRun",
      "status",
      "source",
    ]);
    expect(container.textContent).toContain(zh.automation.importPackage);
    expect(container.textContent).toContain(zh.automation.create);
    const worker = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".group-label"),
    ).find((b) => b.textContent?.includes("LoopAgent"))!;
    await act(async () => worker.click());
    expect(displayed()).toHaveLength(5);
    expect(container.querySelector(".scope-bar")?.textContent).toContain(
      "5 项 · 5 暂停 · 5 待分配设备",
    );
    expect(
      container.querySelectorAll(
        '.group-row[data-current="true"] + .children .member[data-status="assign"]',
      ),
    ).toHaveLength(5);
    expect(
      container.querySelectorAll("tbody .automation-description"),
    ).toHaveLength(5);
    expect(
      container.querySelectorAll("tbody button[role=combobox]"),
    ).toHaveLength(5);
    expect(container.querySelectorAll("[data-automation-drag]")).toHaveLength(
      5,
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[data-automation-id="repair"]')!
        .click(),
    );
    expect(
      container.querySelector("#automation-detail-tab-runs"),
    ).not.toBeNull();
    expect(
      container.querySelector("#automation-detail-tab-technical"),
    ).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});
