import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveProduct,
  productArguments,
  loadProduct,
  prepareProduct,
  discoverPagePath,
  featureAliases,
  featureCatalog,
} from "../config.mjs";

const cargoFeatures = { default: ["standard"], standard: ["herdr"], herdr: [] };
const base = {
  id: "sample",
  features: [],
  sidebar: {
    primary: ["projects"],
    bottom: ["settings"],
    defaultPanel: "projects",
  },
};

it("merges a reusable layout preset with product overrides", () => {
  const directory = mkdtempSync(join(tmpdir(), "agenthub-workbench-preset-"));
  try {
    const manifest = join(directory, "product.json");
    const preset = join(directory, "shared.json");
    const { sidebar, ...identity } = base;
    writeFileSync(
      preset,
      JSON.stringify({
        sidebar,
        layout: { sidebarWidth: 392, startPage: "tasks" },
      }),
    );
    writeFileSync(
      manifest,
      JSON.stringify({
        ...identity,
        layoutPreset: "shared.json",
        layout: { sidebarWidth: 312 },
      }),
    );
    const product = loadProduct(manifest);
    expect(product.layout).toMatchObject({
      sidebarWidth: 312,
      startPage: "tasks",
    });
    expect(product.layoutPath).toBe(preset);
    writeFileSync(preset, JSON.stringify({ sidebar, features: ["herdr"] }));
    expect(() => loadProduct(manifest)).toThrow(/only define workbench/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe("product build selection", () => {
  it("resolves versioned workbench presets and validates custom module capabilities", () => {
    const manifest = {
      ...base,
      features: ["herdr"],
      sidebarModules: {
        review: {
          entry: "custom/review.tsx",
          requires: ["herdr"],
          route: "/custom/review",
        },
      },
      layout: {
        version: 1,
        toolbar: ["settings", "commands", "module:review"],
        sidebarWidth: 336,
        startPage: "tasks",
      },
      appearance: {
        accent: "teal",
        textSize: "large",
        palette: "navy",
        theme: "dark",
      },
      shortcuts: { commands: "Mod+Shift+P" },
    };
    const product = resolveProduct(manifest, cargoFeatures);
    expect(product.layout).toEqual(manifest.layout);
    expect(product.appearance).toEqual(manifest.appearance);
    expect(product.shortcuts).toMatchObject({
      commands: "Mod+Shift+P",
      refresh: "Mod+R",
    });
    expect(() =>
      resolveProduct({ ...manifest, features: [] }, cargoFeatures),
    ).toThrow(/Invalid custom sidebar modules/);
  });

  it("uses the registered route for a private product start page", () => {
    const product = resolveProduct(
      {
        ...base,
        sidebarModules: {
          review: { entry: "custom/review.tsx", route: "/custom/review" },
        },
        layout: { startPage: "review", toolbar: ["module:review"] },
      },
      cargoFeatures,
    );
    expect(product.layout.startPath).toBe("/custom/review");
    expect(() =>
      resolveProduct(
        {
          ...base,
          sidebarModules: {
            review: { entry: "custom/review.tsx", route: "/tasks" },
          },
        },
        cargoFeatures,
      ),
    ).toThrow(/Invalid custom sidebar modules/);
  });

  it.each([
    { layout: { version: 2 } },
    { layout: { toolbar: ["help", "help"] } },
    { layout: { toolbar: ["unregistered"] } },
    { layout: { sidebarWidth: 601 } },
    { layout: { startPage: "backup" } },
    { layout: { startPage: "skills" } },
    { appearance: { accent: "url(anything)" } },
    { appearance: { palette: "unknown" } },
    { appearance: { theme: "unknown" } },
    { shortcuts: { commands: "Mod+O" } },
    { shortcuts: { commands: "Mod+R" } },
  ])("rejects unsafe or inconsistent workbench settings %#", (changes) => {
    expect(() =>
      resolveProduct({ ...base, ...changes }, cargoFeatures),
    ).toThrow();
  });

  it("resolves a Cargo feature closure without enabling defaults", () => {
    expect(resolveProduct(base, cargoFeatures).features).toEqual([]);
    expect(
      resolveProduct({ ...base, features: ["standard"] }, cargoFeatures)
        .features,
    ).toEqual(["herdr", "standard"]);
  });
  it("rejects a sidebar module whose implementation is excluded", () => {
    expect(() =>
      resolveProduct(
        {
          ...base,
          sidebar: { ...base.sidebar, primary: ["projects", "herdr"] },
        },
        cargoFeatures,
      ),
    ).toThrow(/Herdr/);
  });
  it.each([
    { ...base, features: ["unknown"] },
    { ...base, productName: " " },
    { ...base, productName: 42 },
    { ...base, dataId: "../standard" },
    { ...base, id: "standard", dataId: "personal" },
    { ...base, cliName: "../sample-cli" },
    { ...base, cliName: "agent-hub" },
    { ...base, id: "standard", cliName: "sample-cli" },
    { ...base, version: "2.4" },
    { ...base, version: "2.4.65536" },
    {
      ...base,
      sidebar: { ...base.sidebar, primary: ["projects", "projects"] },
    },
    { ...base, sidebar: { ...base.sidebar, defaultPanel: "herdr" } },
  ])("rejects invalid product configuration %#", (input) => {
    expect(() => resolveProduct(input, cargoFeatures)).toThrow();
  });
  it("selects a product without forwarding its option to Tauri or Cargo", () => {
    expect(
      productArguments(["build", "--product", "personal", "--debug"]),
    ).toEqual({ selection: "personal", args: ["build", "--debug"] });
    expect(productArguments(["--product=standard"])).toEqual({
      selection: "standard",
      args: [],
    });
    expect(() => productArguments(["--product"])).toThrow(/value/);
  });
});

it("carries the private product version into its build identity and bundle metadata", () => {
  const directory = mkdtempSync(join(tmpdir(), "agenthub-product-version-"));
  try {
    const manifest = join(directory, "product.json");
    writeFileSync(
      manifest,
      JSON.stringify({ ...base, version: "2.4.0", cliName: "sample-cli" }),
    );
    const product = loadProduct(manifest);
    prepareProduct({
      ...product,
      generatedDir: directory,
      binariesDir: join(directory, "bin"),
    });
    expect(product.environment.AGENT_HUB_PRODUCT_VERSION).toBe("2.4.0");
    expect(product.environment.AGENT_HUB_PRODUCT_CLI_NAME).toBe("sample-cli");
    const tauri = JSON.parse(
      readFileSync(join(directory, "tauri.product.conf.json"), "utf8"),
    );
    expect(tauri.version).toBe("2.4.0");
    expect(tauri.bundle.externalBin).toEqual([
      join(directory, "bin", "sample-cli"),
    ]);
    expect(
      JSON.parse(readFileSync(join(directory, "build-info.json"), "utf8"))
        .version,
    ).toBe("2.4.0");
    writeFileSync(
      manifest,
      JSON.stringify({ ...base, version: "2.4.1", cliName: "sample-cli" }),
    );
    expect(loadProduct(manifest).hash).not.toBe(product.hash);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("loads product features from the central catalog and removes unavailable sidebar entries", () => {
  const standard = loadProduct("standard");
  const personal = loadProduct("personal");
  expect(standard.features).toEqual(
    [...featureCatalog.products.standard].sort(),
  );
  expect(personal.features).toEqual(["fleet-monitor", "ports", "traces"]);
  for (const product of [standard, personal]) {
    expect(product.sidebar.primary).toContain("toolbox");
    expect(product.sidebar.primary).not.toContain("ports");
    expect(product.sidebar.primary).not.toContain("applications");
  }
  expect(standard.sidebar.bottom).toContain("backup");
  expect(personal.sidebar.bottom).not.toContain("backup");
  expect(standard.sidebar.defaultPanel).toBe("herdr");
  expect(loadProduct("agent-flow").sidebar.defaultPanel).toBe("herdr");
  expect(personal.sidebar.defaultPanel).toBe("skills");
});

it.each(["fleet-monitor", "ports", "traces"])(
  "filters the %s entry with its product feature and selects its route module",
  (feature) => {
    const directory = mkdtempSync(join(tmpdir(), "agent-hub-route-feature-"));
    const manifest = join(directory, "product.json");
    try {
      for (const enabled of [true, false]) {
        writeFileSync(
          manifest,
          JSON.stringify({
            ...base,
            features: enabled ? [feature] : [],
            layout: { startPage: "dashboard" },
            sidebar: {
              ...base.sidebar,
              primary: [...base.sidebar.primary, feature],
            },
          }),
        );
        const product = loadProduct(manifest);
        expect(product.sidebar.primary.includes(feature)).toBe(enabled);
        expect(
          featureAliases("/workspace", product.features)[`@app/${feature}`],
        ).toContain(
          enabled
            ? `features/${feature}/integration.tsx`
            : `integrations/${feature}/disabled.ts`,
        );
      }
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

it("selects GitHub setup only when both GitHub and cloud sync are compiled", () => {
  for (const features of [
    [],
    ["github"],
    ["cloud-sync"],
    ["gitlab", "cloud-sync"],
  ]) {
    const aliases = featureAliases("/workspace", features);
    expect(aliases["@app/github-backup"]).toContain(
      "integrations/github-backup/disabled.ts",
    );
  }
  expect(
    featureAliases("/workspace", ["github", "cloud-sync"])[
      "@app/github-backup"
    ],
  ).toContain("features/github/cloudIntegration.ts");
});

it("builds a separately installable Agent Flow that uses the standard data identity", () => {
  const standard = loadProduct("standard");
  const product = loadProduct("agent-flow");
  expect(product.targetDir).not.toBe(standard.targetDir);
  expect(product.frontendDist).not.toBe(standard.frontendDist);
  expect(product.devPort).not.toBe(standard.devPort);
  expect(standard.dataId).toBe("standard");
  expect(product.dataId).toBe(standard.dataId);
  expect(product.environment.AGENT_HUB_DATA_ID).toBe(standard.dataId);
  const directory = mkdtempSync(join(tmpdir(), "agenthub-product-"));
  try {
    prepareProduct({
      ...product,
      generatedDir: directory,
      binariesDir: join(directory, "binaries"),
    });
    const config = JSON.parse(
      readFileSync(join(directory, "tauri.product.conf.json"), "utf8"),
    );
    expect(config.identifier).toBe("com.jtstudio.agenthub.agent-flow");
    expect(config.productName).toBe("Agent Flow");
    expect(
      config.bundle.icon.every((path) =>
        path.includes("products/agent-flow/icons/"),
      ),
    ).toBe(true);
    expect(product.features).toEqual([
      "agent-team",
      "contributions",
      "gitlab",
      "herdr",
    ]);
    expect(product.sidebar.primary).toContain("agent-team");
    expect(standard.sidebar.primary).toContain("agent-team");
    expect(loadProduct("personal").features).not.toContain("agent-team");
    expect(product.sidebar.bottom).not.toContain("backup");
    expect(standard.features).toContain("cloud-sync");
    expect(config.app.windows[0].title).toBe("Agent Flow");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("lets an external Agent Flow manifest select all shared capabilities", () => {
  const directory = mkdtempSync(join(tmpdir(), "agenthub-external-product-"));
  try {
    const manifest = join(directory, "product.json");
    const builtin = loadProduct("agent-flow");
    const features = [...featureCatalog.products.standard].sort();
    writeFileSync(
      manifest,
      JSON.stringify({ ...base, id: "agent-flow", features }),
    );
    const external = loadProduct(manifest);
    expect(external.id).toBe(builtin.id);
    expect(external.dataId).toBe("agent-flow");
    expect(external.features).toEqual(features);
    expect(external.targetDir).not.toBe(builtin.targetDir);
    writeFileSync(
      manifest,
      JSON.stringify({ ...base, id: "standard", features }),
    );
    expect(() => loadProduct(manifest)).toThrow(/reserved/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it("registers a product-owned sidebar module and lets it be the default panel", () => {
  const config = resolveProduct(
    {
      ...base,
      sidebarModules: { review: "custom/review.tsx" },
      sidebar: { primary: ["review"], bottom: [], defaultPanel: "review" },
    },
    cargoFeatures,
  );
  expect(config.sidebar.defaultPanel).toBe("review");
  expect(config.sidebarModules).toEqual({ review: "custom/review.tsx" });
  expect(() =>
    resolveProduct(
      { ...base, sidebarModules: { projects: "custom/review.tsx" } },
      cargoFeatures,
    ),
  ).toThrow(/Invalid custom sidebar modules/);
});

it("selects the built-in discovery page by default and carries an explicit replacement", () => {
  const root = tmpdir();
  expect(discoverPagePath(root, resolveProduct(base, cargoFeatures))).toBe(
    join(root, "src/views/Discover.tsx"),
  );
  const pageOverrides = { discover: "custom/skills/discover.tsx" };
  const product = resolveProduct({ ...base, pageOverrides }, cargoFeatures);
  expect(discoverPagePath(root, product)).toBe(
    join(root, pageOverrides.discover),
  );
});

it.each([
  { settings: "custom/settings.tsx" },
  { discover: "src/views/Discover.tsx" },
  { discover: "custom/../discover.tsx" },
  { discover: "custom/discover.js" },
  null,
])("rejects invalid page replacements %#", (pageOverrides) => {
  expect(() =>
    resolveProduct({ ...base, pageOverrides }, cargoFeatures),
  ).toThrow(/Invalid pageOverrides/);
});

it("lets a product select code contributions independently of its platform", () => {
  const gitlab = loadProduct("agent-flow");
  expect(gitlab.features).toContain("gitlab");
  expect(gitlab.features).not.toContain("github");
  expect(gitlab.sidebar.primary).toContain("contributions");
  const config = mkdtempSync(join(tmpdir(), "agenthub-contributions-"));
  try {
    const manifest = join(config, "product.json");
    const select = (features) =>
      writeFileSync(
        manifest,
        JSON.stringify({
          ...base,
          features,
          sidebar: {
            ...base.sidebar,
            primary: ["projects", "tasks", "contributions"],
          },
        }),
      );
    select(["gitlab"]);
    const without = loadProduct(manifest);
    expect(without.sidebar.primary).toEqual(["projects", "tasks"]);
    expect(
      featureAliases(config, without.features)["@app/contributions"],
    ).toMatch(/disabled\.ts$/);

    select(["github", "contributions"]);
    const github = loadProduct(manifest);
    expect(github.sidebar.primary).toContain("contributions");
    expect(github.features).not.toContain("gitlab");

    select(["contributions"]);
    expect(() => loadProduct(manifest)).toThrow(
      /contributions requires one of: github, gitlab/,
    );
  } finally {
    rmSync(config, { recursive: true, force: true });
  }
});

it("validates and carries a private product release source into the Rust build", () => {
  const updateSource = {
    provider: "gitlab",
    host: "gitlab.example.com:8443",
    repository: "team/subgroup/desktop",
  };
  const features = { ...cargoFeatures, gitlab: [] };
  expect(
    resolveProduct({ ...base, features: ["gitlab"], updateSource }, features)
      .updateSource,
  ).toEqual(updateSource);
  for (const invalid of [
    { ...updateSource, host: "https://gitlab.example.com" },
    { ...updateSource, repository: "team/../desktop" },
    { ...updateSource, repository: "team/app?token=secret" },
    { ...updateSource, token: "secret" },
    { ...updateSource, provider: "other" },
  ])
    expect(() =>
      resolveProduct(
        { ...base, features: ["gitlab"], updateSource: invalid },
        features,
      ),
    ).toThrow(/update source/);
  expect(() => resolveProduct({ ...base, updateSource }, features)).toThrow(
    /update source/,
  );
  const directory = mkdtempSync(join(tmpdir(), "agenthub-release-source-"));
  try {
    const manifest = join(directory, "product.json");
    writeFileSync(
      manifest,
      JSON.stringify({ ...base, features: ["gitlab"], updateSource }),
    );
    const product = loadProduct(manifest);
    expect(JSON.parse(product.environment.AGENT_HUB_UPDATE_SOURCE)).toEqual(
      updateSource,
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
