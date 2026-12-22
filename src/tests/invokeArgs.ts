// Tauri also accepts byte buffers. Only structured requests have named fields.
function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    !ArrayBuffer.isView(value) &&
    !(value instanceof ArrayBuffer)
  );
}

export function invokeArgs(value: unknown) {
  return isRecord(value) ? value : undefined;
}
