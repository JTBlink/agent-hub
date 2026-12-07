import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { main, prepareCli, requestedTarget } from "./primary-app.mjs";

describe("primary application packaging", () => {
  it.each([0, 17])(
    "cleans only after successful packaging (status=%s)",
    (status) => {
      const events = [];
      const runner = (command, args) => {
        if (command === "rustc")
          return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
        if (args.some((arg) => arg.endsWith("tauri.js"))) {
          events.push("package");
          return { status };
        }
        return { status: 0 };
      };
      expect(
        main(
          ["build"],
          runner,
          () => 0,
          () => events.push("cleanup"),
        ),
      ).toBe(status);
      expect(events).toEqual(
        status === 0 ? ["package", "cleanup"] : ["package"],
      );
    },
  );
  it.each(["--help"])("does not clean during %s", (command) => {
    const events = [];
    const runner = () => ({
      status: 0,
      stdout: "host: aarch64-apple-darwin\n",
    });
    main(
      [command],
      runner,
      () => 0,
      () => events.push("cleanup"),
    );
    expect(events).toEqual([]);
  });
  it.each([0, 17])(
    "cleans after preparing the sidecar and after a successful dev session (status=%s)",
    (status) => {
      const events = [];
      const runner = (_command, args) => {
        if (args.some((arg) => arg.endsWith("tauri.js"))) {
          events.push("dev-exit");
          return { status };
        }
        return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
      };
      expect(
        main(
          ["dev"],
          runner,
          () => {
            events.push("sidecar");
            return 0;
          },
          ({ productId }) =>
            events.push(productId ? "final-cleanup" : "startup-cleanup"),
        ),
      ).toBe(status);
      expect(events).toEqual(
        status === 0
          ? ["sidecar", "startup-cleanup", "dev-exit", "final-cleanup"]
          : ["sidecar", "startup-cleanup", "dev-exit"],
      );
    },
  );
  it("honors explicit target syntax", () => {
    expect(
      requestedTarget(["build", "--target=universal-apple-darwin"], "host"),
    ).toBe("universal-apple-darwin");
    expect(requestedTarget(["build", "--target", "test-target"], "host")).toBe(
      "test-target",
    );
  });
  it("stages both CLI architectures before creating a universal sidecar", () => {
    const calls = [],
      copies = [];
    const runner = (command, args) => {
      calls.push([command, args]);
      return { status: 0 };
    };
    expect(
      prepareCli(
        "universal-apple-darwin",
        true,
        runner,
        {
          mkdirSync() {},
          copyFileSync(from, to) {
            copies.push([from, to]);
          },
        },
        () => {},
      ),
    ).toBe(0);
    expect(copies).toHaveLength(3);
    expect(copies[0][1]).toMatch(/agent-hub-cli-aarch64-apple-darwin$/);
    expect(copies[1][1]).toMatch(/agent-hub-cli-x86_64-apple-darwin$/);
    expect(copies[2][1]).toMatch(
      /target\/universal-apple-darwin\/release\/agent-hub-cli$/,
    );
    expect(calls.at(-1)[0]).toBe("lipo");
    expect(
      calls
        .filter(([command]) => command === "cargo")
        .every(
          ([, args]) =>
            args.includes("agent-hub-cli") && !args.includes("--bins"),
        ),
    ).toBe(true);
  });
  it("stages the branded Windows sidecar from Cargo's fixed binary", () => {
    const copies = [];
    expect(
      prepareCli(
        "x86_64-pc-windows-msvc",
        true,
        () => ({ status: 0 }),
        { mkdirSync() {}, copyFileSync: (...paths) => copies.push(paths) },
        () => {},
        undefined,
        {
          cliName: "sample-cli",
          binariesDir: resolve("staging"),
          targetDir: resolve("target"),
          features: [],
        },
      ),
    ).toBe(0);
    expect(copies).toEqual([
      [
        resolve("target/x86_64-pc-windows-msvc/release/agent-hub-cli.exe"),
        resolve("staging/sample-cli-x86_64-pc-windows-msvc.exe"),
      ],
    ]);
  });
  it("does not start Tauri when the companion CLI fails to build", () => {
    const calls = [];
    const runner = (command, args) => {
      calls.push([command, args]);
      return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
    };
    expect(main(["dev"], runner, () => 17)).toBe(17);
    expect(
      calls.some(([, args]) => args.some((arg) => arg.endsWith("tauri.js"))),
    ).toBe(false);
  });
});

it.each(["dev", "build"])(
  "updates the CLI before starting Tauri %s",
  (mode) => {
    const events = [];
    const runner = (command, args) => {
      if (args.some((arg) => arg.endsWith("tauri.js"))) events.push("tauri");
      if (command === "cargo") events.push("compile-cli");
      return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
    };
    const prepare = (
      target,
      release,
      run,
      filesystem,
      publish,
      host,
      product,
      options,
    ) =>
      prepareCli(
        target,
        release,
        run,
        { mkdirSync() {}, copyFileSync() {} },
        () => events.push("publish-cli"),
        host,
        product,
        { ...options, linkCli: () => {} },
      );
    expect(main([mode], runner, prepare, () => {})).toBe(0);
    expect(events).toEqual(["compile-cli", "publish-cli", "tauri"]);
  },
);
it("does not launch dev when publishing the compiled CLI fails", () => {
  const events = [];
  const runner = (_command, args) => {
    if (args.some((arg) => arg.endsWith("tauri.js"))) events.push("tauri");
    return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
  };
  const prepare = (target, release, run) =>
    prepareCli(
      target,
      release,
      run,
      { mkdirSync() {}, copyFileSync() {} },
      () => {
        throw new Error("publish refused");
      },
    );
  expect(main(["dev"], runner, prepare)).toBe(1);
  expect(events).toEqual([]);
});

it("keeps the desktop dev sibling CLI current before publishing", () => {
  const copies = [];
  expect(
    prepareCli(
      "aarch64-apple-darwin",
      false,
      () => ({ status: 0 }),
      { mkdirSync() {}, copyFileSync: (from, to) => copies.push([from, to]) },
      () => {},
      "aarch64-apple-darwin",
    ),
  ).toBe(0);
  expect(copies[1][0]).toMatch(/aarch64-apple-darwin\/debug\/agent-hub-cli$/);
  expect(copies[1][1]).toMatch(/target\/debug\/agent-hub-cli$/);
});

it.each([
  [["dev"], true],
  [["build", "--debug"], true],
  [["build"], false],
  [["build", "--debug", "--target=aarch64-apple-darwin"], false],
  [["build", "--debug", "--target", "universal-apple-darwin"], false],
])(
  "shares the native cache only for implicit local debug builds (%j)",
  (args, native) => {
    const cargoCalls = [];
    const copies = [];
    const publications = [];
    const runner = (command, args) => {
      if (command === "cargo") cargoCalls.push(args);
      return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
    };
    const prepare = (
      target,
      release,
      run,
      _fs,
      _publish,
      host,
      product,
      options,
    ) =>
      prepareCli(
        target,
        release,
        run,
        { mkdirSync() {}, copyFileSync: (from, to) => copies.push([from, to]) },
        (request) => publications.push(request),
        host,
        product,
        { ...options, linkCli: () => {} },
      );
    expect(main(args, runner, prepare, () => {})).toBe(0);
    expect(cargoCalls.length).toBeGreaterThan(0);
    expect(
      cargoCalls.every((args) => args.includes("--target") === !native),
    ).toBe(true);
    if (native) {
      expect(copies).toHaveLength(1);
      expect(copies[0][0]).toMatch(/target\/debug\/agent-hub-cli$/);
      expect(copies[0][1]).toMatch(/agent-hub-cli-aarch64-apple-darwin$/);
      expect(publications[0].target).toBeUndefined();
    } else {
      expect(publications[0].target).toBe(
        requestedTarget(args, "aarch64-apple-darwin"),
      );
    }
  },
);

it("pins dev restarts to the prepared product sidecar rather than the shared Cargo output", () => {
  let product;
  let desktop;
  const runner = (_command, args, options) => {
    if (args.some((arg) => arg.endsWith("tauri.js"))) desktop = options;
    return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
  };
  const prepare = (
    _target,
    _release,
    _runner,
    _filesystem,
    _publish,
    _host,
    selected,
  ) => {
    product = selected;
    return 0;
  };
  expect(main(["dev"], runner, prepare, () => {})).toBe(0);
  expect(desktop.env.AGENT_HUB_DEV_CLI).toBe(
    resolve(product.binariesDir, "agent-hub-cli-aarch64-apple-darwin"),
  );
});

it("builds a selected product with matching frontend, sidecar and desktop inputs", () => {
  const calls = [];
  let sidecar;
  const runner = (command, args, options = {}) => {
    calls.push({ command, args, env: options.env });
    return { status: 0, stdout: "host: aarch64-apple-darwin\n" };
  };
  const prepare = (
    _target,
    _release,
    _runner,
    _filesystem,
    _publish,
    _host,
    product,
  ) => {
    sidecar = product;
    return 0;
  };
  expect(
    main(
      ["build", "--product", "personal", "--debug"],
      runner,
      prepare,
      () => {},
    ),
  ).toBe(0);
  expect(sidecar.id).toBe("personal");
  expect(sidecar.features).toEqual(["fleet-monitor", "ports", "traces"]);
  const frontend = calls.find(
    (call) => call.args.includes("build") && call.command === "npm",
  );
  const desktop = calls.find((call) =>
    call.args.some((arg) => arg.endsWith("tauri.js")),
  );
  expect(frontend.env.AGENT_HUB_PRODUCT_HASH).toBe(sidecar.hash);
  expect(desktop.env.AGENT_HUB_PRODUCT_HASH).toBe(sidecar.hash);
  expect(desktop.args).toContain("--no-default-features");
  expect(desktop.args).toContain("--features");
  expect(desktop.args[desktop.args.indexOf("--features") + 1]).toBe(
    "fleet-monitor,ports,traces",
  );
  expect(desktop.args).not.toContain("--product");
  expect(sidecar.frontendDist).toContain("personal-");
  expect(sidecar.binariesDir).toContain("personal-");
});
