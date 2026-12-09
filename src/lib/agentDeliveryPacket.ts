import { invoke } from "@tauri-apps/api/core";

export function prepareAgentDeliveryPacket(text: string, images: string[]) {
  return invoke<{
    prompt: string;
    context: string;
    context_path: string;
    attachments: string[];
  }>("preview_request", {
    request: { kind: "prepare_delivery", text, images },
  });
}
