import { createContext } from "react";

export interface AutomationMachine {
  id: string;
  local: boolean;
  name: string;
  hostname?: string | null;
  automation_device_id?: string | null;
  connection: string;
  os: string | null;
}

export const AutomationFleet = createContext<readonly AutomationMachine[]>([]);
