import { invoke } from "@tauri-apps/api/core";
export interface Drive {
  uuid: string;
  name: string;
  selected: boolean;
  connected: boolean;
  mount_point: string | null;
}
interface Status {
  supported: boolean;
  login: boolean;
  login_stale: boolean;
  drives: Drive[];
  revision: string;
}

export const readVolumes = () => invoke<Status>("volume_mount_status");
export const setLogin = (enabled: boolean) =>
  invoke<void>("set_volume_login", { enabled });
export const setMount = (uuid: string, enabled: boolean, revision: string) =>
  invoke<void>("set_volume_mount", { uuid, enabled, revision });
