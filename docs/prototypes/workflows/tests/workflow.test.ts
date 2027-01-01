import { expect, it } from "vitest";
import { createFromText, editText, prompts } from "../language";
import {
  connect,
  exportDefinition,
  parseDefinition,
  simulate,
  validate,
} from "../model";
import { examples } from "../templates";

it("preserves the five independent examples across JSON round trips", () => {
  for (const flow of examples) {
    const saved = JSON.stringify(exportDefinition(flow));
    expect(JSON.stringify(exportDefinition(parseDefinition(saved)))).toBe(
      saved,
    );
  }
});
it("applies a compound request to the right branch and respects approval", () => {
  const initial = examples[0];
  const { flow } = editText(
    initial,
    "每 30 分钟检查一次，提交 MR 前加人工审批",
  );
  expect(flow.nodes[0].value).toBe("每 30 分钟");
  expect(initial.nodes[0].value).toBe("每 15 分钟");
  const gate = simulate(flow, { n3: true }).pending!;
  expect(gate.kind).toBe("approval");
  expect(simulate(flow, { n3: true, [gate.id]: false }).stopped).toBe(true);
  expect(
    simulate(flow, { n3: false })
      .batches.flat()
      .map((n) => n.id),
  ).toEqual(["n1", "n2", "n3", "n5", "n7"]);
});
it("targets the selected node and rejects an ambiguous follow-up", () => {
  const { flow } = editText(
    examples[0],
    "把这一步的提示词改为先复现问题",
    "n4",
  );
  expect(flow.nodes[3].value).toBe("先复现问题");
  expect(() => editText(flow, "删除这一步")).toThrow();
});
it("generates valid example flows and waits for both parallel branches", () => {
  for (const prompt of prompts)
    expect(validate(createFromText(prompt))).toBe("");
  const flow = createFromText(prompts[2]);
  expect(simulate(flow, {}).batches.map((b) => b.length)).toEqual([
    1, 1, 2, 1, 1,
  ]);
  expect(() => connect(flow, "n2", "n2")).toThrow("循环");
});
