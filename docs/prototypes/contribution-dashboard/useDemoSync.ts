import { useEffect, useState } from "react";
import {
  discoveredRepo,
  repositories,
  requestLabel,
  type Platform,
} from "./demo";

type SyncPhase = "checking" | "discovering" | "aggregating" | "finished";

export function useDemoSync(platform: Platform, connected: boolean) {
  const [phase, setPhase] = useState<SyncPhase>("checking");
  const [completedRuns, setCompletedRuns] = useState(0);
  const [message, setMessage] = useState("");
  const base = repositories.filter((repo) => repo.platform === platform);
  const newlyAuthorized =
    platform === discoveredRepo.platform && completedRuns === 1;
  const discovered = platform === discoveredRepo.platform && completedRuns > 1;
  const listingCount = base.length + Number(newlyAuthorized || discovered);
  useEffect(() => {
    if (phase === "finished") return;
    const timer = window.setTimeout(() => {
      if (phase === "checking")
        setPhase(connected ? "discovering" : "finished");
      if (phase === "discovering") setPhase("aggregating");
      if (phase === "aggregating") {
        setMessage(
          newlyAuthorized
            ? `已发现 1 个新授权的 ${platform} 仓库`
            : `统计已更新 · 发现 ${listingCount} 个 ${platform} 仓库`,
        );
        setCompletedRuns((count) => count + 1);
        setPhase("finished");
      }
    }, 475);
    return () => window.clearTimeout(timer);
  }, [connected, listingCount, newlyAuthorized, phase, platform]);
  const steps = {
    checking: `正在检查 ${platform} 账号…`,
    discovering: `正在发现 ${platform} 授权仓库…`,
    aggregating: `已发现 ${listingCount} 个 ${platform} 仓库，正在统计提交与 ${requestLabel(platform)}…`,
    finished: message,
  };
  return {
    hasSnapshot: completedRuns > 0,
    inventory: discovered ? [...base, discoveredRepo] : base,
    discovered,
    syncing: phase !== "finished",
    status: steps[phase],
    refresh: () => setPhase("discovering"),
  };
}
