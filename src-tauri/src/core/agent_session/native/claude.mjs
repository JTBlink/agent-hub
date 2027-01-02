// Private stdio adapter. Only user turns, explicit permission answers and interrupts are accepted.
import { createInterface } from "node:readline";
import { randomUUID } from "node:crypto";
import { query } from "./sdk.mjs";

const [executable, resume, model, effort] = process.argv.slice(2);
const send = (event) => process.stdout.write(JSON.stringify(event) + "\n");
const requests = new Map();
const tools = new Map();
const inbox = [];
let notify;
let ended = false;
let lastUsage;
async function* prompts() {
  while (!ended) {
    if (!inbox.length)
      await new Promise((resolve) => {
        notify = resolve;
      });
    if (inbox.length) yield inbox.shift();
  }
}

if (resume === "--models") {
  const catalog = query({
    prompt: prompts(),
    options: {
      pathToClaudeCodeExecutable: executable,
      persistSession: false,
      tools: [],
      mcpServers: {},
    },
  });
  try {
    const models = await catalog.supportedModels();
    await new Promise((resolve) => {
      process.stdout.write(
        JSON.stringify(
          models.map(({ value, displayName, supportedEffortLevels }) => ({
            model: value,
            displayName,
            supportedEffortLevels,
          })),
        ) + "\n",
        resolve,
      );
    });
  } finally {
    ended = true;
    notify?.();
    catalog.close();
  }
  process.exit(0);
}

const connection = query({
  prompt: prompts(),
  options: {
    cwd: process.cwd(),
    pathToClaudeCodeExecutable: executable,
    ...(resume ? { resume } : {}),
    ...(model ? { model } : {}),
    ...(effort ? { effort } : {}),
    includePartialMessages: true,
    permissionMode: "default",
    canUseTool(tool, input, { signal }) {
      return new Promise((resolve) => {
        const id = randomUUID();
        const deny = { behavior: "deny", message: "Request cancelled" };
        const cancel = () => {
          requests.delete(id);
          resolve(deny);
        };
        if (signal.aborted || ended) return cancel();
        signal.addEventListener("abort", cancel, { once: true });
        requests.set(id, (choice) => {
          requests.delete(id);
          signal.removeEventListener("abort", cancel);
          resolve(
            choice === "allow"
              ? { behavior: "allow", updatedInput: input }
              : deny,
          );
        });
        send({
          type: "control_request",
          request_id: id,
          request: { subtype: "can_use_tool", tool_name: tool, input },
        });
      });
    },
  },
});
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
lines.on("line", (line) => {
  const packet = JSON.parse(line);
  if (packet.type === "user") {
    inbox.push(packet);
    notify?.();
  } else if (packet.type === "control_response") {
    requests.get(packet.response.request_id)?.(
      packet.response.response?.behavior,
    );
  } else if (packet.request?.subtype === "interrupt") {
    void connection.interrupt().catch(() => connection.close());
  }
});
lines.on("close", () => {
  ended = true;
  for (const reply of requests.values()) reply("deny");
  notify?.();
  connection.close();
});
try {
  for await (const event of connection) {
    if (event.parent_tool_use_id) continue;
    if (event.type === "system" && event.subtype === "init") {
      send({ type: "system", subtype: "init", session_id: event.session_id });
    } else if (
      event.type === "stream_event" &&
      event.event.delta?.type === "text_delta"
    ) {
      send({
        type: "stream_event",
        session_id: event.session_id,
        event: event.event,
      });
    } else if (event.type === "assistant") {
      const { model, usage } = event.message;
      if (usage?.input_tokens != null) {
        lastUsage = {
          model,
          used:
            usage.input_tokens +
            (usage.cache_creation_input_tokens ?? 0) +
            (usage.cache_read_input_tokens ?? 0) +
            (usage.output_tokens ?? 0),
        };
      }
      if (event.context_usage) {
        lastUsage = {
          used: event.context_usage.total_tokens,
          limit: event.context_usage.raw_max_tokens,
        };
      }
      const content = event.message.content.filter((b) => b.type === "text");
      for (const block of event.message.content) {
        if (block.type === "tool_use") {
          tools.set(block.id, block.name);
          send({ type: "activity", name: block.name });
        }
      }
      if (content.length)
        send({
          type: "assistant",
          session_id: event.session_id,
          message: { content },
        });
    } else if (event.type === "user" && Array.isArray(event.message?.content)) {
      for (const block of event.message.content) {
        if (block.type !== "tool_result" || !tools.has(block.tool_use_id))
          continue;
        send({
          type: "activity",
          name:
            tools.get(block.tool_use_id) +
            (block.is_error ? " · error" : " · done"),
          output:
            typeof block.content === "string"
              ? block.content.slice(0, 2048)
              : "",
        });
        tools.delete(block.tool_use_id);
      }
    } else if (event.type === "result") {
      send({
        type: "result",
        session_id: event.session_id,
        subtype: event.subtype,
        is_error: event.is_error,
        result: event.result,
        used: lastUsage?.used,
        limit:
          lastUsage?.limit ??
          event.modelUsage?.[lastUsage?.model]?.contextWindow,
      });
      lastUsage = undefined;
    }
  }
} finally {
  lines.close();
}
