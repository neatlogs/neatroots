import { describe, expect, it } from "vitest";
import { decodeLogsJson, decodeTraceJson } from "../src/otlp/codec.js";

const traces = (value: unknown) => ({ resourceSpans: [{ scopeSpans: [{ spans: [{ traceId: "1".repeat(32), spanId: "2".repeat(16), attributes: [{ key: "n", value }] }] }] }] });
const logs = (value: unknown) => ({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ body: value }] }] }] });

describe("OTLP integer values", () => {
  for (const spelling of ["intValue", "int_value"]) {
    for (const invalid of ["abc", "12.5", 1.9, true, "", [], {}]) {
      it(`rejects ${spelling}=${JSON.stringify(invalid)} in trace attributes and log bodies`, () => {
        expect(() => decodeTraceJson(traces({ [spelling]: invalid }))).toThrow(/integer/);
        expect(() => decodeLogsJson(logs({ [spelling]: invalid }))).toThrow(/integer/);
      });
    }
    for (const [valid, expected] of [
      ["123", "123"],
      [123, "123"],
      [-5, "-5"],
      ["9007199254740993", "9007199254740993"],
      [{ low: 1, high: 0, unsigned: true }, "1"],
    ] as const) {
      it(`preserves ${spelling}=${JSON.stringify(valid)}`, () => {
        expect(decodeTraceJson(traces({ [spelling]: valid }))[0].spans[0].attributes[0].value).toEqual({ intValue: expected });
        expect(decodeLogsJson(logs({ [spelling]: valid }))[0].body).toEqual({ intValue: expected });
      });
    }
  }
});

describe("OTLP double values", () => {
  for (const spelling of ["doubleValue", "double_value"]) {
    for (const invalid of ["", "abc", true, [], {}]) {
      it(`rejects ${spelling}=${JSON.stringify(invalid)} in trace attributes and log bodies`, () => {
        expect(() => decodeTraceJson(traces({ [spelling]: invalid }))).toThrow(/number/);
        expect(() => decodeLogsJson(logs({ [spelling]: invalid }))).toThrow(/number/);
      });
    }
    for (const [valid, expected] of [
      [1.5, 1.5],
      [0, 0],
      [-2.25, -2.25],
      ["1.5", 1.5],
    ] as const) {
      it(`preserves ${spelling}=${JSON.stringify(valid)}`, () => {
        expect(decodeTraceJson(traces({ [spelling]: valid }))[0].spans[0].attributes[0].value).toEqual({ doubleValue: expected });
        expect(decodeLogsJson(logs({ [spelling]: valid }))[0].body).toEqual({ doubleValue: expected });
      });
    }
  }
});
