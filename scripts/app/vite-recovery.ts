import type { Plugin } from "vite";

// Vite re-evaluates its config on restart. Keep the cooldown across plugin
// instances, scoped to this process and the affected dependency cache.
const state = globalThis as typeof globalThis & {
  agentHubDependencyRecovery?: Map<string, number>;
};
const cooldownMs = 30_000;

export function dependencyRecovery(): Plugin {
  return {
    name: "agenthub-dependency-recovery",
    apply: "serve",
    configureServer(server) {
      if (!server.httpServer) return;
      const { cacheDir, logger } = server.config;
      const attempts = (state.agentHubDependencyRecovery ??= new Map());
      server.middlewares.use((request, response, next) => {
        if (request.method === "GET" && request.url?.includes("/deps/")) {
          response.once("finish", () => {
            if (
              response.statusCode !== 504 ||
              response.statusMessage !== "Outdated Optimize Dep" ||
              Date.now() < (attempts.get(cacheDir) ?? 0)
            )
              return;

            // One stale entry can cause dozens of parallel failures. Restart
            // only Vite, leaving Tauri and the user's other processes alone.
            attempts.set(cacheDir, Date.now() + cooldownMs);
            logger.warn(
              "AgentHub: stale Vite dependency, rebuilding the development cache.",
            );
            void server.restart(true).catch((error: unknown) => {
              logger.error(`AgentHub: Vite recovery failed: ${String(error)}`);
            });
          });
        }
        next();
      });
    },
  };
}
