import { afterEach, describe, expect, it } from "vitest";
import { batch, hex, llmSpan, makeRoots, span, toolSpan, type TestRoots } from "./helpers.js";

let t: TestRoots | undefined;
afterEach(async () => {
  await t?.close();
  t = undefined;
});

// `has:` compared its value exactly against "problems", so any other capitalization or unrecognized
// value turned the filter off and returned every run.
describe("the has: search filter (#586)", () => {
  async function setup() {
    t = await makeRoots({ noEngine: true, serve: true });

    const withOpen = hex(16);
    const openRoot = span({ traceId: withOpen, name: "open-agent", kind: "workflow" });
    t.roots.ingest([batch([openRoot, llmSpan(withOpen, openRoot.spanId, { user: "where is order 4512" })], "e2e")]);

    const withResolved = hex(16);
    const resolvedRoot = span({ traceId: withResolved, name: "resolved-agent", kind: "workflow" });
    t.roots.ingest([batch([resolvedRoot, toolSpan(withResolved, resolvedRoot.spanId, "charge_card", "card 4242", undefined, "card declined")], "e2e")]);

    const clean = hex(16);
    const cleanRoot = span({ traceId: clean, name: "clean-agent", kind: "workflow" });
    t.roots.ingest([batch([cleanRoot, llmSpan(clean, cleanRoot.spanId, { user: "what is the weather" })], "e2e")]);

    t.roots.store.insertFinding({ trace_id: withOpen, check_id: "c", check_kind: "rule", title: "F", probability: null, status: "raised", evidence_span_ids: [], detail: {}, model: null, triage_score: null, explanation_id: null });
    t.roots.store.insertFinding({ trace_id: withResolved, check_id: "c", check_kind: "rule", title: "F", probability: null, status: "resolved", evidence_span_ids: [], detail: {}, model: null, triage_score: null, explanation_id: null });

    const ids = async (q: string) => {
      const r = await fetch(`${t!.url}/api/search/runs?q=${encodeURIComponent(q)}`);
      expect(r.status, q).toBe(200);
      const j = (await r.json()) as { total: number; runs: { trace_id: string }[] };
      expect(j.total, `total for ${q}`).toBe(j.runs.length);
      return j.runs.map((x) => x.trace_id).sort();
    };
    const refused = async (q: string, quoted: string) => {
      const r = await fetch(`${t!.url}/api/search/runs?q=${encodeURIComponent(q)}`);
      expect(r.status, q).toBe(400);
      const j = (await r.json()) as { error: string };
      expect(j.error, q).toContain("problems or finding");
      expect(j.error, q).toContain(`not ${quoted}`);
    };
    const sorted = (...xs: string[]) => xs.sort();
    return { withOpen, withResolved, clean, ids, refused, sorted };
  }

  it("matches problems in any case", async () => {
    const { withOpen, ids, sorted } = await setup();
    for (const q of ["has:problems", "has:Problems", "has:PROBLEMS", "has:problem"]) {
      expect(await ids(q), q).toEqual(sorted(withOpen));
    }
  });

  it("matches finding in any case for open or resolved findings", async () => {
    const { withOpen, withResolved, ids, sorted } = await setup();
    for (const q of ["has:finding", "has:Finding", "has:findings", "has:FINDINGS"]) {
      expect(await ids(q), q).toEqual(sorted(withOpen, withResolved));
    }
  });

  it("refuses unknown, empty, and prototype-property values instead of returning every run", async () => {
    const { refused } = await setup();
    for (const q of ["has:nonsense", "has:Problems2", "has:toString", "has:constructor"]) {
      await refused(q, `"${q.slice(4)}"`);
    }
    await refused('has:""', '""');
  });

  it("leaves a bare has: to text search and combines with other filters", async () => {
    const { withOpen, withResolved, clean, ids, sorted } = await setup();
    expect(await ids("has:")).toEqual([]);
    expect(await ids("has:problems open-agent")).toEqual(sorted(withOpen));
    expect(await ids("has:problems resolved-agent")).toEqual([]);
    expect(await ids("has:problems project:none")).toEqual([]);
    expect(await ids("agent")).toEqual(sorted(withOpen, withResolved, clean));
  });
});
