// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { it, expect, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { ProcessTable as ProcessList } from "../ProcessTable";
import type { FleetProcess } from "../api";
import { useProcessRows } from "../useProcessRows";

function ProcessTable({ processes }: { processes: FleetProcess[] }) {
  const table = useProcessRows(processes);
  return <ProcessList table={table} empty={!processes.length} />;
}

it("combines identical names, opens their PIDs, and restores the previous search, ranking and focus", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <ProcessTable
          processes={[
            { name: "node", pid: 23, cpu_percent: 5, memory_bytes: 1024 ** 3 },
            { name: "node", pid: 32, cpu_percent: 40, memory_bytes: 1024 ** 2 },
            {
              name: "node-helper",
              pid: 45,
              cpu_percent: 10,
              memory_bytes: null,
            },
          ]}
        />,
      ),
    );
    const search = host.querySelector("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )?.set?.call(search, "node");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const rows = () => host.querySelectorAll("tbody tr");
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain("45%");
    const group = () => host.querySelector<HTMLButtonElement>("tbody button")!;
    await act(async () => group().click());
    expect(rows()).toHaveLength(2);
    expect(rows()[0].textContent).toContain("PID 32");
    expect(host.textContent).not.toContain("node-helper");
    await act(async () =>
      host.querySelectorAll<HTMLButtonElement>("thead button")[1].click(),
    );
    expect(rows()[0].textContent).toContain("PID 23");
    const back = [...host.querySelectorAll("button")].find(
      (item) => item.textContent === "Back to processes",
    )!;
    await act(async () => back.click());
    expect(search.value).toBe("node");
    expect(document.activeElement).toBe(group());
    expect(
      host.querySelector("thead th[aria-sort=descending]")?.textContent,
    ).toBe("CPU");
    await act(async () =>
      host.querySelector<HTMLButtonElement>("button[aria-pressed]")!.click(),
    );
    expect(rows()).toHaveLength(3);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
