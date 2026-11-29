import { execFileSync } from "node:child_process";
import { cpSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { loadProduct } from "./build/config.mjs";
import { repositoryRoot } from "../../scripts/shared/paths.mjs";

const [name] = process.argv.slice(2);
if (!name) throw new Error("Usage: node build-workbench.mjs <new tar.gz>");
const output = resolve(name);
const product = loadProduct("agent-flow");
const env = { ...product.environment, AGENT_HUB_PREBUILT_WORKBENCH: "1" };
execFileSync(process.execPath, ["scripts/docs/build-help.mjs"], {
  cwd: repositoryRoot,
  stdio: "inherit",
});
execFileSync(
  process.execPath,
  [
    "packages/agent-hub-core/build/frontend-build.mjs",
    "--product",
    "agent-flow",
  ],
  { cwd: repositoryRoot, env, stdio: "inherit" },
);
cpSync(
  resolve(product.generatedDir, "build-info.json"),
  resolve(product.frontendDist, "product-config.json"),
);
execFileSync("tar", ["-czf", output, "-C", product.frontendDist, "."], {
  env: { ...process.env, COPYFILE_DISABLE: "1" },
  cwd: dirname(output),
});
