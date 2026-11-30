import { describe, expect, it } from "vitest";
import { decodeLogsJson, decodeTraceJson } from "../src/otlp/codec.js";

const traces = (value: unknown) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: "1".repeat(32), spanId: "2".repeat(16), attributes: [{ key: "flag", value }] }] }] }] });
const logs = (value: unknown) => ({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ body: value }] }] }] });

describe("OTLP boolean values", () => {
  for (const spelling of ["boolValue", "bool_value"]) {
    for (const invalid of ["false", "true", 0, 1, [], {}]) {
      it(`rejects ${spelling}=${JSON.stringify(invalid)} in trace attributes and log bodies`, () => {
        expect(() => decodeTraceJson(traces({ [spelling]: invalid }))).toThrow(/boolean/);
        expect(() => decodeLogsJson(logs({ [spelling]: invalid }))).toThrow(/boolean/);
      });
    }
    for (const valid of [false, true]) {
      it(`preserves ${spelling}=${valid}`, () => {
        expect(decodeTraceJson(traces({ [spelling]: valid }))[0].spans[0].attributes[0].value).toEqual({ boolValue: valid });
        expect(decodeLogsJson(logs({ [spelling]: valid }))[0].body).toEqual({ boolValue: valid });
      });
    }
  }
});
