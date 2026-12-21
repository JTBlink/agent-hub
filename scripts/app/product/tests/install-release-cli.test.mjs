import { afterEach, expect, it, vi } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { repositoryRoot } from "../../../shared/paths.mjs";
import { updatePathCli } from "../install-release-cli.mjs";

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "agent-hub-path-"));
  roots.push(root);
  const product = {
    id: "standard",
    cliName: "agent-hub-cli",
    targetDir: join(root, "target"),
    environment: { CARGO_HOME: root },
  };
  mkdirSync(join(root, "bin"));
  const link = join(root, "bin", product.cliName);
  const binary = join(root, product.cliName);
  writeFileSync(binary, "current");
  return { root, product, link, binary };
}

it.skipIf(process.platform === "win32")(
  "installs a new link and upgrades a managed debug link idempotently",
  () => {
    const { product, binary, link } = fixture();
    updatePathCli(product, binary);
    expect(readlinkSync(link)).toBe(binary);
    rmSync(link);
    symlinkSync(join(product.targetDir, "debug", product.cliName), link);
    updatePathCli(product, binary);
    updatePathCli(product, binary);
    expect(readlinkSync(link)).toBe(binary);
  },
);

it("only asks Cargo to upgrade a binary registered to this checkout", () => {
  const { product, link, root, binary } = fixture();
  const install = vi.fn(() => 0);
  writeFileSync(link, "unrelated");
  updatePathCli(product, binary, install);
  expect(install).not.toHaveBeenCalled();
  expect(readFileSync(link, "utf8")).toBe("unrelated");
  const source = pathToFileURL(resolve(repositoryRoot, "src-tauri")).href;
  writeFileSync(
    join(root, ".crates2.json"),
    JSON.stringify({
      installs: {
        [`agent-hub 0.1.13 (path+${source})`]: { bins: [product.cliName] },
      },
    }),
  );
  updatePathCli(product, binary, install);
  expect(install.mock.calls[0][0]).toContain(root);
  install.mockReturnValue(1);
  expect(() => updatePathCli(product, binary, install)).toThrow("Cargo");
});

it.skipIf(process.platform === "win32")(
  "recognizes a custom product's target-specific Cargo build link",
  () => {
    const { root, product } = fixture();
    product.id = "agent-flow";
    product.cliName = "agent-flow-cli";
    const binary = join(root, product.cliName);
    const link = join(root, "bin", product.cliName);
    symlinkSync(
      join(
        product.targetDir,
        "aarch64-apple-darwin",
        "release",
        "agent-hub-cli",
      ),
      link,
    );
    updatePathCli(product, binary);
    expect(readlinkSync(link)).toBe(binary);
  },
);
