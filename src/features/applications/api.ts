import { Channel, invoke } from "@tauri-apps/api/core";

export type Action = "install" | "upgrade";
export type Mode = "direct" | "agent";
export type Manager =
  "npm" | "brew" | "brew_cask" | "apt" | "winget" | "herdr_core";

export interface Recipe {
  manager: Manager;
  package?: string;
  download_url?: string;
}

export interface Application {
  id: string;
  name: string;
  category: string;
  program: string | null;
  mac_bundle: string | null;
  recipes: Record<string, Recipe>;
}

export interface Machine {
  target: {
    id: string;
    name: string;
    online: boolean;
    local: boolean;
    os: string | null;
    arch: string | null;
  };
  installed: Record<
    string,
    {
      version: string | null;
      path: string | null;
      available?: string | null;
      upgrade_recipe?: Recipe | null;
      upgrade_download_url?: string | null;
    }
  >;
  error: string | null;
  checking_versions?: boolean;
}

export interface Overview {
  catalog: Application[];
  machines: Machine[];
  remote_error: string | null;
  agent: string | null;
  sessions: string[];
}

export interface Change {
  target_id: string;
  app_id: string;
  action: Action;
}

export interface Batch {
  id: string;
  started_at: number;
  mode: Mode;
  session: string;
  records: {
    change: Change;
    target_name: string;
    app_name: string;
    status: "pending" | "running" | "success" | "failed" | "unknown";
    details: string;
  }[];
}

export type InventoryProgress =
  | { stage: "catalog"; overview: Overview }
  | { stage: "machine"; machine: Machine };

export const readOverview = (
  session: string,
  checkUpdates = false,
  onProgress?: (event: InventoryProgress) => void,
) =>
  invoke<Overview>("applications_overview", {
    session,
    checkUpdates,
    progress: new Channel<InventoryProgress>(onProgress),
  });
export const readHistory = () => invoke<Batch[]>("applications_history");
export const execute = (session: string, changes: Change[], mode: Mode) =>
  invoke<Batch>("applications_execute", { session, changes, mode });
export const saveCatalog = (catalog: string | null) =>
  invoke<Application[]>("applications_configure", { catalog });
