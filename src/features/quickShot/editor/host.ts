/** Only the host knows where a PNG goes or how the window is managed. */
export interface EditorHost {
  close(): void;
  pin(width: number, height: number): Promise<void>;
  drag(): Promise<void>;
  export(png: ArrayBuffer, action: "save" | "copy"): Promise<string>;
  extension?: {
    label: string;
    title: string;
    run(png: ArrayBuffer): Promise<void>;
  };
}
