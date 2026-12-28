import { describe, expect, it } from "vitest";
import { buildView } from "../src/semantics/view.js";
import { hex, s, span } from "./helpers.js";

// Tool calls reach the view in more than one shape. Flat attributes come through `collectIndexed`,
// which builds an index-keyed object rather than an array, and OpenInference nests the call as
// `tool_call.function.{name, arguments}`. The span sheet and the chat view both expect an array of
// `{id, name, arguments}`, so any other shape was dropped and the sheet said the SDK had not
// recorded the arguments.
function llm(attrs: ReturnType<typeof s>[]) {
  const sp = span({ traceId: hex(16), name: "chat", kind: "LLM", attrs: [s("openinference.span.kind", "LLM"), ...attrs] });
  sp.attributes = sp.attributes.filter((a) => a.key !== "neatlogs.span.kind");
  return buildView(sp, []);
}

describe("LLM tool calls in the span view", () => {
  it("reads OpenInference's nested tool_call.function shape", () => {
    const v = llm([
      s("llm.output_messages.0.message.role", "assistant"),
      s("llm.output_messages.0.message.tool_calls.0.tool_call.id", "call_1"),
      s("llm.output_messages.0.message.tool_calls.0.tool_call.function.name", "get_weather"),
      s("llm.output_messages.0.message.tool_calls.0.tool_call.function.arguments", '{"city":"Paris"}'),
    ]);
    const out = v.output as Record<string, unknown>[];
    expect(Array.isArray(out[0].tool_calls)).toBe(true);
    expect(out[0].tool_calls).toEqual([{ id: "call_1", name: "get_weather", arguments: { city: "Paris" } }]);
  });

  it("turns an index-keyed tool_calls object into an ordered array", () => {
    const v = llm([
      s("llm.output_messages.0.message.role", "assistant"),
      s("llm.output_messages.0.message.tool_calls.10.function.name", "second"),
      s("llm.output_messages.0.message.tool_calls.2.function.name", "first"),
    ]);
    const out = v.output as Record<string, unknown>[];
    expect((out[0].tool_calls as { name: string }[]).map((c) => c.name)).toEqual(["first", "second"]);
  });

  it("keeps tool calls on input history messages", () => {
    const v = llm([
      s("llm.input_messages.0.message.role", "assistant"),
      s("llm.input_messages.0.message.tool_calls.0.tool_call.function.name", "search"),
      s("llm.input_messages.0.message.tool_calls.0.tool_call.function.arguments", '{"q":"otel"}'),
      s("llm.input_messages.1.message.role", "tool"),
      s("llm.input_messages.1.message.content", "3 results"),
    ]);
    const input = v.input as Record<string, unknown>[];
    expect(input[0].tool_calls).toEqual([{ id: null, name: "search", arguments: { q: "otel" } }]);
  });

  it("leaves our own flat tool_calls shape working", () => {
    const v = llm([
      s("neatlogs.llm.tool_calls.0.id", "call_9"),
      s("neatlogs.llm.tool_calls.0.name", "lookup"),
      s("neatlogs.llm.tool_calls.0.arguments", '{"id":7}'),
    ]);
    const out = v.output as Record<string, unknown>[];
    expect(out[0].tool_calls).toEqual([{ id: "call_9", name: "lookup", arguments: { id: 7 } }]);
  });
});
